import type { NextFunction, Request, Response } from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import { getAdminAuth } from "../lib/firebaseAdmin.ts";
import { User, type IUser } from "../models/User.ts";

export type UserRole = IUser["role"];

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: {
    _id: string;
    role: UserRole;
    email: string;
    name: string;
  };
}

export const requireAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const sessionCookie = req.cookies?.session;

    if (!sessionCookie) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    req.user = await getAdminAuth().verifySessionCookie(sessionCookie, true);
    next();
  } catch {
    res.status(401).json({ message: "Unauthorized" });
  }
};

export const optionalAuth = async (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
) => {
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
  } catch {
    // Ignore invalid/expired cookie for optional auth (allow guest checkout)
  }
  next();
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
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
    } catch (error) {
      next(error);
    }
  };
};
