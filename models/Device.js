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
  lastIpAddress: { type: String },
  lastIpAsn: { type: String }, // e.g., "AS15169 Google LLC"
  lastIpType: { type: String, enum: ['Cellular', 'Residential', 'VPN', 'DataCenter'] },
  lastWifiBssid: { type: String }, // MAC Address of the WiFi router
  playIntegrityVerdict: { type: String, enum: ['MEETS_DEVICE_INTEGRITY', 'MEETS_BASIC_INTEGRITY', 'FAILED'] },
  createdAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Device", deviceSchema);