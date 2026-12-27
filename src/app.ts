import express, {
  type NextFunction,
  type Express,
  type Request,
  type Response,
} from "express";
import { configDotenv } from "dotenv";
import cors from "cors";
import cookieParser from "cookie-parser";
import { connectToDB } from "./lib/db.ts";
import authRouter from "./routes/auth.route.ts";
import userRouter from "./routes/user.route.ts";
import productRouter from "./routes/product.route.ts";
import uploadRouter from "./routes/upload.route.ts";
import attributeRouter from "./routes/attribute.route.ts";
import categoryRouter from "./routes/category.route.ts";
import orderRouter from "./routes/order.route.ts";
import courierRouter from "./routes/courier.route.ts";
import shippingRouter from "./routes/shipping.route.ts";
import reviewRouter from "./routes/review.route.ts";
import blogCategoryRouter from "./routes/blogCategory.route.ts";
import blogRouter from "./routes/blog.route.ts";
import aiRouter from "./routes/ai.route.ts";
import contactRouter from "./routes/contact.route.ts";
import metaRouter from "./routes/meta.route.ts";
import { handleSteadfastWebhook } from "./controllers/courier.controller.ts";
configDotenv();

const app: Express = express();

// middleware
app.use(
  cors({
    origin: [
      "http://localhost:3000",
      "https://framic.studiojonaki.com",
      "https://www.framic.studiojonaki.com",
      "https://frmic-frontend.vercel.app",
      "https://www.frmic-frontend.vercel.app",
    ],
    credentials: true,
  }),
);

// Steadfast webhook requires raw body for HMAC-SHA256 X-Signature verification
app.post(
  "/api/webhooks/steadfast",
  express.raw({ type: "application/json" }),
  handleSteadfastWebhook,
);

app.use(express.json());
app.use(cookieParser());

// DB Connection
connectToDB();

app.get("/", (req: Request, res: Response) => {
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

//error handler

app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
  console.log(error.message);
  const status = error.statusCode || 500;
  const message = error.message || "Internal Server Error";
  res.status(status).json({ message });
});

if (!process.env.VERCEL) {
  const port: number = Number(process.env.PORT) || 5000;
  app.listen(port, () => {
    console.log(`Server is running at ${port}`);
  });
}

export default app;
