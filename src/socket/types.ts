import type { Server, Socket } from "socket.io";
import type { IUser } from "../models/User.ts";

export interface SocketUser {
  _id: string;
  firebaseUid: string;
  role: IUser["role"];
  email: string;
  name: string;
}

export interface ServerToClientEvents {
  "connection:ready": (payload: {
    socketId: string;
    authenticated: boolean;
  }) => void;
  "dashboard:invalidate": (payload: {
    reason: "order" | "visit" | "courier";
  }) => void;
}

export interface ClientToServerEvents {
  ping: (callback: (res: { ok: boolean; timestamp: number }) => void) => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketData {
  user?: SocketUser;
}

export type AppSocketServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
