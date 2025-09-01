const mongoose = require("mongoose");

// models/SessionEvent.js
const sessionEventSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    deviceId: { type: String, required: true },
    eventType: {
      type: String,
      enum: ["KEYSTROKE_DYNAMICS", "SWIPE_DYNAMICS", "DEVICE_ORIENTATION"],
      required: true
    },
    eventData: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    },
    timestamp: {
      type: Date,
      default: Date.now
    }
  });

module.exports = mongoose.model("SessionEvent", sessionEventSchema);