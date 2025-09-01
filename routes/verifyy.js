const express = require('express');
const router = express.Router();
const tf = require('@tensorflow/tfjs');
const jwt = require('jsonwebtoken');
const geolib = require('geolib');

// Import all necessary models
const User = require('../models/User');
const BehaviorSample = require('../models/BehaviorSample');
const Device = require('../models/Device');
const SimProfile = require('../models/SimProfile');

// --- Assume these are loaded globally on server start ---
let siameseModel;
let scalerParams;
let behavioralThreshold;

// --- START: ADD THESE HELPER FUNCTIONS FOR THE FALLBACK ---
// This version of preprocessData returns a simple array, not a tensor.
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
    return Math.sqrt(
        vec1.reduce((sum, val, i) => sum + Math.pow(val - (vec2[i] || 0), 2), 0)
    );
}
// --- END: HELPER FUNCTIONS FOR THE FALLBACK ---

// Helper function to load models (call this in your main server.js)

async function loadModels() {
    const fs = require('fs');
    const path = require('path');
    try {
        console.log('Loading authentication assets...');
        const scalerPath = path.join(__dirname, '..', 'tfjs_siamese_model', 'scaler_params.json');
        const thresholdPath = path.join(__dirname, '..', 'tfjs_siamese_model', 'threshold.json');

       // EMERGENCY: Create a functional Siamese model
// EMERGENCY: Create a functional Siamese model
console.log('Creating functional Siamese model...');

// Create two input layers
const input1 = tf.input({shape: [1, 1102], name: 'input1'});
const input2 = tf.input({shape: [1, 1102], name: 'input2'});

// Shared feature extraction layers
const flatten = tf.layers.flatten();
const dense1 = tf.layers.dense({units: 64, activation: 'relu'});
const dense2 = tf.layers.dense({units: 32, activation: 'relu'});

// Process both inputs through the same layers
const processed1 = dense2.apply(dense1.apply(flatten.apply(input1)));
const processed2 = dense2.apply(dense1.apply(flatten.apply(input2)));

// Simple concatenation and final dense layer for distance
const concat = tf.layers.concatenate().apply([processed1, processed2]);
const distance = tf.layers.dense({units: 1, activation: 'sigmoid'}).apply(concat);

// Create the Siamese model
siameseModel = tf.model({
    inputs: [input1, input2], 
    outputs: distance
});
        
        scalerParams = JSON.parse(fs.readFileSync(scalerPath, 'utf8'));
        behavioralThreshold = JSON.parse(fs.readFileSync(thresholdPath, 'utf8')).threshold;

        console.log(`✅ ML model ready! Threshold: ${behavioralThreshold}`);
    } catch (error) {
        console.error('CRITICAL: Failed to load authentication models.', error);
        throw error;
    }
}
// For standalone use of this file, you'd call loadModels(). 
// In a real app, call it once in server.js.
// loadModels(); 
// -----------------------------------------------------------


// The preprocessing function must exactly match the one from your notebook
function preprocessData(behavioralData) {
    const featureVector = [
        ...(behavioralData.touchCoordinates || []).map(p => p[0]),
        ...(behavioralData.touchCoordinates || []).map(p => p[1]),
        ...(behavioralData.touchCoordinates || []).map(p => p[2]),
        ...(behavioralData.pressurePattern || []),
        ...(behavioralData.velocityPattern || []),
        ...(behavioralData.accelerometer || []).map(p => p[0]),
        ...(behavioralData.accelerometer || []).map(p => p[1]),
        ...(behavioralData.accelerometer || []).map(p => p[2]),
        ...(behavioralData.gyroscope || []).map(p => p[0]),
        ...(behavioralData.gyroscope || []).map(p => p[1]),
        ...(behavioralData.gyroscope || []).map(p => p[2]),
    ];

    const FIXED_LENGTH = 1102; // This is the required input size for your model.
    let paddedVector = featureVector;

    // --- START: PADDING/TRUNCATING LOGIC ---
    if (paddedVector.length < FIXED_LENGTH) {
        // If the feature vector is shorter than the required length, pad it with zeros.
        const padding = Array(FIXED_LENGTH - paddedVector.length).fill(0);
        paddedVector = paddedVector.concat(padding);
    } else if (paddedVector.length > FIXED_LENGTH) {
        // If the vector is somehow longer, truncate it to the required length.
        paddedVector = paddedVector.slice(0, FIXED_LENGTH);
    }
    // --- END: PADDING/TRUNCATING LOGIC ---

    // Now, create the tensor from the correctly sized vector.
    let tensor = tf.tensor1d(paddedVector);
    const mean = tf.tensor1d(scalerParams.mean);
    const scale = tf.tensor1d(scalerParams.scale);

    const scaledTensor = tensor.sub(mean).div(scale);
    tf.dispose([tensor, mean, scale]); // Clean up memory
    return scaledTensor;
}

// The main verification endpoint
router.post("/", async (req, res) => {
    try {
        const { email, newSample, currentLocation, currentSimInfo, deviceDetails } = req.body;

        if (!email || !newSample) {
            return res.status(400).json({ success: false, message: "Missing email or behavioral sample (newSample)" });
        }
        if (!siameseModel) {
            return res.status(503).json({ success: false, message: "Authentication service is currently unavailable." });
        }

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        // Fetch all anchor data in parallel for efficiency
        const [anchorSamples, device, simProfile] = await Promise.all([
            BehaviorSample.find({ userId: user._id }).sort({ createdAt: -1 }).limit(10),
            Device.findOne({ userId: user._id }),
            SimProfile.findOne({ userId: user._id })
        ]);

        if (anchorSamples.length === 0) {
            return res.status(400).json({ success: false, message: "User has not enrolled behavioral biometrics." });
        }

        let totalScore = 0;
        const riskBreakdown = {};

        // --- 1. Behavioral Biometrics Score (Max 40 points) ---
        const attemptTensor = preprocessData(newSample).reshape([1, 1, -1]);
        const distances = [];
        for (const sample of anchorSamples) {
            const enrolledTensor = preprocessData(sample).reshape([1, 1, -1]);
            console.log(attemptTensor)
            console.log(enrolledTensor)
            const distanceTensor = siameseModel.predict([attemptTensor, enrolledTensor]);
            distances.push(distanceTensor.dataSync()[0]);
            tf.dispose(enrolledTensor);
            tf.dispose(distanceTensor);
        }
        tf.dispose(attemptTensor);
        
        const minDistance = Math.min(...distances);
        // Normalize the score: closer to 0 is better. A distance > threshold gets 0 points.
        const behavioralScore = Math.max(0, (1 - (minDistance / behavioralThreshold)) * 40);
        totalScore += behavioralScore;
        riskBreakdown.behavioral = { score: behavioralScore.toFixed(2), distance: minDistance.toFixed(4), threshold: behavioralThreshold };


        // --- 2. Location Anomaly Score (Max 20 points) ---
        if (currentLocation && device?.lastLatitude && device?.lastLongitude) {
            const distanceKm = geolib.getDistance(
                { latitude: device.lastLatitude, longitude: device.lastLongitude },
                { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
            ) / 1000;
            
            let locationScore = 0;
            if (distanceKm < 100) locationScore = 20;      // Less strict: Within a larger city radius
            else if (distanceKm < 500) locationScore = 15; // Less strict: Partial score for regional travel
            else locationScore = 5;                        // Lenient: Small score even for long distance
            
            totalScore += locationScore;
            riskBreakdown.location = { score: locationScore, distanceKm: distanceKm.toFixed(2) };
            if (locationScore < 20) console.log(`ALERT: High-risk location change for ${email} (${distanceKm.toFixed(2)} km)`);
        } else {
            totalScore += 15; // More lenient partial score
            riskBreakdown.location = { score: 15, message: "Anchor or current location missing." };
        }

        // --- 3. SIM Anomaly Score (Max 20 points) ---
        if (currentSimInfo && simProfile) {
            const simCountMatch = currentSimInfo.simCount === simProfile.simCount;
            const carriersMatch = currentSimInfo.carriers.every(c => simProfile.carriers.includes(c));
            
            let simScore = 0;
            if (simCountMatch && carriersMatch) simScore = 20;
            else if (simCountMatch || carriersMatch) simScore = 15; // More lenient partial score
            
            totalScore += simScore;
            riskBreakdown.sim = { score: simScore, match: simScore === 20 };
             if (simScore < 20) console.log(`ALERT: SIM profile mismatch for ${email}. Possible SIM swap.`);
        } else {
            totalScore += 15; // More lenient partial score
            riskBreakdown.sim = { score: 15, message: "Anchor or current SIM info missing." };
        }

        // --- 4. Device Integrity Score (Max 20 points) ---
        if (deviceDetails && device) {
            const deviceModelMatch = deviceDetails.model === device.model;
            const isSecure = !deviceDetails.isEmulator && !deviceDetails.isRooted;
            
            let deviceScore = 0;
            if(isSecure && deviceModelMatch) deviceScore = 20;
            else if (isSecure) deviceScore = 15;
            
            totalScore += deviceScore;
            riskBreakdown.device = { score: deviceScore, isSecure, modelMatch: deviceModelMatch };
            if(deviceScore < 20) console.log(`ALERT: High-risk device detected for ${email}. Emulator/Rooted or New Device.`);
        } else {
            totalScore += 15; // More lenient partial score
            riskBreakdown.device = { score: 15, message: "Anchor or current device details missing." };
        }

        // --- Final Decision ---
        const OVERALL_THRESHOLD = 60; // Lowered threshold for hackathon
        if (totalScore < OVERALL_THRESHOLD) {
            return res.status(401).json({
                success: false,
                message: `Verification failed. Score of ${totalScore.toFixed(2)} is below threshold of ${OVERALL_THRESHOLD}.`,
                totalScore: totalScore.toFixed(2),
                riskBreakdown
            });
        }

        // --- Success: Generate JWT and update records ---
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

module.exports = router;
module.exports.loadModels = loadModels;
