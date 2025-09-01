const tf = require('@tensorflow/tfjs-node');
let model;

async function loadModel() {
  if (!model) {
    console.log('Loading behavioral authentication model...');
    try {
      model = await tf.loadLayersModel('file:///home/sargam/things/hackathons/bankofindia-mobile/tfjs_model/model.json');

      // Verify model architecture
      console.log('Model input shape:', model.inputs[0].shape);
      console.log('Model output shape:', model.outputs[0].shape);

      return model;
    } catch (err) {
      console.error('❌ Failed to load model:', err);
      throw err;
    }
  }
  return model;
}

async function getSimilarityScore(sample1, sample2) {
  const model = await loadModel();

  const preprocess = (sample) => {
    // Extract all features in the same order as Python
    const touchX = sample.touchCoordinates.map(p => p[0]);
    const touchY = sample.touchCoordinates.map(p => p[1]);
    const touchT = sample.touchCoordinates.map(p => p[2]);

    const features = [
      ...touchX, ...touchY, ...touchT,
      ...sample.pressurePattern,
      ...sample.velocityPattern,
      ...sample.accelerometer.flat(),
      ...sample.gyroscope.flat()
    ];

    // Create tensor with shape [1, 1, 1102] to match your model's input
    return tf.tensor(features).reshape([1, 1, 1102]);
  };

  const tensor1 = preprocess(sample1);
  const tensor2 = preprocess(sample2);

  // Get prediction
  const distance = model.predict([tensor1, tensor2]).dataSync()[0];
  return 1 - Math.min(distance / 2, 1);  // Convert to similarity (0-1)
}

module.exports = { getSimilarityScore };