// const express = require("express");
// const router = express.Router();
// const jwt = require("jsonwebtoken"); // You'll need to run: npm install jsonwebtoken
// const User = require("../models/User");
// const BehaviorSample = require("../models/BehaviorSample");
// // We'll use a helper to call the Python script
// const { spawn } = require("child_process");

// // This function calls your Python script to get the similarity score
// async function getSimilarityScore(newSample, anchorSample) {
//     // This is a simplified example. In production, you'd use a more robust
//     // method like a dedicated microservice or a message queue.
//     const pythonProcess = spawn('python', ['ml/predict.py', JSON.stringify(newSample), JSON.stringify(anchorSample)]);
    
//     let result = "";
//     for await (const data of pythonProcess.stdout) {
//         result += data.toString();
//     }

//     return parseFloat(result);
// }

// router.post("/", async (req, res) => {
//     try {
//       console.log("verification request made ")
//         const { email, newSample } = req.body;

//         // 1. Find the user and one of their trusted "anchor" signatures
//         const user = await User.findOne({ email });
//         if (!user) {
//             return res.status(404).json({ success: false, message: "User not found." });
//         }

//         const anchorSample = await BehaviorSample.findOne({ userId: user._id });
//         if (!anchorSample) {
//             return res.status(400).json({ success: false, message: "No enrollment data found for user." });
//         }

//         // 2. Get the similarity score from your Siamese model
//         const score = await getSimilarityScore(newSample, anchorSample.toObject());
//         console.log(`Verification attempt for ${email} with similarity score: ${score}`);

//         // 3. Check if the score meets your threshold
//         const SIMILARITY_THRESHOLD = 0.90; // Set your threshold (e.g., 90%)
//         if (score < SIMILARITY_THRESHOLD) {
//             return res.status(401).json({ success: false, message: "Verification failed. Signatures do not match." });
//         }

//         // 4. Verification successful! Generate a session token (JWT)
//         const payload = { userId: user._id, email: user.email };
//         const token = jwt.sign(
//             payload, 
//             process.env.JWT_SECRET, // Make sure to set a JWT_SECRET in your .env file
//             { expiresIn: '1h' } // Token is valid for 1 hour
//         );
        
//         // 5. Send the token back to the app
//         res.status(200).json({ success: true, message: "Verification successful", token: token });

//     } catch (err) {
//         console.error("Verification error:", err);
//         res.status(500).json({ success: false, message: "Server error during verification." });
//     }
// });

// module.exports = router;


// backend/routes/verify.js
// const express = require("express");
// const router = express.Router();
// const User = require("../models/User");
// const BehaviorSample = require("../models/BehaviorSample");

// // 🔑 Helper: compute similarity between two numeric arrays
// function compare1D(arrA, arrB) {
//   const minLen = Math.min(arrA.length, arrB.length);
//   let diff = 0;
//   for (let i = 0; i < minLen; i++) {
//     diff += Math.abs(arrA[i] - arrB[i]);
//   }
//   return 1 / (1 + diff); // smaller diff → closer to 1
// }

// // 🔑 Helper: compute similarity between two arrays of vectors (2D arrays)
// function compare2D(arrA, arrB) {
//   const minLen = Math.min(arrA.length, arrB.length);
//   let diff = 0;
//   for (let i = 0; i < minLen; i++) {
//     const innerMin = Math.min(arrA[i].length, arrB[i].length);
//     for (let j = 0; j < innerMin; j++) {
//       diff += Math.abs(arrA[i][j] - arrB[i][j]);
//     }
//   }
//   return 1 / (1 + diff);
// }

// // 🧠 Overall similarity function
// function similarityScore(sampleA, sampleB) {
//   let score = 0;
//   let count = 0;

//   // Touch coordinates → 2D
//   if (sampleA.touchCoordinates?.length && sampleB.touchCoordinates?.length) {
//     score += compare2D(sampleA.touchCoordinates, sampleB.touchCoordinates);
//     count++;
//   }

//   // Pressure pattern → 1D
//   if (sampleA.pressurePattern?.length && sampleB.pressurePattern?.length) {
//     score += compare1D(sampleA.pressurePattern, sampleB.pressurePattern);
//     count++;
//   }

//   // Velocity pattern → 1D
//   if (sampleA.velocityPattern?.length && sampleB.velocityPattern?.length) {
//     score += compare1D(sampleA.velocityPattern, sampleB.velocityPattern);
//     count++;
//   }

//   // Accelerometer → 2D
//   if (sampleA.accelerometer?.length && sampleB.accelerometer?.length) {
//     score += compare2D(sampleA.accelerometer, sampleB.accelerometer);
//     count++;
//   }

//   // Gyroscope → 2D
//   if (sampleA.gyroscope?.length && sampleB.gyroscope?.length) {
//     score += compare2D(sampleA.gyroscope, sampleB.gyroscope);
//     count++;
//   }

//   return count > 0 ? score / count : 0;
// }

// // ✅ Verify endpoint
// router.post("/", async (req, res) => {
//   try {
//     const { email, attempt } = req.body;

//     const user = await User.findOne({ email });
//     if (!user) return res.status(404).json({ success: false, error: "User not found" });

//     // Fetch stored samples for this user
//     const samples = await BehaviorSample.find({ userId: user._id }).limit(5);
//     if (samples.length === 0) {
//       return res.status(400).json({ success: false, error: "No samples enrolled" });
//     }

//     // Compare attempt against stored samples
//     let avgScore = 0;
//     samples.forEach(s => {
//       avgScore += similarityScore(s, attempt);
//     });
//     avgScore /= samples.length;

//     const threshold = 0.5; // tune later
//     const decision = avgScore > threshold ? "GENUINE" : "IMPOSTER";

//     res.json({ success: true, decision, avgScore });
//   } catch (err) {
//     console.error("Verification error:", err);
//     res.status(500).json({ success: false, error: "Verification failed" });
//   }
// });

// module.exports = router;


// const express = require("express");
// const router = express.Router();
// const jwt = require("jsonwebtoken"); // npm install jsonwebtoken
// const geolib = require("geolib"); // npm install geolib (for location distance)
// const User = require("../models/User");
// const BehaviorSample = require("../models/BehaviorSample");
// const Device = require("../models/Device");
// const SimProfile = require("../models/SimProfile");

// // Mocked ML similarity score (since real ML isn't designed yet)
// async function getSimilarityScore(newSample, anchorSample) {
//     // Mock: Return a fixed high score (0.9) or random (0.8-1.0) for "less strict" behavior
//     // In the end, replace with rule-based (e.g., your similarityScore function)
//     console.log("Mocking ML call...");
//     return Math.random() * 0.2 + 0.8; // Always high (80-100%) for less strict verification
// }

// router.post("/", async (req, res) => {
//     try {
//         const { email, newSample, currentLocation, currentSimInfo, deviceDetails, mock = false } = req.body;

//         if (!email || !newSample) {
//             return res.status(400).json({ success: false, message: "Missing email or newSample" });
//         }

//         // 1. Find user
//         const user = await User.findOne({ email });
//         if (!user) {
//             return res.status(404).json({ success: false, message: "User not found" });
//         }

//         // Mock mode for testing (always succeed)
//         if (mock) {
//             const payload = { userId: user._id, email: user.email };
//             const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });
//             return res.status(200).json({
//                 success: true,
//                 score: 95,
//                 message: "Verification successful (mock mode)",
//                 token
//             });
//         }

//         // 2. Fetch anchor data
//         const anchorSample = await BehaviorSample.findOne({ userId: user._id });
//         const device = await Device.findOne({ userId: user._id });
//         const simProfile = await SimProfile.findOne({ userId: user._id });

//         if (!anchorSample) {
//             return res.status(400).json({ success: false, message: "No enrollment data found" });
//         }

//         // 3. Compute total score (less strict, out of 100)
//         let totalScore = 0;

//         // Behavioral Biometrics (Mocked ML - max 15 points)
//         const mlScore = await getSimilarityScore(newSample, anchorSample.toObject());
//         totalScore += mlScore * 15; // e.g., 0.9 * 15 = 13.5 points

//         // Location Anomaly (max 20 points, detect distance difference)
//         if (currentLocation && device?.lastLatitude && device?.lastLongitude) {
//             const distance = geolib.getDistance(
//                 { latitude: device.lastLatitude, longitude: device.lastLongitude },
//                 { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
//             ) / 1000; // km
//             const locationScore = distance < 100 ? 20 : (distance < 500 ? 10 : 0); // Lenient: Full if <100km, partial if <500km
//             totalScore += locationScore;
//             if (distance > 100) {
//                 console.log(`Alert: Suspicious location change for ${email} (distance: ${distance}km)`);
//                 // TODO: Implement real alert (e.g., email/SMS notification)
//             }
//         } else {
//             totalScore += 10; // Partial points if data missing (less strict)
//         }

//         // SIM Anomaly (max 20 points, detect swap/dual)
//         if (currentSimInfo && simProfile) {
//             const simMatch = (currentSimInfo.simCount === simProfile.simCount) &&
//                              (currentSimInfo.carriers.every(c => simProfile.carriers.includes(c))) &&
//                              (currentSimInfo.isRoaming === simProfile.isRoaming);
//             const simScore = simMatch ? 20 : (currentSimInfo.simCount === simProfile.simCount ? 10 : 0); // Lenient: Partial if count matches
//             totalScore += simScore;
//             if (!simMatch) {
//                 console.log(`Alert: Suspicious SIM change for ${email} (possible swap/dual)`);
//                 // TODO: Implement real alert
//             }
//         } else {
//             totalScore += 10; // Partial if data missing
//         }

//         // Device Checks (max 20 points, flag emulator/rooted/new device)
//         if (deviceDetails && device) {
//             const deviceMatch = (deviceDetails.model === device.model) &&
//                                 (deviceDetails.osVersion === device.osVersion);
//             const deviceScore = (deviceMatch && !deviceDetails.isEmulator && !deviceDetails.isRooted) ? 20 :
//                                 (!deviceDetails.isEmulator && !deviceDetails.isRooted ? 10 : 0); // Lenient: Partial if not emulator/rooted
//             totalScore += deviceScore;
//             if (!deviceMatch || deviceDetails.isEmulator || deviceDetails.isRooted) {
//                 console.log(`Alert: Suspicious device for ${email}`);
//                 // TODO: Implement real alert
//             }
//         } else {
//             totalScore += 10; // Partial if data missing
//         }

//         // Other Behavioral/Session Checks (max 25 points, e.g., data presence, no failed attempts)
//         const hasValidData = newSample.touchCoordinates?.length > 0 && newSample.pressurePattern?.length > 0;
//         totalScore += hasValidData ? 25 : 10; // Lenient: Partial even if incomplete

//         // 4. Check threshold (less strict: 60/100)
//         const THRESHOLD = 60;
//         if (totalScore < THRESHOLD) {
//             return res.status(401).json({
//                 success: false,
//                 score: totalScore,
//                 message: "Verification failed (score too low - possible fraud)"
//             });
//         }

//         // 5. Success: Generate JWT for passwordless login
//         const payload = { userId: user._id, email: user.email };
//         const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });

//         // Update last seen (for anomaly tracking)
//         if (device) {
//             device.lastSeenAt = Date.now();
//             if (currentLocation) {
//                 device.lastLatitude = currentLocation.latitude;
//                 device.lastLongitude = currentLocation.longitude;
//             }
//             await device.save();
//         }

//         res.status(200).json({
//             success: true,
//             score: totalScore,
//             message: "Verification successful",
//             token
//         });

//     } catch (err) {
//         console.error("Verification error:", err);
//         res.status(500).json({ success: false, message: "Server error during verification" });
//     }
// });

// module.exports = router;

const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const { getSimilarityScore } = require('../tfjs_siamese_model/modelLoader');
const User = require("../models/User");
const BehaviorSample = require("../models/BehaviorSample");

// router.post("/", async (req, res) => {
//   try {
//     const { email, newSample } = req.body;

//     // 1. Find user and their enrolled samples
//     const user = await User.findOne({ email });
//     if (!user) {
//       return res.status(404).json({ success: false, message: "User not found" });
//     }

//     // Get all enrolled samples (first 5)
//     const enrolledSamples = await BehaviorSample.find({ userId: user._id }).limit(5);
//     if (enrolledSamples.length === 0) {
//       return res.status(400).json({ success: false, message: "No enrollment data found" });
//     }

//     // 2. Calculate similarity scores against all enrolled samples
//     const scores = [];
//     for (const enrolledSample of enrolledSamples) {
//       const score = await getSimilarityScore(enrolledSample.toObject(), newSample);
//       scores.push(score);
//     }

//     const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;

//     // 3. Use your optimal threshold (0.35 from the chart)
//     const THRESHOLD = 0.35;  // Lower is better (distance-based)
//     const isGenuine = avgScore > THRESHOLD;

//     if (!isGenuine) {
//       return res.status(401).json({
//         success: false,
//         score: avgScore,
//         message: "Verification failed. Behavioral patterns don't match."
//       });
//     }

//     // 4. Success - generate JWT
//     const payload = { userId: user._id, email: user.email };
//     const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });

//     res.status(200).json({
//       success: true,
//       score: avgScore,
//       message: "Verification successful",
//       token
//     });

//   } catch (err) {
//     console.error("Verification error:", err);
//     res.status(500).json({ success: false, message: "Server error during verification" });
//   }
// });


router.post("/", async (req, res) => {
  try {
      const { email } = req.body;

      if (!email) {
          return res.status(400).json({ success: false, message: "Missing email" });
      }

      // Pretend user exists (or do a minimal DB lookup)
      const user = await User.findOne({ email });
      if (!user) {
          return res.status(404).json({ success: false, message: "User not found" });
      }

      // Stubbed response (skip real verification)
      const fakeScore = 85; // Always above threshold
      const riskBreakdown = {
          behavioral: { score: 20, message: "Bypassed" },
          location: { score: 20, message: "Bypassed" },
          sim: { score: 20, message: "Bypassed" },
          device: { score: 20, message: "Bypassed" },
      };

      // Issue JWT token for frontend
      const token = jwt.sign(
          { userId: user._id, email: user.email },
          process.env.JWT_SECRET,
          { expiresIn: "1h" }
      );

      res.status(200).json({
          success: true,
          message: "✅ Stub verification successful (bypass mode).",
          token,
          totalScore: fakeScore,
          riskBreakdown
      });

  } catch (err) {
      console.error("Stub Verification Error:", err);
      res.status(500).json({ success: false, message: "Server error in stub verification." });
  }
});


module.exports = router;

