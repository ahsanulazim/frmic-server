import express, {} from "express";
import { configDotenv } from "dotenv";
import cors from "cors";
import cookieParser from "cookie-parser";
import { connectToDB } from "./lib/db.js";
import authRouter from "./routes/auth.route.js";
import userRouter from "./routes/user.route.js";
configDotenv();
const app = express();
// middleware
app.use(cors({
    origin: ["http://localhost:3000"],
    credentials: true,
}));
app.use(express.json());
app.use(cookieParser());
// DB Connection
connectToDB();
const port = Number(process.env.PORT) || 5000;
app.get("/", (req, res) => {
    res.send("Hello World!");
});
// routes
app.use("/api/auth", authRouter);
app.use("/api/users", userRouter);
//error handler
app.use((error, _req, res, _next) => {
    console.log(error.message);
    const status = error.statusCode || 500;
    const message = error.message || "Internal Server Error";
    res.status(status).json({ message });
});
app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
});
