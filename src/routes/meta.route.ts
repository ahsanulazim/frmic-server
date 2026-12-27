import { Router } from "express";
import { trackMetaEvent } from "../controllers/meta.controller.ts";

const metaRouter = Router();

metaRouter.post("/events", trackMetaEvent);

export default metaRouter;
