const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const Session = require("../models/sessionSchema"); // Your Mongoose Session model
const authMiddleware = require("../middleware/authMiddleware"); // Your JWT verification middleware

// This is the endpoint our Android app will call every 30 seconds.
// POST /api/session/verify
router.post("/verify", async (req, res) => {
    try {
        // The authMiddleware has already verified the JWT and attached its payload to req.user
        const { sessionId } = req.user; // Assuming sessionId is in the JWT payload
        const currentIp = req.ip; // Express provides the IP of the incoming request

        const session = await Session.findById(sessionId);

        if (!session || !session.isActive) {
            return res.status(401).json({ 
                isValid: false, 
                message: "Session not found or has been terminated." 
            });
        }

        // --- THE CORE ANOMALY CHECK ---
        // Compare the IP from the current request with the IP stored when the session was created.
        if (session.ipAddress !== currentIp) {
            console.log(`IP mismatch detected for session ${sessionId}. Stored: ${session.ipAddress}, Current: ${currentIp}`);
            
            // Invalidate the session in the database
            session.isActive = false;
            await session.save();

            // Respond that the session is no longer valid.
            return res.status(200).json({ 
                isValid: false, 
                message: "IP address has changed. Session terminated for security."
            });
        }

        // If everything is okay, update the 'lastSeenAt' timestamp and confirm validity.
        session.lastSeenAt = new Date();
        await session.save();

        res.status(200).json({ 
            isValid: true, 
            message: "Session is active and valid." 
        });

    } catch (error) {
        console.error("Session verification error:", error);
        res.status(500).json({ isValid: false, message: "Server error during session verification." });
    }
});

module.exports = router;