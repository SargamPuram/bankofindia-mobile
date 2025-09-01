// backend/models/User.js
const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  name: String,
  email: String,
  phoneHash: String,   // store hash of phone number (not raw PII)
  deviceId: String,
  behavioralProfile: {
    averageVector: [Number], // The consolidated "average" signature
    threshold: Number,       // The personal deviation threshold
},
lastKnownIpAddress: String,
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("User", userSchema);
