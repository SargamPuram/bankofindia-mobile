const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Session = require("../models/sessionSchema");

// This middleware will protect our routes
const authMiddleware = async (req, res, next) => {
    let token;

    // The token is sent in the "Authorization" header like this: "Bearer <token>"
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer")) {
        try {
            // 1. Get token from header
            token = req.headers.authorization.split(" ")[1];

            // 2. Verify the token using the secret key
            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            // 3. Find the active session in the database
            const session = await Session.findOne({ userId: decoded.userId, token: token, isActive: true });
            
            if (!session) {
                return res.status(401).json({ success: false, message: "Not authorized, session is invalid or has ended." });
            }

            // 4. Attach user and session info to the request object
            // This makes it available to any protected route later on
            req.user = await User.findById(decoded.userId).select("-password"); // .select('-password') prevents sending the password hash
            req.session = session;
            
            // Update the lastSeen timestamp
            session.lastSeenAt = Date.now();
            await session.save();

            next(); // Move on to the next step (the actual route handler)

        } catch (error) {
            console.error("Token verification failed:", error.message);
            res.status(401).json({ success: false, message: "Not authorized, token failed." });
        }
    }

    if (!token) {
        res.status(401).json({ success: false, message: "Not authorized, no token provided." });
    }
};

module.exports = { authMiddleware };
