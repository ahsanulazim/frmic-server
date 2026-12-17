import { Router } from "express";
import {
  clearSession,
  createSession,
  getSessionUser,
} from "../controllers/auth.controller.ts";

const authRouter = Router();

authRouter.post("/session", createSession);
authRouter.delete("/session", clearSession);
authRouter.get("/me", getSessionUser);

export default authRouter;
