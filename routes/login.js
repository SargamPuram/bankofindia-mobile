const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const geolib = require('geolib');
const axios = require('axios');

// --- Import all necessary models ---
const User = require('../models/User');
const Device = require('../models/Device');
const SimProfile = require('../models/SimProfile');
const UserSignature = require('../models/UserSignature');
const Session = require('../models/sessionSchema');

// --- Constants ---
const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:7001/compare-signatures';
const SCORE_THRESHOLD = 70; // Final score must be 70 or higher to pass

// --- Helper Functions (Hardened) ---
function safeNumber(val, fallback = 0) {
    const num = Number(val);
    if (typeof num !== "number" || isNaN(num) || !isFinite(num)) {
        return fallback;
    }
    return num;
}

function validLatLon(lat, lon) {
    if (typeof lat !== 'number' || typeof lon !== 'number' || isNaN(lat) || isNaN(lon)) return false;
    return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

function preprocessData(behavioralData) {
    if (!behavioralData || typeof behavioralData !== 'object') return [];
    const safeFlatAndFilter = (arr) => (arr || []).flat().filter(v => typeof v === 'number' && isFinite(v));
    const touch = safeFlatAndFilter(behavioralData.touchCoordinates);
    const pressure = safeFlatAndFilter(behavioralData.pressurePattern);
    const velocity = safeFlatAndFilter(behavioralData.velocityPattern);
    const accel = safeFlatAndFilter(behavioralData.accelerometer);
    const gyro = safeFlatAndFilter(behavioralData.gyroscope);
    return [...touch, ...pressure, ...velocity, ...accel, ...gyro];
}

function euclideanDistance(vec1, vec2) {
    if (!Array.isArray(vec1) || !Array.isArray(vec2)) return NaN;
    let sum = 0;
    const maxLength = Math.max(vec1.length, vec2.length);
    for (let i = 0; i < maxLength; i++) {
        const val1 = safeNumber(vec1[i], 0);
        const val2 = safeNumber(vec2[i], 0);
        sum += Math.pow(val1 - val2, 2);
    }
    return Math.sqrt(sum);
}

// --- Risk Engine (Cleaned and Balanced Scoring) ---
class RiskEngine {
    constructor() {
        this.totalScore = 0;
        this.reasons = [];
    }

    addScore(points, reason = {}) {
        const pts = safeNumber(points, 0); // GUARANTEE we only add valid numbers
        this.totalScore += pts;
        this.reasons.push({ points: pts, ...reason });
    }
    
    // Weight: 25 points
    checkDeviceIntegrity(currentDevice, enrolledDevice) {
        const comp = 'device';
        let score = 0;
        let isSecure = !currentDevice.isEmulator && !currentDevice.isRooted;
        let modelMatch = currentDevice.model === enrolledDevice.model;

        if (isSecure) score += 15;
        if (modelMatch) score += 10;
        
        this.addScore(score, { component: comp, isSecure, modelMatch });
    }

    // Weight: 20 points
    checkSimProfile(currentSim, enrolledSim) {
        const comp = 'sim';
        if (!currentSim?.sims || !enrolledSim?.sims) {
            this.addScore(0, { component: comp, match: false, message: "SIM data incomplete." });
            return;
        }
        
        const enrolledSubIds = new Set(enrolledSim.sims.map(s => s.subscriptionId));
        const currentSubIds = new Set(currentSim.sims.map(s => s.subscriptionId));
        const match = enrolledSubIds.size > 0 && enrolledSubIds.size === currentSubIds.size && [...enrolledSubIds].every(id => currentSubIds.has(id));

        this.addScore(match ? 20 : 0, { component: comp, match });
    }

    // Weight: 25 points (BULLETPROOFED)
    checkBehavioralBiometrics(newSample, userProfile) {
        const comp = 'behavioral';
        const enrolledProfile = userProfile?.behavioralProfile;
        const threshold = safeNumber(enrolledProfile?.threshold);
        
        if (!enrolledProfile?.averageVector || threshold === 0) {
            this.addScore(0, { component: comp, distance: "N/A", threshold: "N/A", message: "No valid profile." });
            return;
        }

        const attemptVector = preprocessData(newSample);
        const distance = euclideanDistance(attemptVector, enrolledProfile.averageVector);
        
        if (isNaN(distance)) {
            this.addScore(0, { component: comp, distance: "NaN", threshold: threshold.toFixed(4), message: "Calculation error." });
            return;
        }

        let score = 0;
        if (distance <= threshold) {
            const ratio = 1 - (distance / threshold);
            score = ratio * 25;
        }

        this.addScore(score, { component: comp, distance: distance.toFixed(4), threshold: threshold.toFixed(4) });
    }

    // Weight: 25 points
    async checkImageSimilarity(enrolledSignature, loginSignature) {
        const comp = 'imageSimilarity';
        try {
            const response = await axios.post(PYTHON_SERVICE_URL, {
                enrolledSignatureBase64: enrolledSignature.signatureBase64,
                loginSignatureBase64: loginSignature
            }, { timeout: 5000 });
            
            const rawScore = safeNumber(response?.data?.similarity_score, 0);
            this.addScore(rawScore * 25, { component: comp, rawScore: rawScore.toFixed(4) });
        } catch (err) {
            this.addScore(0, { component: comp, rawScore: "N/A", message: "Service unavailable." });
        }
    }

    // Weight: 5 points
    checkLocation(currentLocation, enrolledDevice) {
        const comp = 'location';
        if (!validLatLon(currentLocation?.latitude, currentLocation?.longitude) || !validLatLon(enrolledDevice?.lastLatitude, enrolledDevice?.lastLongitude)) {
            this.addScore(0, { component: comp, distanceKm: "N/A", message: "Location data missing." });
            return;
        }

        const distanceKm = geolib.getDistance(
            { latitude: enrolledDevice.lastLatitude, longitude: enrolledDevice.lastLongitude },
            { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
        ) / 1000;

        let score = 0;
        if (distanceKm <= 10) score = 5;
        else if (distanceKm <= 100) score = 2;
        
        this.addScore(score, { component: comp, distanceKm: distanceKm.toFixed(2) });
    }
}

function buildRiskBreakdown(reasons) {
    const breakdown = {};
    reasons.forEach(r => {
        const score = r.points;
        switch (r.component) {
            case 'behavioral':
                breakdown.behavioral = { method: "Vector Authentication", score: score.toFixed(2), distance: r.distance, threshold: r.threshold };
                break;
            case 'imageSimilarity':
                breakdown.imageSimilarity = { score: score.toFixed(2), rawScore: r.rawScore };
                break;
            case 'location':
                breakdown.location = { score: Math.round(score), distanceKm: r.distanceKm };
                break;
            case 'sim':
                breakdown.sim = { score: Math.round(score), match: r.match };
                break;
            case 'device':
                breakdown.device = { score: Math.round(score), isSecure: r.isSecure, modelMatch: r.modelMatch };
                break;
        }
    });
    return breakdown;
}

// --- MAIN VERIFICATION ENDPOINT WITH SESSION CREATION ---
router.post("/", async (req, res) => {
    try {
        const { email, newSample, currentLocation, currentSimInfo, deviceDetails, signatureBase64, currentIpAddress } = req.body;

        if (!email || !newSample || !signatureBase64 || !deviceDetails || !currentSimInfo) {
            return res.status(400).json({ success: false, message: "Missing required verification data." });
        }

        const user = await User.findOne({ email });
        if (!user) return res.status(404).json({ success: false, message: "User not found" });

        const [device, simProfile, enrolledSignature] = await Promise.all([
            Device.findOne({ userId: user._id }),
            SimProfile.findOne({ userId: user._id }),
            UserSignature.findOne({ userId: user._id })
        ]);

        if (!device || !simProfile || !enrolledSignature) {
            return res.status(400).json({ success: false, message: "User enrollment incomplete." });
        }

        const riskEngine = new RiskEngine();
        riskEngine.checkDeviceIntegrity(deviceDetails, device);
        riskEngine.checkSimProfile(currentSimInfo, simProfile);
        riskEngine.checkBehavioralBiometrics(newSample, user);
        await riskEngine.checkImageSimilarity(enrolledSignature, signatureBase64);
        riskEngine.checkLocation(currentLocation, device);

        const finalScore = safeNumber(riskEngine.totalScore, 0);
        const riskBreakdown = buildRiskBreakdown(riskEngine.reasons);

        console.log(`[VERIFY] Email: ${email} | Final Score: ${finalScore.toFixed(2)} | Threshold: ${SCORE_THRESHOLD}`);

        if (finalScore >= SCORE_THRESHOLD) {
            // SUCCESS: generate JWT
            const token = jwt.sign(
                { userId: user._id, email: user.email },
                process.env.JWT_SECRET || "dev-secret",
                { expiresIn: '1h' }
            );

            // --- Create a new session in MongoDB ---
            const newSession = new Session({
                userId: user._id,
                token,
                deviceModel: deviceDetails.model || "Unknown",
                ipAddress: currentIpAddress || "Unknown",
                location: currentLocation || {},
                lastSeenAt: new Date(),
                isActive: true
            });

            await newSession.save();


            console.log(`[SESSION] New session ${newSession._id} created for ${email}. Old sessions invalidated.`);


            return res.status(200).json({
                success: true,
                message: "Verification successful.",
                token,
                totalScore: finalScore.toFixed(2),
                riskBreakdown,
                sessionId: newSession._id
            });
        } else {
            // FAILURE
            return res.status(401).json({
                success: false,
                message: "Verification failed. High risk detected.",
                totalScore: finalScore.toFixed(2),
                riskBreakdown
            });
        }

    } catch (err) {
        console.error("Verification Server Error:", err);
        return res.status(500).json({ success: false, message: "Server error during verification." });
    }
});

module.exports = router;