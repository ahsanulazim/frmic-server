import mongoose from "mongoose";
import { getAdminAuth } from "../lib/firebaseAdmin.js";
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
    try {
        const rawPage = Number(req.query.page);
        const rawLimit = Number(req.query.limit);
        const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
        const limit = Number.isInteger(rawLimit) && rawLimit > 0 && rawLimit <= 100
            ? rawLimit
            : 10;
        const skip = (page - 1) * limit;
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const filter = {};
        if (search) {
            const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const searchRegex = new RegExp(escapedSearch, "i");
            filter.$or = [
                { name: searchRegex },
                { email: searchRegex },
                { phone: searchRegex },
            ];
        }
        const [rawUsers, totalUsers] = await Promise.all([
            User.find(filter)
                .select("-firebaseUid")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            User.countDocuments(filter),
        ]);
        const users = rawUsers.map((user) => ({
            ...user,
            orders: user.orders ?? 0,
            totalSpend: user.totalSpend ?? 0,
        }));
        const totalPages = Math.ceil(totalUsers / limit);
        const from = users.length > 0 ? skip + 1 : 0;
        const to = users.length > 0 ? skip + users.length : 0;
        res.status(200).json({
            users,
            pagination: {
                page,
                limit,
                totalUsers,
                totalPages,
                from,
                to,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1,
            },
        });
    }
    catch (error) {
        next(error);
    }
};
// delete an user
export const deleteUser = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid user ID" });
            return;
        }
        if (req.dbUser?._id === id) {
            res.status(400).json({ message: "You cannot delete your own account" });
            return;
        }
        const user = await User.findById(id);
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        if (user.firebaseUid) {
            try {
                await getAdminAuth().deleteUser(user.firebaseUid);
            }
            catch (error) {
                if (error?.code !== "auth/user-not-found") {
                    throw error;
                }
            }
        }
        await user.deleteOne();
        res.status(200).json({ message: "User deleted successfully" });
    }
    catch (error) {
        next(error);
    }
};
