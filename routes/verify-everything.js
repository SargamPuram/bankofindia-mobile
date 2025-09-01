const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const geolib = require('geolib');
const axios = require('axios'); // For making HTTP requests to the Python service

// Import all necessary models
const User = require('../models/User');
const BehaviorSample = require('../models/BehaviorSample');
const Device = require('../models/Device');
const SimProfile = require('../models/SimProfile');
const UserSignature = require('../models/UserSignature'); // Import the new signature model

// --- Global variables & constants ---
const PYTHON_SERVICE_URL = 'http://127.0.0.1:7001/compare-signatures';
let siameseModel = null; // Stays null as per your logic
let scalerParams = null;
let behavioralThreshold = null;

// --- Helper Functions ---
function preprocessDataForFallback(behavioralData) {
    const featureVector = [
        ...(behavioralData.touchCoordinates || []).flatMap(p => [p[0], p[1], p[2]]),
        ...(behavioralData.pressurePattern || []),
        ...(behavioralData.velocityPattern || []),
        ...(behavioralData.accelerometer || []).flatMap(p => [p[0], p[1], p[2]]),
        ...(behavioralData.gyroscope || []).flatMap(p => [p[0], p[1], p[2]]),
    ];
    const FIXED_LENGTH = 1102;
    let paddedVector = featureVector;
    if (paddedVector.length < FIXED_LENGTH) {
        paddedVector = paddedVector.concat(Array(FIXED_LENGTH - paddedVector.length).fill(0));
    } else if (paddedVector.length > FIXED_LENGTH) {
        paddedVector = paddedVector.slice(0, FIXED_LENGTH);
    }
    return paddedVector;
}

function euclideanDistance(vec1, vec2) {
    if (!Array.isArray(vec2)) {
        console.error("Fallback failed: Stored average vector is not an array.");
        return Infinity;
    }
    return Math.sqrt(
        vec1.reduce((sum, val, i) => sum + Math.pow(val - (vec2[i] || 0), 2), 0)
    );
}

async function loadModels() {
    // Your existing model loading logic.
    const fs = require('fs');
    const path = require('path');
    try {
        console.log('Attempting to load authentication assets...');
        const scalerPath = path.join(__dirname, '..', 'tfjs_siamese_model', 'scaler_params.json');
        const thresholdPath = path.join(__dirname, '..', 'tfjs_siamese_model', 'threshold.json');
        scalerParams = JSON.parse(fs.readFileSync(scalerPath, 'utf8'));
        behavioralThreshold = JSON.parse(fs.readFileSync(thresholdPath, 'utf8')).threshold;
        console.log('Vector-based authentication assets loaded successfully.');
    } catch (error) {
        console.log(`Could not load assets: ${error.message}. Vector-based authentication may fail.`);
        siameseModel = null;
    }
}
// --- End Helper Functions ---

// --- The Main Verification Endpoint ---
router.post("/", async (req, res) => {
    try {
        const {
            email,
            newSample,
            currentLocation,
            currentSimInfo,
            deviceDetails,
            signatureBase64
        } = req.body;

        if (!email || !newSample || !signatureBase64) {
            return res.status(400).json({ success: false, message: "Missing email, behavioral sample, or signature image" });
        }

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        const [device, simProfile, enrolledSignature] = await Promise.all([
            Device.findOne({ userId: user._id }),
            SimProfile.findOne({ userId: user._id }),
            UserSignature.findOne({ userId: user._id })
        ]);

        if (!enrolledSignature) {
            return res.status(400).json({ success: false, message: "User has not completed enrollment (missing signature)." });
        }

        let totalScore = 0;
        const riskBreakdown = {};

        // --- 1. Behavioral Biometrics Score (Max 35 points) ---
        let behavioralScore = 0;
        if (!user.behavioralProfile || !user.behavioralProfile.averageVector) {
             return res.status(500).json({ success: false, message: "User authentication profile not found." });
        }
        const { averageVector, threshold } = user.behavioralProfile;
        const attemptVector = preprocessDataForFallback(newSample);
        const distance = euclideanDistance(attemptVector, averageVector);
        behavioralScore = Math.max(0, (1 - (distance / threshold)) * 35);
        riskBreakdown.behavioral = {
            method: 'Vector Authentication',
            score: behavioralScore.toFixed(2),
            distance: distance.toFixed(4),
            threshold: threshold ? threshold.toFixed(4) : 'N/A'
        };
        totalScore += behavioralScore;

        // --- 2. Image Similarity Score (Max 25 points) ---
        let imageScore = 0;
        try {
            console.log("Calling Python service for signature comparison...");
            const pythonResponse = await axios.post(PYTHON_SERVICE_URL, {
                enrolledSignatureBase64: enrolledSignature.signatureBase64,
                loginSignatureBase64: signatureBase64
            });
            const { similarity_score } = pythonResponse.data;
            imageScore = Math.max(0, similarity_score * 25);
            riskBreakdown.imageSimilarity = { score: imageScore.toFixed(2), rawScore: similarity_score.toFixed(4) };
            console.log(`Python service returned similarity: ${similarity_score.toFixed(4)}`);
        } catch (err) {
            console.error("Error calling Python service:", err.message);
            riskBreakdown.imageSimilarity = { score: 0, error: "Comparison service failed." };
        }
        totalScore += imageScore;

        // --- 3. Location Anomaly Score (Max 15 points) ---
        if (currentLocation && device?.lastLatitude && device?.lastLongitude) {
            const distanceKm = geolib.getDistance(
                { latitude: device.lastLatitude, longitude: device.lastLongitude },
                { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
            ) / 1000;
            let locationScore = (distanceKm < 100) ? 15 : (distanceKm < 500) ? 10 : 0;
            totalScore += locationScore;
            riskBreakdown.location = { score: locationScore, distanceKm: distanceKm.toFixed(2) };
        } else {
            totalScore += 10;
            riskBreakdown.location = { score: 10, message: "Location data missing." };
        }

        // --- 4. SIM Anomaly Score (Max 15 points) ---
        if (currentSimInfo && simProfile) {
            const simCountMatch = currentSimInfo.simCount === simProfile.simCount;
            const carriersMatch = simProfile.carriers.includes(currentSimInfo.carrier);
            let simScore = (simCountMatch && carriersMatch) ? 15 : (simCountMatch || carriersMatch) ? 10 : 0;
            totalScore += simScore;
            riskBreakdown.sim = { score: simScore, match: simScore === 15 };
        } else {
            totalScore += 10;
            riskBreakdown.sim = { score: 10, message: "SIM info missing." };
        }

        // --- 5. Device Integrity Score (Max 10 points) ---
        const ipMatch = (req.ip === user.lastKnownIpAddress);
        if (deviceDetails && device) {
            const deviceModelMatch = deviceDetails.model === device.model;
            const isSecure = !deviceDetails.isEmulator && !deviceDetails.isRooted;
            let deviceScore = 0;
            if (isSecure && deviceModelMatch && ipMatch) deviceScore = 10;
            else if (isSecure && deviceModelMatch) deviceScore = 8;
            else if (isSecure) deviceScore = 5;
            totalScore += deviceScore;
            riskBreakdown.device = { score: deviceScore, isSecure, modelMatch: deviceModelMatch, ipMatch };
        } else {
            totalScore += 5;
            riskBreakdown.device = { score: 5, message: "Device details missing." };
        }

        // --- Final Decision ---
        const OVERALL_THRESHOLD = 65;
        if (totalScore < OVERALL_THRESHOLD) {
            return res.status(401).json({
                success: false,
                message: `Verification failed. Score of ${totalScore.toFixed(2)} is below threshold of ${OVERALL_THRESHOLD}.`,
                totalScore: totalScore.toFixed(2),
                riskBreakdown
            });
        }

        // --- Success ---
        const token = jwt.sign({ userId: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1h' });
        if (device) {
            device.lastSeenAt = Date.now();
            if (currentLocation) {
                device.lastLatitude = currentLocation.latitude;
                device.lastLongitude = currentLocation.longitude;
            }
            await device.save();
        }
        res.status(200).json({
            success: true,
            message: "Verification successful.",
            token,
            totalScore: totalScore.toFixed(2),
            riskBreakdown
        });

    } catch (err) {
        console.error("Verification Server Error:", err);
        res.status(500).json({ success: false, message: "Server error during verification." });
    }
});

// --- Exports ---
module.exports = router;
module.exports.loadModels = loadModels;

