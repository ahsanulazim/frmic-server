import { Router, type NextFunction, type Response } from "express";
import {
  clarifyPrompt,
  generateBlogDraft,
  generateBlogSeo,
  improveBlogContent,
} from "../controllers/ai.controller.ts";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../middlewares/auth.middleware.ts";

const aiRouter = Router();

// Simple in-memory per-user rate limiter (25 requests / 10 minutes)
const rateBucket = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 25;

const aiRateLimit = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  const key = req.dbUser?._id || req.user?.uid || req.ip || "anonymous";
  const now = Date.now();
  const entry = rateBucket.get(key);

  if (!entry || entry.resetAt <= now) {
    rateBucket.set(key, { count: 1, resetAt: now + WINDOW_MS });
    next();
    return;
  }

  if (entry.count >= MAX_REQUESTS) {
    res.status(429).json({
      message: "AI rate limit reached. Please wait a few minutes and try again.",
    });
    return;
  }

  entry.count += 1;
  next();
};

aiRouter.use(requireAuth, requireRole("admin", "member"), aiRateLimit);

aiRouter.post("/clarify", clarifyPrompt);
aiRouter.post("/blog/generate", generateBlogDraft);
aiRouter.post("/blog/improve", improveBlogContent);
aiRouter.post("/blog/seo", generateBlogSeo);

export default aiRouter;
