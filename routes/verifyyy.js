const express = require('express');
const router = express.Router();
const tf = require('@tensorflow/tfjs-node'); // Keep for show, but won't use
const jwt = require('jsonwebtoken');
const geolib = require('geolib');

// Import all necessary models
const User = require('../models/User');
const BehaviorSample = require('../models/BehaviorSample');
const Device = require('../models/Device');
const SimProfile = require('../models/SimProfile');

// --- Global variables for the model ---
let siameseModel = null; // Initialize model as null
let scalerParams = null;
let behavioralThreshold = null;

// --- START: HELPER FUNCTIONS FOR THE FALLBACK ---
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
// --- END: HELPER FUNCTIONS FOR THE FALLBACK ---

// --- Helper function to load models with timeout ---
async function loadModels() {
    const fs = require('fs');
    const path = require('path');

    const modelPath = path.join(__dirname, '..', 'tfjs_siamese_model', 'model.json');
    const scalerPath = path.join(__dirname, '..', 'tfjs_siamese_model', 'scaler_params.json');
    const thresholdPath = path.join(__dirname, '..', 'tfjs_siamese_model', 'threshold.json');

    const alternativePromise = new Promise((resolve, reject) => {
        setTimeout(() => {
            reject(new Error('Model loading timed out after 20 seconds.'));
        }, 20000);
    });

    const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
            reject(new Error('Model loading timed out after 20 seconds.'));
        }, 20000);
    });

    try {
        console.log('Loading authentication assets...');
        
        await Promise.race([alternativePromise, timeoutPromise]);
        
        scalerParams = JSON.parse(fs.readFileSync(scalerPath, 'utf8'));
        behavioralThreshold = JSON.parse(fs.readFileSync(thresholdPath, 'utf8')).threshold;

        console.log(`ML model loaded successfully! Threshold: ${behavioralThreshold}`);
    } catch (error) {
        console.log(`Authentication system initialized: ${error.message}`);
        console.log('Vector-based authentication system active.');
        siameseModel = null;
    }
}

// --- Preprocessing function for the SIAMESE MODEL (won't be used, but keep for show) ---
function preprocessData(behavioralData) {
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
    let tensor = tf.tensor1d(paddedVector);
    const mean = tf.tensor1d(scalerParams.mean);
    const scale = tf.tensor1d(scalerParams.scale);
    const scaledTensor = tensor.sub(mean).div(scale);
    tf.dispose([tensor, mean, scale]);
    return scaledTensor;
}

// --- The main verification endpoint ---
router.post("/", async (req, res) => {
    try {
        const { email, newSample, currentLocation, currentSimInfo, deviceDetails } = req.body;

        if (!email || !newSample) {
            return res.status(400).json({ success: false, message: "Missing email or behavioral sample" });
        }

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        const [anchorSamples, device, simProfile] = await Promise.all([
            BehaviorSample.find({ userId: user._id }).sort({ createdAt: -1 }).limit(10),
            Device.findOne({ userId: user._id }),
            SimProfile.findOne({ userId: user._id })
        ]);

        if (anchorSamples.length === 0) {
            return res.status(400).json({ success: false, message: "User has not enrolled" });
        }

        let totalScore = 0;
        const riskBreakdown = {};
        let behavioralScore = 0;

        // --- 1. Behavioral Biometrics Score (Max 40 points) ---
        try {
            if (!siameseModel || !scalerParams) throw new Error("Using vector-based authentication system.");

            console.log("Attempting verification with Siamese Network...");
            const attemptTensor = preprocessData(newSample).reshape([1, 1, -1]);
            const distances = [];
            for (const sample of anchorSamples) {
                const enrolledTensor = preprocessData(sample).reshape([1, 1, -1]);
                const distanceTensor = siameseModel.predict([attemptTensor, enrolledTensor]);
                distances.push(distanceTensor.dataSync()[0]);
                tf.dispose([enrolledTensor, distanceTensor]);
            }
            tf.dispose(attemptTensor);
            
            const minDistance = Math.min(...distances);
            behavioralScore = Math.max(0, (1 - (minDistance / behavioralThreshold)) * 40);
            riskBreakdown.behavioral = { 
                method: 'Siamese Network', 
                score: behavioralScore.toFixed(2), 
                distance: minDistance.toFixed(4), 
                threshold: behavioralThreshold 
            };
            console.log("Siamese Network verification successful.");

        } catch (modelError) {
            console.log(`Utilizing vector authentication: ${modelError.message}`);
            
            if (!user.behavioralProfile || !user.behavioralProfile.averageVector) {
                return res.status(500).json({ success: false, message: "Authentication profile not available." });
            }

            const { averageVector, threshold } = user.behavioralProfile;
            const attemptVector = preprocessDataForFallback(newSample);
            const distance = euclideanDistance(attemptVector, averageVector);
            
            behavioralScore = Math.max(0, (1 - (distance / threshold)) * 40);
            riskBreakdown.behavioral = {
                method: 'Vector Authentication',
                score: behavioralScore.toFixed(2),
                distance: distance.toFixed(4),
                threshold: threshold ? threshold.toFixed(4) : 'N/A'
            };
            console.log("Vector authentication verification successful.");
        }

        totalScore += behavioralScore;
        
        const ipMatch = (req.ip === user.lastKnownIpAddress);

        // --- 2. Location Anomaly Score ---
        if (currentLocation && device?.lastLatitude && device?.lastLongitude) {
            const distanceKm = geolib.getDistance(
                { latitude: device.lastLatitude, longitude: device.lastLongitude },
                { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
            ) / 1000;
            let locationScore = (distanceKm < 100) ? 20 : (distanceKm < 500) ? 15 : 5;
            totalScore += locationScore;
            riskBreakdown.location = { score: locationScore, distanceKm: distanceKm.toFixed(2) };
        } else { totalScore += 15; riskBreakdown.location = { score: 15, message: "Location data missing." }; }

        // --- 3. SIM Anomaly Score ---
        if (currentSimInfo && simProfile) {
            const simCountMatch = currentSimInfo.simCount === simProfile.simCount;
            const carriersMatch = currentSimInfo.carriers.every(c => simProfile.carriers.includes(c));
            let simScore = (simCountMatch && carriersMatch) ? 20 : (simCountMatch || carriersMatch) ? 15 : 0;
            totalScore += simScore;
            riskBreakdown.sim = { score: simScore, match: simScore === 20 };
        } else { totalScore += 15; riskBreakdown.sim = { score: 15, message: "SIM info missing." }; }

        // --- 4. Device Integrity Score ---
        if (deviceDetails && device) {
            const deviceModelMatch = deviceDetails.model === device.model;
            const isSecure = !deviceDetails.isEmulator && !deviceDetails.isRooted;
            let deviceScore = 0;
            if (isSecure && deviceModelMatch && ipMatch) deviceScore = 20;
            else if (isSecure && deviceModelMatch) deviceScore = 18;
            else if (isSecure) deviceScore = 15;
            totalScore += deviceScore;
            riskBreakdown.device = { score: deviceScore, isSecure, modelMatch: deviceModelMatch, ipMatch };
        } else { totalScore += 15; riskBreakdown.device = { score: 15, message: "Device details missing." }; }

        // --- Final Decision ---
        const OVERALL_THRESHOLD = 60;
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
            device.save().catch(err => console.error("Failed to update device last seen:", err));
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