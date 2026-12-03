import { cleanPhoneNumber } from "@/lib/whatsapp";

export type WhatsAppDispatchStatus = "sent" | "failed" | "not_sent";

export interface WhatsAppDispatchRecord {
  phone: string; // normalized 10-digit mobile number
  customerId?: string;
  customerName?: string;
  status: "sent" | "failed";
  templateName?: string;
  provider?: string;
  messageId?: string;
  error?: string;
  deliveryState?: string; // e.g. "accepted", "sent", "delivered", "read", "failed"
  updatedAt: string;
  attempts: number;
}

export type WhatsAppDispatchMap = Record<string, WhatsAppDispatchRecord>;

/**
 * Pure client/server-safe helper that merges two dispatch maps, keeping whichever record has the newer updatedAt timestamp per phone.
 */
export function mergeDispatchMaps(
  base: WhatsAppDispatchMap,
  incoming: WhatsAppDispatchMap | WhatsAppDispatchRecord[]
): WhatsAppDispatchMap {
  const result: WhatsAppDispatchMap = { ...(base || {}) };
  const incomingList: WhatsAppDispatchRecord[] = Array.isArray(incoming)
    ? incoming
    : Object.values(incoming || {});

  for (const rec of incomingList) {
    if (!rec) continue;
    const phone = cleanPhoneNumber(rec.phone);
    if (!phone || phone.length !== 10) continue;

    const normalized: WhatsAppDispatchRecord = {
      ...rec,
      phone,
      attempts: Math.max(1, Number(rec.attempts) || 1),
      updatedAt: rec.updatedAt || new Date().toISOString(),
    };

    const existing = result[phone];
    if (!existing) {
      result[phone] = normalized;
      continue;
    }

    const existingMs = new Date(existing.updatedAt).getTime() || 0;
    const incomingMs = new Date(normalized.updatedAt).getTime() || 0;
    if (incomingMs >= existingMs) {
      result[phone] = {
        ...existing,
        ...normalized,
        attempts: Math.max(existing.attempts || 1, normalized.attempts || 1),
      };
    }
  }

  return result;
}
