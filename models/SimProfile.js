// backend/models/SimProfile.js
const mongoose = require("mongoose");

const simProfileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  deviceId: { type: mongoose.Schema.Types.ObjectId, ref: "Device" },
  simCount: Number,
  carriers: [String],        // e.g. ["Jio", "Airtel"]
  mccMncs: [String],         // e.g. ["404-45", "404-10"]
  isRoaming: Boolean,
  capturedAt: { type: Date, default: Date.now },
  sims: [{
    slotIndex: Number,
    subscriptionId: Number,
    carrier: String,
    mccMnc: String
  }],

  isRoaming: Boolean,
});

module.exports = mongoose.model("SimProfile", simProfileSchema);
