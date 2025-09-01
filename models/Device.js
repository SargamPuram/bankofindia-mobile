// models/Device.js
const mongoose = require('mongoose');

const deviceSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  platform: { type: String, default: "Android" },
  model: { type: String, required: true },
  osVersion: { type: String, required: true },
  androidIdHash: { type: String, required: true, unique: true },
  isEmulator: { type: Boolean, default: false },
  isRooted: { type: Boolean, default: false },
  lastLatitude: { type: Number },
  lastLongitude: { type: Number },
  createdAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Device", deviceSchema);