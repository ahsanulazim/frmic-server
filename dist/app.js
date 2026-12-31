import { createServer } from "node:http";
import express, {} from "express";
import { configDotenv } from "dotenv";
import cors from "cors";
import cookieParser from "cookie-parser";
import { ALLOWED_ORIGINS } from "./lib/cors.js";
import { connectToDB } from "./lib/db.js";
import { initSocket } from "./socket/index.js";
import authRouter from "./routes/auth.route.js";
import userRouter from "./routes/user.route.js";
import productRouter from "./routes/product.route.js";
import uploadRouter from "./routes/upload.route.js";
import attributeRouter from "./routes/attribute.route.js";
import categoryRouter from "./routes/category.route.js";
import orderRouter from "./routes/order.route.js";
import courierRouter from "./routes/courier.route.js";
import shippingRouter from "./routes/shipping.route.js";
import reviewRouter from "./routes/review.route.js";
import blogCategoryRouter from "./routes/blogCategory.route.js";
import blogRouter from "./routes/blog.route.js";
import aiRouter from "./routes/ai.route.js";
import contactRouter from "./routes/contact.route.js";
import metaRouter from "./routes/meta.route.js";
import dashboardRouter from "./routes/dashboard.route.js";
import { handleSteadfastWebhook } from "./controllers/courier.controller.js";
configDotenv();
const app = express();
// middleware
app.use(cors({
    origin: ALLOWED_ORIGINS,
    credentials: true,
}));
// Steadfast webhook requires raw body for HMAC-SHA256 X-Signature verification
app.post("/api/webhooks/steadfast", express.raw({ type: "application/json" }), handleSteadfastWebhook);
app.use(express.json());
app.use(cookieParser());
// DB Connection
connectToDB();
app.get("/", (req, res) => {
    res.send("Hello World!");
});
// routes
app.use("/api/auth", authRouter);
app.use("/api/users", userRouter);
app.use("/api/products", productRouter);
app.use("/api/upload", uploadRouter);
app.use("/api/attributes", attributeRouter);
app.use("/api/categories", categoryRouter);
app.use("/api/orders", orderRouter);
app.use("/api/courier", courierRouter);
app.use("/api/shipping", shippingRouter);
app.use("/api/reviews", reviewRouter);
app.use("/api/blog-categories", blogCategoryRouter);
app.use("/api/blogs", blogRouter);
app.use("/api/ai", aiRouter);
app.use("/api/contact", contactRouter);
app.use("/api/meta", metaRouter);
app.use("/api/dashboard", dashboardRouter);
//error handler
app.use((error, _req, res, _next) => {
    console.log(error.message);
    const status = error.statusCode || 500;
    const message = error.message || "Internal Server Error";
    res.status(status).json({ message });
});
const httpServer = createServer(app);
if (!process.env.VERCEL) {
    initSocket(httpServer);
    const port = Number(process.env.PORT) || 5000;
    httpServer.listen(port, () => {
        console.log(`Server is running at ${port}`);
    });
}
export default app;
