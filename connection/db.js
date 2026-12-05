const { MongoClient } = require("mongodb");
require("dotenv").config();

// Prefer an env-configured URL; fall back to the existing hardcoded one so
// nothing breaks for setups that don't define DATABASE_URL.
const DATABASE_URL = process.env.DATABASE_URL || "mongodb+srv://raselsumon51:enPAmPa3oRxTsOCW@cluster0.nngte0p.mongodb.net/attendance?retryWrites=true&w=majority";
const DATABASE_NAME = "exam_system"; // Your database name
let dbInstance = null;
let client = null;

async function connectToDB() {
  if (dbInstance) {
    return dbInstance; // Return existing instance if already connected
  }

  try {
    client = new MongoClient(DATABASE_URL, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      serverSelectionTimeoutMS: 8000, // fail fast instead of hanging requests
    });

    await client.connect();
    console.log("MongoDB Connected");

    dbInstance = client.db(DATABASE_NAME); // Store the connected db instance
    return dbInstance;
  } catch (error) {
    console.error("MongoDB Connection Error:", error.message);
    throw new Error("Could not connect to the database. Please try again shortly.");
  }
}



// Export connectToDB and client
module.exports = { connectToDB };
