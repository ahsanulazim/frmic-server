import type { NextFunction, Request, Response } from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import { getAdminAuth } from "../lib/firebaseAdmin.ts";

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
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
