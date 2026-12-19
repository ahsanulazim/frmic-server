import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.ts";
import { User } from "../models/User.ts";

// Create a User

export const createUser = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const firebaseUid = req.user?.uid;
    const email = req.user?.email;
    const emailVerified = Boolean(req.user?.email_verified);

    if (!firebaseUid || !email) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    const { name, phone } = req.body as {
      name: string;
      phone?: string;
    };

    const trimmedName = (name ?? req.user?.name ?? "").trim();
    if (!trimmedName) {
      res.status(400).json({ message: "Name is required" });
      return;
    }

    const existingUser = await User.findOne({ firebaseUid });
    if (existingUser) {
      res.status(200).json({ user: existingUser });
      return;
    }

    const trimmedPhone = phone?.trim();
    const user = await User.create({
      name: trimmedName,
      email,
      emailVerified,
      firebaseUid,
      ...(trimmedPhone ? { phone: trimmedPhone } : {}),
    });

    res.status(201).json({ user });
  } catch (error: any) {
    if (error?.code === 11000) {
      res.status(409).json({ message: "User already exists" });
      return;
    }
    next(error);
  }
};

//Getting logged in user data

export const getMe = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const firebaseUid = req.user?.uid;

    if (!firebaseUid) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    const user = await User.findOne({ firebaseUid }).select("-firebaseUid");
    if (!user) {
      res.status(404).json({ message: "User not found" });
      return;
    }

    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
};

//All Users info for admin

export const getAllUsers = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  //all user info getting logic
};
