import { Router } from "express";
import {
  addMyAddress,
  createUser,
  deleteMyAddress,
  deleteUser,
  getAllUsers,
  getMe,
  getMyAddresses,
  updateMe,
  updateMyAddress,
} from "../controllers/user.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const userRouter = Router();

userRouter.post("/create-user", requireAuth, createUser);
userRouter.get("/me", requireAuth, getMe);
userRouter.patch("/me", requireAuth, updateMe);
userRouter.get("/me/addresses", requireAuth, getMyAddresses);
userRouter.post("/me/addresses", requireAuth, addMyAddress);
userRouter.patch("/me/addresses/:addressId", requireAuth, updateMyAddress);
userRouter.delete("/me/addresses/:addressId", requireAuth, deleteMyAddress);
userRouter.get("/all-users", requireAuth, requireRole("admin"), getAllUsers);
userRouter.delete("/delete-user/:id", requireAuth, requireRole("admin"), deleteUser);

export default userRouter;
