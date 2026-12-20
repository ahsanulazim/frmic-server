import { Router } from "express";
import {
  createUser,
  deleteUser,
  getAllUsers,
  getMe,
} from "../controllers/user.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const userRouter = Router();

userRouter.post("/create-user", requireAuth, createUser);
userRouter.get("/me", requireAuth, getMe);
userRouter.get("/all-users", requireAuth, requireRole("admin"), getAllUsers);
userRouter.delete("/delete-user/:id", requireAuth, requireRole("admin"), deleteUser);

export default userRouter;
