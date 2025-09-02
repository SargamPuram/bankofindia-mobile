// routes/enroll.js
const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Device = require('../models/Device');
const SimProfile = require('../models/SimProfile');
const BehaviorSample = require('../models/BehaviorSample');
const UserSignature = require('../models/UserSignature');
const mongoose = require('mongoose');

// --- Helper Functions ---
function preprocessData(behavioralData) {
    // Flatten all available sample data into a single feature vector without padding
    return [
        ...(behavioralData.touchCoordinates || []).flat(),
        ...(behavioralData.pressurePattern || []),
        ...(behavioralData.velocityPattern || []),
        ...(behavioralData.accelerometer || []).flat(),
        ...(behavioralData.gyroscope || []).flat(),
    ];
}

function calculateAverageVector(vectors) {
    if (vectors.length === 0) return [];
    const sum = vectors.reduce((acc, vector) => {
        vector.forEach((val, i) => {
            acc[i] = (acc[i] || 0) + val;
        });
        return acc;
    }, []);
    return sum.map(val => val / vectors.length);
}

function euclideanDistance(vec1, vec2) {
    let sum = 0;
    const maxLength = Math.max(vec1.length, vec2.length);
    for (let i = 0; i < maxLength; i++) {
        const val1 = vec1[i] || 0;
        const val2 = vec2[i] || 0;
        sum += Math.pow(val1 - val2, 2);
    }
    return Math.sqrt(sum);
}
// --- End Helper Functions ---

router.post('/', async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const {
            name,
            email,
            phone, // Assuming you send phone number for hashing
            deviceDetails,
            simInfo,
            location,
            samples = [],
            signatureBase64
        } = req.body;

        // --- Basic Validation ---
        if (!name || !email || !deviceDetails || !signatureBase64 || samples.length < 10) {
            return res.status(400).json({ success: false, message: "Missing required enrollment data or not enough behavioral samples (required 10)." });
        }

        // --- 1. Upsert User ---
        const user = await User.findOneAndUpdate(
            { email: email },
            { $setOnInsert: { name, email, lastKnownIpAddress: req.ip } },
            { new: true, upsert: true, session }
        );
        console.log(`✅ User profile processed for ${email}`);

        // --- 2. Upsert Device ---
        const device = await Device.findOneAndUpdate(
            { androidIdHash: deviceDetails.androidIdHash },
            { 
                $set: { 
                    userId: user._id,
                    ...deviceDetails,
                    lastLatitude: location?.latitude,
                    lastLongitude: location?.longitude,
                    lastIpAddress: req.ip
                } 
            },
            { new: true, upsert: true, session }
        );
        console.log(`✅ Device profile [${device.model}] processed for user ${user._id}`);

        // --- 3. Upsert SIM Profile ---
        if (simInfo && simInfo.sims) {
            await SimProfile.findOneAndUpdate(
                { userId: user._id },
                { 
                    $set: { 
                        deviceId: device._id,
                        ...simInfo
                    } 
                },
                { new: true, upsert: true, session }
            );
            console.log(`✅ SIM profile processed with ${simInfo.simCount} SIM(s).`);
        }

        // --- 4. Upsert User Signature ---
        await UserSignature.findOneAndUpdate(
            { userId: user._id },
            { $set: { signatureBase64 } },
            { new: true, upsert: true, session }
        );
        console.log(`✅ Signature image processed.`);

        // --- 5. Save Behavioral Samples ---
        // First, delete old samples for this user to avoid duplication on re-enrollment
        await BehaviorSample.deleteMany({ userId: user._id }, { session });
        const behaviorSamples = samples.map(sample => ({
            userId: user._id,
            deviceId: device._id,
            ...sample
        }));
        await BehaviorSample.insertMany(behaviorSamples, { session });
        console.log(`✅ ${samples.length} behavioral samples stored.`);
        
        // --- 6. Calculate and Save Behavioral Profile ---
        const enrolledVectors = samples.map(s => preprocessData(s));
        const averageVector = calculateAverageVector(enrolledVectors);
        const distances = enrolledVectors.map(v => euclideanDistance(v, averageVector));
        const avgDistance = distances.reduce((sum, d) => sum + d, 0) / distances.length;
        const threshold = avgDistance * 2.0; // Increased multiplier for more tolerance

        user.behavioralProfile = { averageVector, threshold };
        await user.save({ session });
        console.log(`✅ Behavioral profile calculated. Personal threshold set to: ${threshold.toFixed(4)}`);

        // If all operations succeed, commit the transaction
        await session.commitTransaction();

        res.status(201).json({
            success: true,
            message: `Enrollment successful for ${user.email}.`,
            userId: user._id,
            deviceId: device._id
        });

    } catch (error) {
        // If any error occurs, abort the transaction
        await session.abortTransaction();
        console.error('Enrollment Error:', error);
        res.status(500).json({ success: false, message: error.message || "An unknown error occurred during enrollment." });
    } finally {
        // End the session
        session.endSession();
    }
});

module.exports = router;