import { Router } from "express";
import { createContactMessage, deleteContactMessage, getAdminContactMessages, updateContactMessageStatus, } from "../controllers/contact.controller.js";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.js";
const contactRouter = Router();
// Public route
contactRouter.post("/", createContactMessage);
// Admin routes
contactRouter.get("/admin", requireAuth, requireRole("admin", "member"), getAdminContactMessages);
contactRouter.patch("/admin/:id/status", requireAuth, requireRole("admin", "member"), updateContactMessageStatus);
contactRouter.delete("/admin/:id", requireAuth, requireRole("admin", "member"), deleteContactMessage);
export default contactRouter;
