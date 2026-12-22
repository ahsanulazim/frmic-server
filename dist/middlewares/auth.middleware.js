import { getAdminAuth } from "../lib/firebaseAdmin.js";
import { User } from "../models/User.js";
export const requireAuth = async (req, res, next) => {
    try {
        const sessionCookie = req.cookies?.session;
        if (!sessionCookie) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        req.user = await getAdminAuth().verifySessionCookie(sessionCookie, true);
        next();
    }
    catch {
        res.status(401).json({ message: "Unauthorized" });
    }
};
export const optionalAuth = async (req, _res, next) => {
    try {
        const sessionCookie = req.cookies?.session;
        if (!sessionCookie) {
            next();
            return;
        }
        const decoded = await getAdminAuth().verifySessionCookie(sessionCookie, true);
        req.user = decoded;
        const dbUser = await User.findOne({ firebaseUid: decoded.uid })
            .select("_id role email name")
            .lean();
        if (dbUser) {
            req.dbUser = {
                _id: String(dbUser._id),
                role: dbUser.role,
                email: dbUser.email,
                name: dbUser.name,
            };
        }
    }
    catch {
        // Ignore invalid/expired cookie for optional auth (allow guest checkout)
    }
    next();
};
export const requireRole = (...allowedRoles) => {
    return async (req, res, next) => {
        try {
            const firebaseUid = req.user?.uid;
            if (!firebaseUid) {
                res.status(401).json({ message: "Unauthorized" });
                return;
            }
            const dbUser = await User.findOne({ firebaseUid })
                .select("_id role email name")
                .lean();
            if (!dbUser) {
                res.status(403).json({ message: "Forbidden" });
                return;
            }
            if (!allowedRoles.includes(dbUser.role)) {
                res.status(403).json({ message: "Forbidden: insufficient role" });
                return;
            }
            req.dbUser = {
                _id: String(dbUser._id),
                role: dbUser.role,
                email: dbUser.email,
                name: dbUser.name,
            };
            next();
        }
        catch (error) {
            next(error);
        }
    };
};
