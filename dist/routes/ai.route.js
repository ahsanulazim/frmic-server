import { Router } from "express";
import { clarifyPrompt, generateBlogDraft, generateBlogSeo, improveBlogContent, } from "../controllers/ai.controller.js";
import { requireAuth, requireRole, } from "../middlewares/auth.middleware.js";
const aiRouter = Router();
// Simple in-memory per-user rate limiter (25 requests / 10 minutes)
const rateBucket = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 25;
const aiRateLimit = (req, res, next) => {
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
