const express = require('express');
const router = express.Router();
const geolib = require('geolib');
const jwt = require('jsonwebtoken'); // Required to verify the token
const Session = require('../models/sessionSchema'); // Your provided Session model

// The heartbeat endpoint for continuous authentication
router.post('/heartbeat', async (req, res) => {
    try {
        // --- MANUAL AUTHENTICATION LOGIC ---
        // This logic finds the correct session from the database before any checks are run.

        // 1. Get the token from the 'Authorization' header
        const authHeader = req.header('Authorization');
        if (!authHeader) {
            return res.status(401).json({ success: false, message: "Access denied. No token provided." });
        }

        const token = authHeader.replace('Bearer ', '');
        if (!token) {
            return res.status(401).json({ success: false, message: "Malformed token." });
        }

        // 2. Verify the token to ensure it's valid and get the user's ID
        const decoded = jwt.verify(token, process.env.JWT_SECRET || "dev-secret");

        // 3. Find the active session document in the database using the token
        const session = await Session.findOne({
            userId: decoded.userId,
            token: token,
            isActive: true
        });

        // 4. If no session is found, access is denied
        if (!session) {
            return res.status(401).json({ success: false, message: "Session not found or has been invalidated." });
        }

        // --- All checks can now run safely because the 'session' object is valid ---
        const { currentLocation, currentIpAddress } = req.body;

        // --- FRAUD CHECK 1: IP Address Change ---
        if (session.ipAddress !== currentIpAddress) {
            console.log(`[FRAUD ALERT] IP mismatch for user ${session.userId}. Old: ${session.ipAddress}, New: ${currentIpAddress}`);
            session.isActive = false;
            await session.save();
            return res.status(401).json({ success: false, message: "Session invalidated due to security risk (IP change)." });
        }

        // --- FRAUD CHECK 2: Impossible Travel ---
        const initialLocation = session.location;
        if (initialLocation?.latitude && currentLocation?.latitude) {
            const distanceKm = geolib.getDistance(
                { latitude: initialLocation.latitude, longitude: initialLocation.longitude },
                { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
            ) / 1000;
            // 
            const IMPOSSIBLE_TRAVEL_THRESHOLD_KM = 50;
            if (distanceKm > IMPOSSIBLE_TRAVEL_THRESHOLD_KM) {
                console.log(`[FRAUD ALERT] Impossible travel detected for user ${session.userId}. Distance: ${distanceKm}km`);
                session.isActive = false;
                await session.save();
                return res.status(401).json({ success: false, message: "Session invalidated due to security risk (location anomaly)." });
            }
        }
        
        // If all checks pass, update the lastSeenAt timestamp
        session.lastSeenAt = new Date(); // Use new Date() for consistency
        await session.save();

        res.status(200).json({ success: true, message: "Session is active and secure." });

    } catch (err) {
        // This block will catch errors from jwt.verify, like an expired token
        if (err.name === 'TokenExpiredError' || err.name === 'JsonWebTokenError') {
             return res.status(401).json({ success: false, message: "Invalid or expired token." });
        }
        console.error("Heartbeat Server Error:", err);
        res.status(500).json({ success: false, message: "Server error during session check." });
    }
});

module.exports = router;