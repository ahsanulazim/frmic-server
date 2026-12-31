import { Server } from "socket.io";
import { ALLOWED_ORIGINS } from "../lib/cors.js";
import { registerSocketHandlers } from "./handlers/registerHandlers.js";
import { socketAuthMiddleware } from "./middlewares/socketAuth.js";
let ioInstance = null;
export const initSocket = (httpServer) => {
    if (ioInstance) {
        return ioInstance;
    }
    ioInstance = new Server(httpServer, {
        cors: {
            origin: ALLOWED_ORIGINS,
            credentials: true,
        },
        transports: ["websocket", "polling"],
    });
    ioInstance.use(socketAuthMiddleware);
    ioInstance.on("connection", (socket) => {
        const user = socket.data.user;
        if (user) {
            socket.join(`user:${user._id}`);
            socket.join(`role:${user.role}`);
        }
        registerSocketHandlers(ioInstance, socket);
    });
    return ioInstance;
};
export const getIO = () => {
    if (!ioInstance) {
        throw new Error("Socket.IO has not been initialized. Call initSocket first.");
    }
    return ioInstance;
};
export const emitDashboardInvalidate = (reason) => {
    if (!ioInstance)
        return;
    ioInstance
        .to("role:admin")
        .to("role:member")
        .emit("dashboard:invalidate", { reason });
};
