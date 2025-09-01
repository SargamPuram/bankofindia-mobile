// backend/models/RiskEvent.js
const mongoose = require("mongoose");

const riskEventSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  deviceId: { type: mongoose.Schema.Types.ObjectId, ref: "Device" },
  score: Number,                 // 0–100
  reasons: [{ name: String, points: Number }],
  outcome: String,               // "ALLOW", "STEP_UP", "BLOCK"
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("RiskEvent", riskEventSchema);
