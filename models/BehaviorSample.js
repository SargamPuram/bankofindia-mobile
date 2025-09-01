const mongoose = require("mongoose");

const behaviorSampleSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  deviceId: { type: String },  // keep string unless you really have a Device model

  touchCoordinates: { type: [[Number]], default: [] },   // [[x,y,timestamp], ...]
  pressurePattern: { type: [Number], default: [] },      // [0.5, 0.7, ...]
  velocityPattern: { type: [Number], default: [] },      // [45, 52, ...]
  accelerometer: { type: [[Number]], default: [] },      // [[ax,ay,az], ...]
  gyroscope: { type: [[Number]], default: [] },          // [[gx,gy,gz], ...]

  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("BehaviorSample", behaviorSampleSchema);
