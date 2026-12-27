import type { Request, Response } from "express";
import {
  extractRequestMetaContext,
  sendMetaCapiEvent,
  type MetaCapiCustomData,
  type MetaStandardEventName,
} from "../lib/metaCapi.ts";

const ALLOWED_EVENTS = new Set<MetaStandardEventName>([
  "PageView",
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "Purchase",
  "Lead",
  "Contact",
  "Search",
  "CompleteRegistration",
]);

export const trackMetaEvent = async (req: Request, res: Response) => {
  const {
    eventName,
    eventId,
    eventSourceUrl,
    fbp,
    fbc,
    customData,
    userData,
  } = (req.body ?? {}) as {
    eventName?: MetaStandardEventName;
    eventId?: string;
    eventSourceUrl?: string;
    fbp?: string;
    fbc?: string;
    customData?: MetaCapiCustomData;
    userData?: {
      email?: string;
      phone?: string;
      fullName?: string;
      externalId?: string;
    };
  };

  if (!eventName || !ALLOWED_EVENTS.has(eventName)) {
    res.status(400).json({ message: "Invalid or unsupported Meta eventName." });
    return;
  }

  const context = extractRequestMetaContext(req, {
    eventId,
    fbp,
    fbc,
    eventSourceUrl,
  });

  const result = await sendMetaCapiEvent({
    eventName,
    eventId: context.eventId,
    eventSourceUrl: context.eventSourceUrl,
    actionSource: "website",
    userData: {
      email: userData?.email,
      phone: userData?.phone,
      fullName: userData?.fullName,
      externalId: userData?.externalId,
      fbp: context.fbp,
      fbc: context.fbc,
      clientIpAddress: context.clientIpAddress,
      clientUserAgent: context.clientUserAgent,
    },
    customData,
  });

  res.status(200).json({ ok: true, ...result });
};
