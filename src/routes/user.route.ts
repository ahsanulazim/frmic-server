import { Router } from "express";
import { createUser, getMe } from "../controllers/user.controller.ts";
import { requireAuth } from "../middlewares/auth.middleware.ts";

const userRouter = Router();

userRouter.post("/create-user", requireAuth, createUser);
userRouter.get("/me", requireAuth, getMe);

export default userRouter;
