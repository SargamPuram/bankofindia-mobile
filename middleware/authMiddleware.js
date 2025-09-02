const jwt = require('jsonwebtoken');
const Session = require('../models/sessionSchema'); // Ensure the path is correct

const authMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.header('Authorization');
        if (!authHeader) {
            return res.status(401).json({ success: false, message: "Access denied. No token provided." });
        }

        const token = authHeader.replace('Bearer ', '');
        if (!token) {
            return res.status(401).json({ success: false, message: "Malformed token." });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET || "dev-secret");

        // Find the specific, active session associated with this token
        const session = await Session.findOne({
            userId: decoded.userId,
            token: token,
            isActive: true
        });

        if (!session) {
            return res.status(401).json({ success: false, message: "Session not found or has been invalidated." });
        }

        // Attach the validated session to the request object for the next handler
        req.session = session;
        next();

    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ success: false, message: "Token has expired." });
        }
        res.status(401).json({ success: false, message: "Invalid token." });
    }
};