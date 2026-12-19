import { User } from "../models/User.js";
// Create a User
export const createUser = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        const email = req.user?.email;
        const emailVerified = Boolean(req.user?.email_verified);
        if (!firebaseUid || !email) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const { name, phone } = req.body;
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
    }
    catch (error) {
        if (error?.code === 11000) {
            res.status(409).json({ message: "User already exists" });
            return;
        }
        next(error);
    }
};
//Getting logged in user data
export const getMe = async (req, res, next) => {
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
    }
    catch (error) {
        next(error);
    }
};
//All Users info for admin
export const getAllUsers = async (req, res, next) => {
    //all user info getting logic
};
