// routes/sessionEvents.js
const express = require('express');
const router = express.Router();
const SessionEvent = require('../models/SessionEvent');
const User = require('../models/User');

// Log session event
// router.post('/', async (req, res) => {
//     try {
//         const { deviceId, eventType, eventData } = req.body;

//         // Find user by deviceId
//         const user = await User.findOne({ 'device.androidIdHash': deviceId });
//         if (!user) {
//             return res.status(404).json({ success: false, error: "User not found" });
//         }

//         // Create and save session event
//         const sessionEvent = new SessionEvent({
//             userId: user._id,
//             deviceId,
//             eventType,
//             eventData
//         });

//         await sessionEvent.save();

//         // For keystroke events, we can analyze them in real-time
//         if (eventType === 'KEYSTROKE_DYNAMICS') {
//             // Here you would add your anomaly detection logic
//             // For now, we'll just log it
//             console.log(`Keystroke event recorded for user ${user._id}`);
//         }

//         // For swipe events
//         if (eventType === 'SWIPE_DYNAMICS') {
//             // Here you would add your anomaly detection logic
//             console.log(`Swipe event recorded for user ${user._id}`);
//         }

//         res.status(201).json({ success: true });
//     } catch (error) {
//         console.error("Session event error:", error);
//         res.status(500).json({ success: false, error: error.message });
//     }
// });

// routes/sessionEvents.js
// routes/sessionEvents.js


router.post('/', async (req, res) => {
    try {
        const { deviceId, userEmail, eventType, eventData } = req.body;

        // Find user by email first if provided
        let user = null;
        if (userEmail) {
            user = await User.findOne({ email: userEmail });
        }

        // If no user found by email, try to find by deviceId
        if (!user && deviceId) {
            user = await User.findOne({ 'device.androidIdHash': deviceId });
        }

        // If we still don't have a user, create a temporary one (for development only)
        if (!user) {
            console.warn("No user found for deviceId or email, creating temporary user for development");
            user = new User({
                name: "Temporary User",
                email: userEmail || "temp@example.com"
            });
            await user.save();
        }

        // Create and save session event with the userId
        const sessionEvent = new SessionEvent({
            userId: user._id,
            deviceId,
            eventType,
            eventData
        });

        await sessionEvent.save();

        console.log(`Session event recorded: ${eventType} for user ${user._id}`);
        res.status(201).json({
            success: true,
            message: "Session event recorded successfully"
        });
    } catch (error) {
        console.error("Session event error:", error);
        res.status(500).json({
            success: false,
            error: error.message || "Unknown error occurred"
        });
    }
});

module.exports = router;
