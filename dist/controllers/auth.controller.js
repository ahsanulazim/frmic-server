import { getAdminAuth } from "../lib/firebaseAdmin.js";
const SESSION_COOKIE_NAME = "session";
const FIVE_DAYS = 60 * 60 * 24 * 5 * 1000;
const getCookieOptions = () => {
    const isProd = process.env.NODE_ENV === "production";
    const domain = process.env.COOKIE_DOMAIN || (isProd ? ".studiojonaki.com" : undefined);
    return {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        ...(domain ? { domain } : {}),
        path: "/",
    };
};
export const createSession = async (req, res) => {
    try {
        const { idToken } = req.body;
        if (!idToken) {
            res.status(400).json({ message: "idToken is required" });
            return;
        }
        const sessionCookie = await getAdminAuth().createSessionCookie(idToken, {
            expiresIn: FIVE_DAYS,
        });
        res.cookie(SESSION_COOKIE_NAME, sessionCookie, {
            ...getCookieOptions(),
            maxAge: FIVE_DAYS,
        });
        res.status(200).json({ status: "success" });
    }
    catch (error) {
        console.error("Failed to create session cookie:", error);
        res.status(401).json({ message: "Unauthorized" });
    }
};
export const clearSession = (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions());
    res.status(200).json({ status: "logged_out" });
};
export const getSessionUser = async (req, res) => {
    try {
        const sessionCookie = req.cookies?.[SESSION_COOKIE_NAME];
        if (!sessionCookie) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const decoded = await getAdminAuth().verifySessionCookie(sessionCookie, true);
        res.status(200).json({
            user: {
                uid: decoded.uid,
                email: decoded.email ?? null,
                name: decoded.name ?? null,
            },
        });
    }
    catch {
        res.status(401).json({ message: "Unauthorized" });
    }
};
