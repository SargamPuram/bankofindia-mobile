// routes/enroll.js
const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Device = require('../models/Device');
const SimProfile = require('../models/SimProfile');
const BehaviorSample = require('../models/BehaviorSample');
const UserSignature = require('../models/UserSignature');

// router.post('/', async (req, res) => {
//     try {
//         const { name, email, deviceId, samples, location, simInfo, deviceDetails } = req.body;

//         // Save user
//         let user = await User.findOne({ email });
//         if (!user) {
//             user = new User({ name, email });
//             await user.save();
//         }

//         // Save device details
//         const device = new Device({
//             userId: user._id,
//             androidIdHash: deviceId,
//             model: deviceDetails.model,
//             osVersion: deviceDetails.osVersion,
//             isEmulator: deviceDetails.isEmulator,
//             isRooted: deviceDetails.isRooted,
//             lastLatitude: location?.latitude,
//             lastLongitude: location?.longitude
//         });
//         await device.save();

//         // Save SIM profile
//         const simProfile = new SimProfile({
//             userId: user._id,
//             deviceId: device._id,
//             simCount: simInfo?.simCount || 0,
//             carriers: [simInfo?.carrier || ''],
//             mccMncs: [`${simInfo?.countryIso || '000'}-01`],
//             isRoaming: false
//         });
//         await simProfile.save();

//         // Save behavior samples
//         const behaviorSamples = samples.map(sample => ({
//             userId: user._id,
//             deviceId: device._id,
//             touchCoordinates: sample.touchCoordinates,
//             pressurePattern: sample.pressurePattern,
//             velocityPattern: sample.velocityPattern,
//             accelerometer: sample.accelerometer,
//             gyroscope: sample.gyroscope
//         }));

//         await BehaviorSample.insertMany(behaviorSamples);

//         res.status(201).json({ success: true, userId: user._id });
//     } catch (error) {
//         console.error('Enroll error:', error);
//         res.status(500).json({ success: false, error: error.message });
//     }
// });
// routes/enroll.js
// router.post('/', async (req, res) => {
//     try {
//         const { name, email, deviceId, samples, deviceDetails } = req.body;

//         // For development, we'll create a user if one doesn't exist
//         let user = await User.findOne({ email });
//         if (!user) {
//             user = new User({ name, email });
//             await user.save();
//         }

//         // Create or update device
//         let device = await Device.findOne({ androidIdHash: deviceId });
//         if (!device) {
//             device = new Device({
//                 userId: user._id,
//                 androidIdHash: deviceId,
//                 model: deviceDetails.model,
//                 osVersion: deviceDetails.osVersion,
//                 isEmulator: deviceDetails.isEmulator,
//                 isRooted: deviceDetails.isRooted
//             });
//             await device.save();
//         }

//         res.status(201).json({
//             success: true,
//             userId: user._id,
//             message: "Enrollment successful"
//         });
//     } catch (error) {
//         console.error('Enroll error:', error);
//         res.status(500).json({
//             success: false,
//             error: error.message || "Unknown error occurred"
//         });
//     }
// });

// --- START: ADD THESE HELPER FUNCTIONS AT THE TOP ---
function preprocessData(behavioralData) {
    const featureVector = [
        ...(behavioralData.touchCoordinates || []).flatMap(p => [p[0], p[1], p[2]]),
        ...(behavioralData.pressurePattern || []),
        ...(behavioralData.velocityPattern || []),
        ...(behavioralData.accelerometer || []).flatMap(p => [p[0], p[1], p[2]]),
        ...(behavioralData.gyroscope || []).flatMap(p => [p[0], p[1], p[2]]),
    ];
    const FIXED_LENGTH = 1102; // Make sure this matches your model's expected input
    let paddedVector = featureVector;
    if (paddedVector.length < FIXED_LENGTH) {
        paddedVector = paddedVector.concat(Array(FIXED_LENGTH - paddedVector.length).fill(0));
    } else if (paddedVector.length > FIXED_LENGTH) {
        paddedVector = paddedVector.slice(0, FIXED_LENGTH);
    }
    return paddedVector;
}

function calculateAverageVector(vectors) {
    const sum = vectors.reduce((acc, vector) => {
        vector.forEach((val, i) => {
            acc[i] = (acc[i] || 0) + val;
        });
        return acc;
    }, []);
    return sum.map(val => val / vectors.length);
}

function euclideanDistance(vec1, vec2) {
    return Math.sqrt(
        vec1.reduce((sum, val, i) => sum + Math.pow(val - vec2[i], 2), 0)
    );
}
// --- END: HELPER FUNCTIONS ---


router.post('/', async (req, res) => {
    try {
        const {
            name,
            email,
            deviceId,
            samples = [],
            deviceDetails,
            location,
            simInfo,
            accelerometerData = [],
            gyroscopeData = [],
            signatureBase64 
        } = req.body;

        // Create or update user
        let user = await User.findOne({ email });
        if (!user) {
            user = new User({ name, email });
            await user.save();
        }
// <-- START: NEW LOGIC TO SAVE THE SIGNATURE IMAGE ---
        // After the user is created, save the signature linked to that user.
        const existingSignature = await UserSignature.findOne({ userId: user._id });
        if (!existingSignature) {
            const newSignature = new UserSignature({
                userId: user._id, // Link to the user we just created/found
                signatureBase64: signatureBase64,
            });
            await newSignature.save();
            console.log(`✅ Signature image saved for ${user.email}`);
        }
        // <-- END: NEW SIGNATURE LOGIC ---


        // Create or update device
        let device = await Device.findOne({ androidIdHash: deviceId });
        if (!device) {
            device = new Device({
                userId: user._id,
                androidIdHash: deviceId,
                model: deviceDetails.model,
                osVersion: deviceDetails.osVersion,
                isEmulator: deviceDetails.isEmulator,
                isRooted: deviceDetails.isRooted,
                ...(location && {
                    lastLatitude: location.latitude,
                    lastLongitude: location.longitude
                })
            });
            await device.save();
        }

        // Save SIM profile if available
        if (simInfo) {
            let simProfile = await SimProfile.findOne({ userId: user._id });
            if (!simProfile) {
                simProfile = new SimProfile({
                    userId: user._id,
                    deviceId: device._id,
                    simCount: simInfo.simCount,
                    carriers: [simInfo.carrier],
                    mccMncs: [`${simInfo.countryIso}-01`],
                    isRoaming: false
                });
                await simProfile.save();
            }
        }

        // Save behavior samples if available
        if (samples && samples.length > 0) {
            const behaviorSamples = samples.map(sample => ({
                userId: user._id,
                deviceId: device._id,
                touchCoordinates: sample.touchCoordinates,
                pressurePattern: sample.pressurePattern,
                velocityPattern: sample.velocityPattern,
                accelerometer: sample.accelerometer,
                gyroscope: sample.gyroscope
            }));
            await BehaviorSample.insertMany(behaviorSamples);
        }
        // --- START: NEW LOGIC TO CREATE THE BEHAVIORAL PROFILE ---

            // 1. Preprocess all 10 samples into vectors
            const enrolledVectors = samples.map(s => preprocessData(s));

            // 2. Calculate the single "average" signature vector
            const averageVector = calculateAverageVector(enrolledVectors);

            // 3. Calculate how much the user typically deviates from their own average
            const distances = enrolledVectors.map(v => euclideanDistance(v, averageVector));
            const avgDistance = distances.reduce((sum, d) => sum + d, 0) / distances.length;
            
            // 4. Set a personal threshold. The multiplier (e.g., 1.5) gives some wiggle room.
            const threshold = avgDistance * 1.5;

            // 5. Save the profile and IP address to the User model
            user.behavioralProfile = { averageVector, threshold };
            user.lastKnownIpAddress = req.ip; // Capture the IP address
            await user.save();

            console.log(`✅ Behavioral profile created for ${user.email}. Threshold: ${threshold}`);

            // --- END: NEW LOGIC ---


        // Save sensor data if available
        if (accelerometerData.length > 0 || gyroscopeData.length > 0) {
            const sensorEvent = new SessionEvent({
                userId: user._id,
                deviceId: device._id,
                eventType: "SENSOR_DATA",
                eventData: {
                    accelerometer: accelerometerData,
                    gyroscope: gyroscopeData
                }
            });
            await sensorEvent.save();
        }

        res.status(201).json({
            success: true,
            userId: user._id,
            message: "Enrollment successful"
        });
    } catch (error) {
        console.error('Enroll error:', error);
        res.status(500).json({
            success: false,
            error: error.message || "Unknown error occurred"
        });
    }
});

module.exports = router;