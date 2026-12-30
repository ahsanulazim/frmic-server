import { getAdminAuth } from "../../lib/firebaseAdmin.js";
import { User } from "../../models/User.js";
const getCookieValue = (cookieHeader, name) => {
    if (!cookieHeader)
        return null;
    for (const part of cookieHeader.split(";")) {
        const [rawKey, ...rest] = part.trim().split("=");
        if (rawKey === name) {
            return decodeURIComponent(rest.join("="));
        }
    }
    return null;
};
/**
 * Optional Firebase authentication middleware for Socket.IO.
 * Allows both guest and authenticated connections.
 * If a valid Firebase ID token (handshake.auth.token) or session cookie is present,
 * attaches the corresponding database user to socket.data.user.
 */
export const socketAuthMiddleware = async (socket, next) => {
    try {
        const authToken = typeof socket.handshake.auth?.token === "string"
            ? socket.handshake.auth.token
            : null;
        const sessionCookie = getCookieValue(socket.handshake.headers.cookie, "session");
        let firebaseUid = null;
        if (authToken) {
            const decoded = await getAdminAuth().verifyIdToken(authToken);
            firebaseUid = decoded.uid;
        }
        else if (sessionCookie) {
            const decoded = await getAdminAuth().verifySessionCookie(sessionCookie, true);
            firebaseUid = decoded.uid;
        }
        if (firebaseUid) {
            const dbUser = await User.findOne({ firebaseUid })
                .select("_id role email name")
                .lean();
            if (dbUser) {
                socket.data.user = {
                    _id: String(dbUser._id),
                    firebaseUid,
                    role: dbUser.role,
                    email: dbUser.email,
                    name: dbUser.name,
                };
            }
        }
    }
    catch {
        // Allow guest connections when token/cookie is missing, expired, or invalid
        socket.data.user = undefined;
    }
    next();
};
