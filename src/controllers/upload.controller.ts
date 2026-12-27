import type { NextFunction, Response } from "express";
import { getCloudinary } from "../lib/cloudinary.ts";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.ts";

export const getCloudinarySignature = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const cloudinary = getCloudinary();
    const folder =
      typeof req.body?.folder === "string" && req.body.folder.trim()
        ? req.body.folder.trim()
        : "framic/products";

    const timestamp = Math.round(Date.now() / 1000);
    const paramsToSign = {
      timestamp,
      folder,
    };

    const apiSecret = process.env.CLOUDINARY_API_SECRET!;
    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      apiSecret,
    );

    res.status(200).json({
      signature,
      timestamp,
      folder,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
    });
  } catch (error) {
    next(error);
  }
};

export const getAvatarCloudinarySignature = async (
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const cloudinary = getCloudinary();
    const folder = "framic/avatars";
    const timestamp = Math.round(Date.now() / 1000);
    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder },
      process.env.CLOUDINARY_API_SECRET!,
    );

    res.status(200).json({
      signature,
      timestamp,
      folder,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
    });
  } catch (error) {
    next(error);
  }
};

export const getReviewCloudinarySignature = async (
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const cloudinary = getCloudinary();
    const folder = "framic/reviews";
    const timestamp = Math.round(Date.now() / 1000);
    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder },
      process.env.CLOUDINARY_API_SECRET!,
    );

    res.status(200).json({
      signature,
      timestamp,
      folder,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteCloudinaryImage = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const publicId =
      typeof req.body?.publicId === "string" ? req.body.publicId.trim() : "";

    if (!publicId) {
      res.status(400).json({ message: "publicId is required" });
      return;
    }

    const cloudinary = getCloudinary();
    const result = await cloudinary.uploader.destroy(publicId);

    res.status(200).json({
      message: "Image deleted from Cloudinary",
      result,
    });
  } catch (error) {
    next(error);
  }
};
