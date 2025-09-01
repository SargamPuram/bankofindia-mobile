const mongoose = require("mongoose");
const Schema = mongoose.Schema;

/**
 * @description Mongoose schema for storing a user's primary enrollment signature.
 * This signature is captured once during the enrollment process and is used as the
 * baseline for future verification attempts.
 */
const userSignatureSchema = new mongoose.Schema({
  /**
   * A reference to the main User document. This creates a link between
   * a user and their stored signature, ensuring data integrity.
   */
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User", // This should match the model name you used for the User schema
    required: true,
    index: true, // Indexing for faster lookups based on userId
  },
  /**
   * The signature image, encoded as a Base64 string. Base64 is used for
   * efficiently storing binary image data as a string in the database.
   */
  signatureBase64: {
    type: String,
    required: true,
  },
  /**
   * The timestamp for when the signature was created. Defaults to the
   * current time upon document creation.
   */
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model("UserSignature", userSignatureSchema);