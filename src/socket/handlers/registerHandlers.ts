import type { AppSocket, AppSocketServer } from "../types.ts";

/**
 * Registers modular Socket.IO event handlers for each connected client.
 * Add feature-specific handler modules here as real-time features are introduced.
 */
export const registerSocketHandlers = (
  _io: AppSocketServer,
  socket: AppSocket,
): void => {
  socket.emit("connection:ready", {
    socketId: socket.id,
    authenticated: Boolean(socket.data.user),
  });

  socket.on("ping", (callback) => {
    if (typeof callback === "function") {
      callback({ ok: true, timestamp: Date.now() });
    }
  });

  socket.on("disconnect", (reason) => {
    if (process.env.NODE_ENV !== "production") {
      console.log(`Socket disconnected (${socket.id}): ${reason}`);
    }
  });
};
