// scripts/seedDatabase.js
const mongoose = require('mongoose');
const { faker } = require('@faker-js/faker');
const User = require('../models/User');
const Device = require('../models/Device');
const SimProfile = require('../models/SimProfile');
const BehaviorSample = require('../models/BehaviorSample');
const UserSignature = require('../models/UserSignature');

// --- Your MongoDB Connection String ---
const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://sargampuram3:CKk8etX6deBFpnLb@cluster0.yb7y1yq.mongodb.net/demo-vigilantflow';

// --- Helper Functions from Enroll Route (copied for standalone use) ---
function preprocessData(behavioralData) {
    return [...(behavioralData.touchCoordinates || []).flat(), ...(behavioralData.pressurePattern || []), ...(behavioralData.velocityPattern || []), ...(behavioralData.accelerometer || []).flat(), ...(behavioralData.gyroscope || []).flat()];
}
function calculateAverageVector(vectors) { if (vectors.length === 0) return []; const sum = vectors.reduce((acc, vector) => { vector.forEach((val, i) => { acc[i] = (acc[i] || 0) + val; }); return acc; }, []); return sum.map(val => val / vectors.length); }
function euclideanDistance(vec1, vec2) { let sum = 0; const maxLength = Math.max(vec1.length, vec2.length); for (let i = 0; i < maxLength; i++) { const val1 = vec1[i] || 0; const val2 = vec2[i] || 0; sum += Math.pow(val1 - val2, 2); } return Math.sqrt(sum); }
// --- End Helper Functions ---

// Helper to generate plausible behavioral data
const generateBehavioralSample = () => ({
    touchCoordinates: Array.from({ length: 10 }, () => [faker.number.int({ min: 50, max: 400 }), faker.number.int({ min: 100, max: 800 }), Date.now() + faker.number.int(100)]),
    pressurePattern: Array.from({ length: 10 }, () => faker.number.float({ min: 0.4, max: 0.9 })),
    velocityPattern: [],
    accelerometer: Array.from({ length: 5 }, () => [faker.number.float({ min: -1, max: 1 }), faker.number.float({ min: 8, max: 10 }), faker.number.float({ min: -1, max: 1 })]),
    gyroscope: Array.from({ length: 5 }, () => [faker.number.float({ min: -0.5, max: 0.5 }), faker.number.float({ min: -0.5, max: 0.5 }), faker.number.float({ min: -0.5, max: 0.5 })]),
});

const seedDatabase = async () => {
    try {
        await mongoose.connect(MONGO_URI);
        console.log("🚀 Connected to MongoDB for seeding...");

        // Clear existing data
        console.log("🧹 Clearing old data...");
        await Promise.all([
            User.deleteMany({}), Device.deleteMany({}), SimProfile.deleteMany({}),
            BehaviorSample.deleteMany({}), UserSignature.deleteMany({})
        ]);

        const usersToCreate = 5;
        console.log(`🌱 Starting to seed ${usersToCreate} users...`);

        for (let i = 0; i < usersToCreate; i++) {
            const name = faker.person.fullName();
            const email = faker.internet.email({ firstName: name.split(' ')[0] });
            const ip = faker.internet.ip();

            // 1. Create User
            const user = new User({ name, email, lastKnownIpAddress: ip });

            // 2. Create Device
            const device = new Device({
                userId: user._id,
                platform: "Android",
                model: faker.helpers.arrayElement(["Pixel 8 Pro", "Samsung Galaxy S25", "OnePlus 13"]),
                osVersion: "15",
                androidIdHash: faker.string.uuid(),
                isEmulator: false,
                isRooted: false,
                lastLatitude: 12.9716 + (Math.random() - 0.5) * 0.1, // Centered around Bengaluru
                lastLongitude: 77.5946 + (Math.random() - 0.5) * 0.1,
                lastIpAddress: ip
            });

            // 3. Create SIM Profile
            const simProfile = new SimProfile({
                userId: user._id,
                deviceId: device._id,
                simCount: 1,
                sims: [{
                    slotIndex: 0,
                    subscriptionId: faker.number.int({ min: 10000, max: 99999 }),
                    carrier: faker.helpers.arrayElement(["Jio", "Airtel"]),
                    mccMnc: "404-45"
                }],
                isRoaming: false
            });

            // 4. Create Signature
            const userSignature = new UserSignature({
                userId: user._id,
                signatureBase64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=" // Placeholder 1x1 pixel image
            });

            // 5. Create Behavioral Samples & Profile
            const samples = Array.from({ length: 10 }, generateBehavioralSample);
            const behaviorSamples = samples.map(s => new BehaviorSample({ userId: user._id, deviceId: device._id, ...s }));
            
            const enrolledVectors = samples.map(s => preprocessData(s));
            const averageVector = calculateAverageVector(enrolledVectors);
            const distances = enrolledVectors.map(v => euclideanDistance(v, averageVector));
            const avgDistance = distances.reduce((sum, d) => sum + d, 0) / distances.length;
            const threshold = avgDistance * 2.0;
            user.behavioralProfile = { averageVector, threshold };
            
            // Save everything
            await Promise.all([
                user.save(),
                device.save(),
                simProfile.save(),
                userSignature.save(),
                BehaviorSample.insertMany(behaviorSamples)
            ]);
            console.log(`👨‍💻 Seeded user ${i+1}/${usersToCreate}: ${name} (${email})`);
        }
        
        console.log("\n✅ Seeding complete! Your database is ready for testing.");

    } catch (error) {
        console.error("❌ Error during seeding:", error);
    } finally {
        await mongoose.disconnect();
        console.log("🔌 Disconnected from MongoDB.");
    }
};

seedDatabase();