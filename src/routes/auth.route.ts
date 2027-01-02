import { Router } from "express";
import {
  clearSession,
  createSession,
  getSessionUser,
  sendVerificationOtp,
  verifyEmailOtp,
} from "../controllers/auth.controller.ts";
import { requireAuth } from "../middlewares/auth.middleware.ts";

const authRouter = Router();

authRouter.post("/session", createSession);
authRouter.delete("/session", clearSession);
authRouter.get("/me", getSessionUser);
authRouter.post("/send-verification-otp", requireAuth, sendVerificationOtp);
authRouter.post("/verify-email-otp", requireAuth, verifyEmailOtp);

export default authRouter;
