import express, {
  type NextFunction,
  type Express,
  type Request,
  type Response,
} from "express";
import { configDotenv } from "dotenv";
import cors from "cors";
import { connectToDB } from "./lib/db.ts";
configDotenv();

const app: Express = express();

// middleware
app.use(
  cors({
    origin: ["http://localhost:3000"],
    credentials: true,
  }),
);

app.use(express.json());

// DB Connection
connectToDB();

const port: number = Number(process.env.PORT) || 5000;

app.get("/", (req: Request, res: Response) => {
  res.send("Hello World!");
});

//error handler

app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
  console.log(error.message);
  const status = error.statusCode || 500;
  const message = error.message || "Internal Server Error";
  res.status(status).json({ message });
});

app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});
