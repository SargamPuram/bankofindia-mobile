const express = require("express");
const router = express.Router();
const User = require("../models/User");
const UserSignature = require("../models/UserSignature");

/**
 * @route   POST /api/signatures/upload-signature
 * @desc    Uploads the user's first enrollment signature as a Base64 string.
 * @access  Public
 */
router.post("/upload-signature", async (req, res) => {
  const { email, signatureBase64 } = req.body;

  if (!email || !signatureBase64) {
    return res.status(400).json({ msg: "Email and signature are required." });
  }

  try {
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ msg: "User not found." });
    }

    // Check if a signature already exists to prevent overwrites
    const existingSignature = await UserSignature.findOne({ userId: user._id });
    if (existingSignature) {
      return res.status(400).json({ msg: "Signature for this user already exists." });
    }

    const newSignature = new UserSignature({
      userId: user._id,
      signatureBase64: signatureBase64,
    });

    await newSignature.save();
    res.status(201).json({ msg: "Signature uploaded successfully." });
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Server Error");
  }
});


/**
 * @route   POST /api/signatures/get-signature
 * @desc    Retrieves the stored Base64 enrollment signature for a user.
 * @access  Public (or Protected, depending on your auth flow)
 */
router.post("/get-signature", async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ msg: "Email is required." });
  }

  try {
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ msg: "User not found." });
    }

    const userSignature = await UserSignature.findOne({ userId: user._id });
    if (!userSignature) {
      return res.status(404).json({ msg: "Enrollment signature not found for this user." });
    }

    res.json({ signatureBase64: userSignature.signatureBase64 });

  } catch (err) {
    console.error(err.message);
    res.status(500).send("Server Error");
  }
});


module.exports = router;