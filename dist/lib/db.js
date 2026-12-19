import mongoose from "mongoose";
import dns from "dns";
dns.setServers(["8.8.8.8", "0.0.0.0"]);
export const connectToDB = async () => {
    try {
        mongoose.connection.on("connected", () => console.log("Database Connected"));
        await mongoose.connect(process.env.MONGODB_URI);
    }
    catch (error) {
        console.log(error.message);
        process.exit(1);
    }
};
