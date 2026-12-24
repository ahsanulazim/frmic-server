import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();
const mongodb_user = process.env.MONGODB_USER;
const mongodb_key = process.env.MONGODB_KEY;
const MONGODB_URI = `mongodb+srv://${mongodb_user}:${mongodb_key}@frmic.nxn7sk5.mongodb.net/frmic`;
export const connectToDB = async () => {
    try {
        mongoose.connection.on("connected", () => console.log("Database Connected"));
        await mongoose.connect(MONGODB_URI, { family: 4 });
    }
    catch (error) {
        console.log(error.message);
        //process.exit(1);
    }
};
