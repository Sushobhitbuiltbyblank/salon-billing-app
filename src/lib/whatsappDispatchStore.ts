import fs from "fs/promises";
import path from "path";
import os from "os";
import { cleanPhoneNumber } from "@/lib/whatsapp";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";
import {
  WhatsAppDispatchMap,
  WhatsAppDispatchRecord,
  WhatsAppDispatchStatus,
  mergeDispatchMaps,
} from "./whatsappDispatchTypes";

export type { WhatsAppDispatchMap, WhatsAppDispatchRecord, WhatsAppDispatchStatus };
export { mergeDispatchMaps };

export const SYSTEM_WHATSAPP_DATA_ID = "00000000-0000-0000-0000-000000000098";
export const SYSTEM_WHATSAPP_NAME = "__SYSTEM_WHATSAPP_CAMPAIGN__";
export const SYSTEM_WHATSAPP_PHONE = "0000000001";

export const SYSTEM_WHATSAPP_WEBHOOK_ID = "00000000-0000-0000-0000-000000000097";
export const SYSTEM_WHATSAPP_WEBHOOK_NAME = "__SYSTEM_WHATSAPP_WEBHOOKS__";
export const SYSTEM_WHATSAPP_WEBHOOK_PHONE = "0000000002";

export interface StoredWebhookEvent {
  id: string;
  receivedAt: string;
  type: "status" | "message" | "alert";
  messageId?: string;
  recipientId?: string;
  status?: string;
  errors?: Array<{
    code?: number;
    title?: string;
    message?: string;
    error_data?: { details?: string };
    hint?: string;
  }>;
  pricingCategory?: string;
  conversationOrigin?: string;
  from?: string;
  text?: string;
  field?: string;
}

const LOCAL_FILE = path.join(process.cwd(), "data", "whatsapp_dispatch_history.json");
const TMP_FILE = path.join(os.tmpdir(), "belezia_whatsapp_data", "dispatch_history.json");
const LOCAL_WEBHOOK_FILE = path.join(process.cwd(), "data", "whatsapp_webhook_events.json");
const TMP_WEBHOOK_FILE = path.join(os.tmpdir(), "belezia_whatsapp_data", "webhook_events.json");

async function safeWriteJson(data: WhatsAppDispatchMap): Promise<void> {
  const payload = JSON.stringify({ records: data, updated_at: new Date().toISOString() }, null, 2);
  const targets = process.env.VITEST ? [TMP_FILE] : [LOCAL_FILE, TMP_FILE];
  for (const target of targets) {
    try {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, payload, "utf-8");
    } catch {
      // Ignore read-only filesystem errors (e.g. Vercel serverless for LOCAL_FILE)
    }
  }
}

async function safeReadJson(): Promise<WhatsAppDispatchMap | null> {
  const targets = process.env.VITEST ? [TMP_FILE] : [TMP_FILE, LOCAL_FILE];
  for (const target of targets) {
    try {
      const raw = await fs.readFile(target, "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed?.records && typeof parsed.records === "object") {
        return mergeDispatchMaps({}, parsed.records);
      }
    } catch {}
  }
  return null;
}

export async function loadCloudDispatchMap(): Promise<WhatsAppDispatchMap> {
  const localCache = (await safeReadJson()) || {};

  if (!isSupabaseConfigured() || !supabase) {
    return localCache;
  }

  try {
    const { data, error } = await supabase
      .from("customers")
      .select("notes")
      .eq("id", SYSTEM_WHATSAPP_DATA_ID)
      .maybeSingle();

    if (!error && data?.notes) {
      const parsed = JSON.parse(data.notes);
      const remoteMap = parsed?.records ? mergeDispatchMaps({}, parsed.records) : {};
      const merged = mergeDispatchMaps(localCache, remoteMap);
      return merged;
    }
  } catch (err) {
    console.warn("loadCloudDispatchMap warning:", err);
  }

  return localCache;
}

export async function saveCloudDispatchMap(map: WhatsAppDispatchMap): Promise<boolean> {
  await safeWriteJson(map);

  if (!isSupabaseConfigured() || !supabase) {
    return true;
  }

  try {
    const notesStr = JSON.stringify({
      whatsapp_dispatch_version: 1,
      records: map,
      updated_at: new Date().toISOString(),
    });

    const { error } = await supabase
      .from("customers")
      .upsert(
        {
          id: SYSTEM_WHATSAPP_DATA_ID,
          name: SYSTEM_WHATSAPP_NAME,
          phone: SYSTEM_WHATSAPP_PHONE,
          notes: notesStr,
        },
        { onConflict: "id" }
      );

    if (error) {
      console.warn("Failed saving WhatsApp dispatch history to Supabase:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Exception saving WhatsApp dispatch history:", err);
    return false;
  }
}

export async function upsertCloudDispatchRecords(
  records: WhatsAppDispatchRecord[]
): Promise<WhatsAppDispatchMap> {
  const current = await loadCloudDispatchMap();
  const stamped = records.map((rec) => {
    const phone = cleanPhoneNumber(rec.phone);
    const prev = phone ? current[phone] : undefined;
    return {
      ...rec,
      phone,
      attempts: (prev?.attempts || 0) + 1,
      updatedAt: rec.updatedAt || new Date().toISOString(),
    };
  });
  const merged = mergeDispatchMaps(current, stamped);
  await saveCloudDispatchMap(merged);
  return merged;
}

export async function removeCloudDispatchPhones(phones?: string[]): Promise<WhatsAppDispatchMap> {
  if (!phones || phones.length === 0) {
    await saveCloudDispatchMap({});
    return {};
  }
  const current = await loadCloudDispatchMap();
  const next = { ...current };
  for (const p of phones) {
    const clean = cleanPhoneNumber(p);
    if (clean) delete next[clean];
  }
  await saveCloudDispatchMap(next);
  return next;
}

/**
 * Updates persisted customer status when Meta sends an asynchronous status webhook
 * (e.g. failed with #131042/#131049, or delivered/read).
 */
export async function updateCloudDispatchFromWebhook(params: {
  recipientId?: string;
  messageId?: string;
  status?: string;
  errorText?: string;
}): Promise<void> {
  const phone = cleanPhoneNumber(params.recipientId);
  if (!phone || phone.length !== 10 || !params.status) return;

  const st = params.status.toLowerCase();
  const current = await loadCloudDispatchMap();
  const existing = current[phone];

  const updated: WhatsAppDispatchRecord = {
    phone,
    customerId: existing?.customerId,
    customerName: existing?.customerName,
    templateName: existing?.templateName,
    provider: existing?.provider || "meta",
    messageId: params.messageId || existing?.messageId,
    status: st === "failed" ? "failed" : "sent",
    deliveryState: st,
    error: st === "failed" ? params.errorText || existing?.error || "Meta async delivery failure" : undefined,
    updatedAt: new Date().toISOString(),
    attempts: existing?.attempts || 1,
  };

  await saveCloudDispatchMap({
    ...current,
    [phone]: updated,
  });
}

async function readLocalWebhookEvents(): Promise<StoredWebhookEvent[]> {
  const targets = process.env.VITEST ? [TMP_WEBHOOK_FILE] : [TMP_WEBHOOK_FILE, LOCAL_WEBHOOK_FILE];
  for (const target of targets) {
    try {
      const raw = await fs.readFile(target, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.events)) {
        return parsed.events;
      }
    } catch {}
  }
  return [];
}

async function writeLocalWebhookEvents(events: StoredWebhookEvent[]): Promise<void> {
  const payload = JSON.stringify({ events: events.slice(0, 30), updated_at: new Date().toISOString() }, null, 2);
  const targets = process.env.VITEST ? [TMP_WEBHOOK_FILE] : [LOCAL_WEBHOOK_FILE, TMP_WEBHOOK_FILE];
  for (const target of targets) {
    try {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, payload, "utf-8");
    } catch {}
  }
}

function mergeWebhookEvents(a: StoredWebhookEvent[], b: StoredWebhookEvent[]): StoredWebhookEvent[] {
  const byId = new Map<string, StoredWebhookEvent>();
  for (const ev of [...a, ...b]) {
    if (ev?.id && !byId.has(ev.id)) {
      byId.set(ev.id, ev);
    }
  }
  return Array.from(byId.values())
    .sort((x, y) => new Date(y.receivedAt || 0).getTime() - new Date(x.receivedAt || 0).getTime())
    .slice(0, 30);
}

/**
 * Loads recent Meta webhook receipts across serverless instances (Supabase + /tmp cache).
 */
export async function loadRecentWebhookEvents(): Promise<StoredWebhookEvent[]> {
  const localEvents = await readLocalWebhookEvents();
  if (process.env.VITEST || !isSupabaseConfigured() || !supabase) {
    return localEvents;
  }

  try {
    const { data, error } = await supabase
      .from("customers")
      .select("notes")
      .eq("id", SYSTEM_WHATSAPP_WEBHOOK_ID)
      .maybeSingle();

    if (!error && data?.notes) {
      const parsed = JSON.parse(data.notes);
      if (Array.isArray(parsed?.events)) {
        return mergeWebhookEvents(localEvents, parsed.events);
      }
    }
  } catch (err) {
    console.warn("loadRecentWebhookEvents warning:", err);
  }

  return localEvents;
}

/**
 * Persists incoming Meta webhook receipts so GET ?recent=1 sees them across Vercel cold starts.
 */
export async function appendRecentWebhookEvents(newEvents: StoredWebhookEvent[]): Promise<StoredWebhookEvent[]> {
  if (!newEvents || newEvents.length === 0) {
    return loadRecentWebhookEvents();
  }
  const existing = await loadRecentWebhookEvents();
  const merged = mergeWebhookEvents(newEvents, existing);
  await writeLocalWebhookEvents(merged);

  if (process.env.VITEST || !isSupabaseConfigured() || !supabase) {
    return merged;
  }

  try {
    await supabase.from("customers").upsert(
      {
        id: SYSTEM_WHATSAPP_WEBHOOK_ID,
        name: SYSTEM_WHATSAPP_WEBHOOK_NAME,
        phone: SYSTEM_WHATSAPP_WEBHOOK_PHONE,
        notes: JSON.stringify({
          webhook_events_version: 1,
          events: merged,
          updated_at: new Date().toISOString(),
        }),
      },
      { onConflict: "id" }
    );
  } catch (err) {
    console.warn("appendRecentWebhookEvents warning:", err);
  }

  return merged;
}
