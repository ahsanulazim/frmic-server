import mongoose from "mongoose";
import { getAdminAuth } from "../lib/firebaseAdmin.js";
import { Order } from "../models/Order.js";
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
        const tokenEmail = req.user?.email?.toLowerCase().trim();
        const tokenVerified = Boolean(req.user?.email_verified);
        let dirty = false;
        if (tokenEmail && tokenEmail !== user.email) {
            user.email = tokenEmail;
            dirty = true;
        }
        if (tokenVerified !== user.emailVerified) {
            user.emailVerified = tokenVerified;
            dirty = true;
        }
        if (dirty) {
            try {
                await user.save();
            }
            catch {
                // Ignore sync errors on read (e.g. transient duplicate email)
            }
        }
        res.status(200).json({ user });
    }
    catch (error) {
        next(error);
    }
};
const expandPhoneVariants = (phone) => {
    const trimmed = phone.trim();
    if (!trimmed)
        return [];
    const variants = new Set([trimmed]);
    const compact = trimmed.replace(/[\s\-()]/g, "");
    if (compact) {
        variants.add(compact);
        if (compact.startsWith("+880")) {
            variants.add(compact.slice(1));
            variants.add(`0${compact.slice(4)}`);
        }
        else if (compact.startsWith("880")) {
            variants.add(`+${compact}`);
            variants.add(`0${compact.slice(3)}`);
        }
        else if (compact.startsWith("01") && compact.length === 11) {
            variants.add(`+88${compact}`);
            variants.add(`88${compact}`);
        }
    }
    return Array.from(variants);
};
const getGuestCustomersList = async ({ page, limit, skip, search, }) => {
    const registeredPhones = await User.distinct("phone", {
        phone: { $exists: true, $nin: [null, ""] },
    });
    const excludedPhones = registeredPhones.flatMap((phone) => typeof phone === "string" ? expandPhoneVariants(phone) : []);
    const pipeline = [
        {
            $match: {
                $or: [{ userId: { $exists: false } }, { userId: null }],
                orderStatus: { $ne: "cancelled" },
                "customer.phone": {
                    $exists: true,
                    $nin: ["", ...excludedPhones],
                },
            },
        },
        { $sort: { createdAt: -1 } },
        {
            $group: {
                _id: "$customer.phone",
                name: { $first: "$customer.fullName" },
                email: { $first: "$customer.email" },
                companyName: { $first: "$customer.companyName" },
                phone: { $first: "$customer.phone" },
                district: { $first: "$shippingAddress.district" },
                thana: { $first: "$shippingAddress.thana" },
                orders: { $sum: 1 },
                totalSpend: { $sum: "$total" },
                createdAt: { $first: "$createdAt" },
            },
        },
    ];
    if (search) {
        const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const searchRegex = new RegExp(escapedSearch, "i");
        pipeline.push({
            $match: {
                $or: [
                    { name: searchRegex },
                    { email: searchRegex },
                    { phone: searchRegex },
                    { companyName: searchRegex },
                ],
            },
        });
    }
    pipeline.push({ $sort: { createdAt: -1 } }, {
        $facet: {
            metadata: [{ $count: "total" }],
            data: [{ $skip: skip }, { $limit: limit }],
        },
    });
    const [result] = await Order.aggregate(pipeline);
    const rawGuests = result?.data ?? [];
    const totalUsers = result?.metadata?.[0]?.total ?? 0;
    const users = rawGuests.map((guest) => ({
        _id: `guest-${guest._id}`,
        name: guest.name || "Guest Customer",
        email: guest.email || "",
        emailVerified: false,
        phone: guest.phone || "",
        role: "guest",
        isGuest: true,
        companyName: guest.companyName || "",
        district: guest.district || "",
        thana: guest.thana || "",
        orders: guest.orders ?? 0,
        totalSpend: guest.totalSpend ?? 0,
        createdAt: guest.createdAt,
        lastOrderAt: guest.createdAt,
    }));
    const totalPages = Math.ceil(totalUsers / limit);
    const from = users.length > 0 ? skip + 1 : 0;
    const to = users.length > 0 ? skip + users.length : 0;
    return {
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
    };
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
        const customerType = req.query.type === "guest" ? "guest" : "registered";
        if (customerType === "guest") {
            const guestResult = await getGuestCustomersList({
                page,
                limit,
                skip,
                search,
            });
            res.status(200).json(guestResult);
            return;
        }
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
const validateAddressPayload = (body) => {
    const fullName = (body.fullName ?? "").trim();
    const companyName = (body.companyName ?? "").trim();
    const country = (body.country ?? "Bangladesh").trim() || "Bangladesh";
    const address = (body.address ?? "").trim();
    const district = (body.district ?? "").trim();
    const thana = (body.thana ?? "").trim();
    const phone = (body.phone ?? "").trim();
    const email = (body.email ?? "").trim().toLowerCase();
    if (!fullName || !address || !district || !phone || !email) {
        return { error: "Full name, address, district, phone, and email are required." };
    }
    return {
        data: {
            fullName,
            companyName,
            country,
            address,
            district,
            thana,
            phone,
            email,
        },
    };
};
export const getMyAddresses = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const user = await User.findOne({ firebaseUid }).select("savedAddresses");
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        res.status(200).json({ addresses: user.savedAddresses ?? [] });
    }
    catch (error) {
        next(error);
    }
};
export const addMyAddress = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const parsed = validateAddressPayload((req.body ?? {}));
        if ("error" in parsed) {
            res.status(400).json({ message: parsed.error });
            return;
        }
        const user = await User.findOne({ firebaseUid });
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        user.savedAddresses.push(parsed.data);
        await user.save();
        const added = user.savedAddresses[user.savedAddresses.length - 1];
        res.status(201).json({ addresses: user.savedAddresses, address: added });
    }
    catch (error) {
        next(error);
    }
};
export const updateMyAddress = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const addressId = req.params.addressId;
        if (typeof addressId !== "string" || !mongoose.Types.ObjectId.isValid(addressId)) {
            res.status(400).json({ message: "Invalid address ID" });
            return;
        }
        const parsed = validateAddressPayload((req.body ?? {}));
        if ("error" in parsed) {
            res.status(400).json({ message: parsed.error });
            return;
        }
        const user = await User.findOne({ firebaseUid });
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        const target = user.savedAddresses.id(addressId);
        if (!target) {
            res.status(404).json({ message: "Address not found" });
            return;
        }
        target.set(parsed.data);
        await user.save();
        res.status(200).json({ addresses: user.savedAddresses, address: target });
    }
    catch (error) {
        next(error);
    }
};
export const deleteMyAddress = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const addressId = req.params.addressId;
        if (typeof addressId !== "string" || !mongoose.Types.ObjectId.isValid(addressId)) {
            res.status(400).json({ message: "Invalid address ID" });
            return;
        }
        const user = await User.findOne({ firebaseUid });
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        const target = user.savedAddresses.id(addressId);
        if (!target) {
            res.status(404).json({ message: "Address not found" });
            return;
        }
        target.deleteOne();
        await user.save();
        res.status(200).json({ addresses: user.savedAddresses });
    }
    catch (error) {
        next(error);
    }
};
export const updateMe = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const user = await User.findOne({ firebaseUid });
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        const { name, phone, avatar, avatarPublicId } = req.body;
        if (name !== undefined) {
            const trimmedName = String(name).trim();
            if (trimmedName.length < 2 || trimmedName.length > 120) {
                res
                    .status(400)
                    .json({ message: "Full name must be between 2 and 120 characters." });
                return;
            }
            user.name = trimmedName;
        }
        if (phone !== undefined) {
            const trimmedPhone = String(phone).trim();
            if (trimmedPhone === "") {
                user.phone = undefined;
            }
            else {
                if (trimmedPhone.length < 10 ||
                    trimmedPhone.length > 20 ||
                    !/^[+\d\s()-]+$/.test(trimmedPhone)) {
                    res
                        .status(400)
                        .json({ message: "Please enter a valid phone number." });
                    return;
                }
                user.phone = trimmedPhone;
            }
        }
        if (avatar !== undefined) {
            const trimmedAvatar = String(avatar).trim();
            if (trimmedAvatar && !/^https:\/\/.+/i.test(trimmedAvatar)) {
                res.status(400).json({ message: "Invalid avatar URL." });
                return;
            }
            user.avatar = trimmedAvatar;
        }
        if (avatarPublicId !== undefined) {
            user.avatarPublicId = String(avatarPublicId).trim();
        }
        await user.save();
        // Best-effort sync to Firebase Auth profile
        try {
            const updates = {};
            if (name !== undefined)
                updates.displayName = user.name;
            if (avatar !== undefined)
                updates.photoURL = user.avatar || null;
            if (Object.keys(updates).length > 0) {
                await getAdminAuth().updateUser(firebaseUid, updates);
            }
        }
        catch {
            // Non-fatal if Firebase Auth update fails
        }
        const sanitized = await User.findById(user._id).select("-firebaseUid");
        res.status(200).json({ message: "Profile updated", user: sanitized });
    }
    catch (error) {
        if (error?.code === 11000 && error?.keyPattern?.phone) {
            res.status(409).json({
                message: "This phone number is already associated with another account.",
            });
            return;
        }
        next(error);
    }
};
const MAX_RECENT_SEARCHES = 8;
export const getMyRecentSearches = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const user = await User.findOne({ firebaseUid })
            .select("recentSearches")
            .lean();
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        res.status(200).json({ recentSearches: user.recentSearches ?? [] });
    }
    catch (error) {
        next(error);
    }
};
export const addMyRecentSearch = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const rawQuery = typeof req.body?.query === "string" ? req.body.query : "";
        const query = rawQuery.trim().slice(0, 120);
        if (!query) {
            res.status(400).json({ message: "Search query is required" });
            return;
        }
        const user = await User.findOne({ firebaseUid });
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        const normalized = query.toLowerCase();
        const filtered = (user.recentSearches ?? []).filter((item) => item.toLowerCase() !== normalized);
        user.recentSearches = [query, ...filtered].slice(0, MAX_RECENT_SEARCHES);
        await user.save();
        res.status(200).json({ recentSearches: user.recentSearches });
    }
    catch (error) {
        next(error);
    }
};
export const deleteMyRecentSearch = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const rawQuery = typeof req.query.query === "string"
            ? req.query.query
            : typeof req.body?.query === "string"
                ? req.body.query
                : "";
        const normalized = rawQuery.trim().toLowerCase();
        if (!normalized) {
            res.status(400).json({ message: "Search query is required" });
            return;
        }
        const user = await User.findOne({ firebaseUid });
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        user.recentSearches = (user.recentSearches ?? []).filter((item) => item.toLowerCase() !== normalized);
        await user.save();
        res.status(200).json({ recentSearches: user.recentSearches });
    }
    catch (error) {
        next(error);
    }
};
export const clearMyRecentSearches = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const user = await User.findOne({ firebaseUid });
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        user.recentSearches = [];
        await user.save();
        res.status(200).json({ recentSearches: [] });
    }
    catch (error) {
        next(error);
    }
};
