const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema({
    userId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: "User",
        required: true 
    },
    // The JWT token associated with this session
    token: { 
        type: String, 
        required: true,
        unique: true
    },
    // Context about the session for anomaly detection
    deviceModel: { type: String },
    ipAddress: { type: String },
    location: {
        latitude: Number,
        longitude: Number
    },
    lastSeenAt: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Session", sessionSchema);
