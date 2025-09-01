// GET /test-verify-data?email=example@email.com
const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken"); // npm install jsonwebtoken
const geolib = require("geolib"); // npm install geolib (for location distance)
const User = require("../models/User");
const BehaviorSample = require("../models/BehaviorSample");
const Device = require("../models/Device");
const SimProfile = require("../models/SimProfile");


// GET /test-verify-data?email=example@email.com
router.get("/", async (req, res) => {
    try {
        const { email } = req.query;
        if (!email) {
            return res.status(400).json({ success: false, message: "Missing email query parameter" });
        }

        // Find user
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        // Fetch a legit enrolled sample
        const legitSample = await BehaviorSample.findOne({ userId: user._id });
        if (!legitSample) {
            return res.status(400).json({ success: false, message: "No enrollment data found for user" });
        }

        // Fetch related data for optional fields
        const device = await Device.findOne({ userId: user._id });
        const simProfile = await SimProfile.findOne({ userId: user._id });

        // Structure for test data
        const testData = {
            email,
            newSample: {
                touchCoordinates: legitSample.touchCoordinates || [],
                pressurePattern: legitSample.pressurePattern || [],
                velocityPattern: legitSample.velocityPattern || [],
                accelerometer: legitSample.accelerometer || [],
                gyroscope: legitSample.gyroscope || []
            },
            currentLocation: {
                latitude: device?.lastLatitude || 0,
                longitude: device?.lastLongitude || 0
            },
            currentSimInfo: {
                simCount: simProfile?.simCount || 1,
                carriers: simProfile?.carriers || ["Default"],
                mccMncs: simProfile?.mccMncs || ["000-00"],
                isRoaming: simProfile?.isRoaming || false
            },
            deviceDetails: {
                model: device?.model || "Unknown",
                osVersion: device?.osVersion || "Unknown",
                isEmulator: device?.isEmulator || false,
                isRooted: device?.isRooted || false
            }
        };

        res.status(200).json({
            success: true,
            testData // Single object ready for /verify testing
        });
    } catch (err) {
        console.error("Test data error:", err);
        res.status(500).json({ success: false, message: "Server error fetching test data" });
    }
});

module.exports = router;