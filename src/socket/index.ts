import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { ALLOWED_ORIGINS } from "../lib/cors.ts";
import { registerSocketHandlers } from "./handlers/registerHandlers.ts";
import { socketAuthMiddleware } from "./middlewares/socketAuth.ts";
import type {
  AppSocketServer,
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
} from "./types.ts";

let ioInstance: AppSocketServer | null = null;

export const initSocket = (httpServer: HttpServer): AppSocketServer => {
  if (ioInstance) {
    return ioInstance;
  }

  ioInstance = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, {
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

    registerSocketHandlers(ioInstance!, socket);
  });

  return ioInstance;
};

export const getIO = (): AppSocketServer => {
  if (!ioInstance) {
    throw new Error("Socket.IO has not been initialized. Call initSocket first.");
  }
  return ioInstance;
};

export const emitDashboardInvalidate = (
  reason: "order" | "visit" | "courier",
) => {
  if (!ioInstance) return;
  ioInstance
    .to("role:admin")
    .to("role:member")
    .emit("dashboard:invalidate", { reason });
};
