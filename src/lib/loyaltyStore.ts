import fs from "fs/promises";
import path from "path";
import os from "os";
import {
  CustomerLoyalty,
  Invoice,
  LoyaltySettings,
  LoyaltyTransaction,
  WhatsAppReminderLog,
} from "@/types";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";
import {
  DEFAULT_LOYALTY_SETTINGS,
  hasValidLoyaltyPhone,
  recalculateCustomerLoyaltyFromLedger,
} from "@/lib/loyaltyUtils";
import { computeExpiryDate, getTodayDateString } from "@/lib/membershipUtils";
import { generateUUID } from "@/lib/utils";

const LOCAL_DATA_FILE = path.join(process.cwd(), "data", "loyalty_data.json");
const TMP_DATA_FILE = path.join(os.tmpdir(), "belezia_spin_data", "loyalty_data.json");

export interface LoyaltyStorePayload {
  settings: LoyaltySettings;
  customerLoyalty: CustomerLoyalty[];
  transactions: LoyaltyTransaction[];
  reminderLogs: WhatsAppReminderLog[];
}

const isValidUUID = (str?: string | null): boolean =>
  Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    msg.includes("could not find the table") ||
    msg.includes("does not exist")
  );
}

async function safeWriteJson(data: LoyaltyStorePayload): Promise<void> {
  const jsonStr = JSON.stringify(data, null, 2);
  try {
    await fs.mkdir(path.dirname(LOCAL_DATA_FILE), { recursive: true });
    await fs.writeFile(LOCAL_DATA_FILE, jsonStr, "utf-8");
  } catch {}
  try {
    await fs.mkdir(path.dirname(TMP_DATA_FILE), { recursive: true });
    await fs.writeFile(TMP_DATA_FILE, jsonStr, "utf-8");
  } catch {}
}

async function safeReadJson(): Promise<LoyaltyStorePayload> {
  for (const file of [TMP_DATA_FILE, LOCAL_DATA_FILE]) {
    try {
      const raw = await fs.readFile(file, "utf-8");
      const parsed = JSON.parse(raw);
      return {
        settings: { ...DEFAULT_LOYALTY_SETTINGS, ...(parsed.settings || {}) },
        customerLoyalty: Array.isArray(parsed.customerLoyalty) ? parsed.customerLoyalty : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        reminderLogs: Array.isArray(parsed.reminderLogs) ? parsed.reminderLogs : [],
      };
    } catch {}
  }
  return {
    settings: DEFAULT_LOYALTY_SETTINGS,
    customerLoyalty: [],
    transactions: [],
    reminderLogs: [],
  };
}

function normalizeSettingsRow(row: any): LoyaltySettings {
  if (!row) return DEFAULT_LOYALTY_SETTINGS;
  return {
    id: row.id || DEFAULT_LOYALTY_SETTINGS.id,
    points_per_rupee: Number(row.points_per_rupee ?? 1),
    point_value_inr: Number(row.point_value_inr ?? 0.05),
    expiry_days: Number(row.expiry_days ?? 60),
    max_redeem_percent: Number(row.max_redeem_percent ?? 50),
    min_points_for_reminder: Number(row.min_points_for_reminder ?? 100),
    exclude_memberships_and_products:
      row.exclude_memberships_and_products !== undefined
        ? Boolean(row.exclude_memberships_and_products)
        : true,
    is_active: row.is_active !== undefined ? Boolean(row.is_active) : true,
    updated_at: row.updated_at,
  };
}

function normalizeCustomerLoyaltyRow(row: any): CustomerLoyalty {
  return {
    customer_id: row.customer_id,
    points_balance: Number(row.points_balance) || 0,
    total_points_earned: Number(row.total_points_earned) || 0,
    total_points_used: Number(row.total_points_used) || 0,
    last_visit_date: row.last_visit_date ? String(row.last_visit_date).slice(0, 10) : null,
    expiry_date: row.expiry_date ? String(row.expiry_date).slice(0, 10) : null,
    updated_at: row.updated_at,
  };
}

function normalizeTransactionRow(row: any): LoyaltyTransaction {
  return {
    id: row.id,
    customer_id: row.customer_id,
    invoice_id: row.invoice_id || null,
    tx_type: row.tx_type,
    points: Number(row.points) || 0,
    rupee_value: Number(row.rupee_value) || 0,
    note: row.note || null,
    created_at: row.created_at,
  };
}

function normalizeReminderLogRow(row: any): WhatsAppReminderLog {
  return {
    id: row.id,
    customer_id: row.customer_id,
    reminder_type: row.reminder_type,
    invoice_id: row.invoice_id || null,
    points_snapshot: Number(row.points_snapshot) || 0,
    expiry_date_snapshot: row.expiry_date_snapshot
      ? String(row.expiry_date_snapshot).slice(0, 10)
      : null,
    status: row.status,
    meta_message_id: row.meta_message_id || null,
    sent_at: row.sent_at,
  };
}

export async function loadLoyaltyData(): Promise<LoyaltyStorePayload> {
  if (isSupabaseConfigured() && supabase) {
    try {
      const [settingsRes, loyaltyRes, txRes, logsRes] = await Promise.all([
        supabase.from("loyalty_settings").select("*").limit(1).maybeSingle(),
        supabase.from("customer_loyalty").select("*").limit(5000),
        supabase
          .from("loyalty_transactions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(5000),
        supabase
          .from("whatsapp_reminder_logs")
          .select("*")
          .order("sent_at", { ascending: false })
          .limit(2000),
      ]);

      const missingTable =
        isMissingTableError(settingsRes.error) ||
        isMissingTableError(loyaltyRes.error) ||
        isMissingTableError(txRes.error) ||
        isMissingTableError(logsRes.error);

      if (!missingTable && !settingsRes.error && !loyaltyRes.error && !txRes.error && !logsRes.error) {
        const settings = normalizeSettingsRow(settingsRes.data);
        if (!settingsRes.data) {
          await supabase.from("loyalty_settings").upsert(settings, { onConflict: "id" });
        }
        const payload: LoyaltyStorePayload = {
          settings,
          customerLoyalty: (loyaltyRes.data || []).map(normalizeCustomerLoyaltyRow),
          transactions: (txRes.data || []).map(normalizeTransactionRow),
          reminderLogs: (logsRes.data || []).map(normalizeReminderLogRow),
        };
        safeWriteJson(payload).catch(() => {});
        return payload;
      }
    } catch (err) {
      console.warn("Supabase loadLoyaltyData error, using fallback store:", err);
    }
  }

  return safeReadJson();
}

export async function saveLoyaltySettingsStore(next: LoyaltySettings): Promise<LoyaltySettings> {
  const normalized: LoyaltySettings = {
    id: next.id || DEFAULT_LOYALTY_SETTINGS.id,
    points_per_rupee: Math.max(0, Number(next.points_per_rupee) || 0),
    point_value_inr: Math.max(0, Number(next.point_value_inr) || 0),
    expiry_days: Math.max(1, Math.round(Number(next.expiry_days) || 60)),
    max_redeem_percent: Math.min(100, Math.max(0, Number(next.max_redeem_percent) || 0)),
    min_points_for_reminder: Math.max(0, Math.round(Number(next.min_points_for_reminder) || 0)),
    exclude_memberships_and_products: Boolean(next.exclude_memberships_and_products),
    is_active: Boolean(next.is_active),
    updated_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase
        .from("loyalty_settings")
        .upsert(normalized, { onConflict: "id" })
        .select("*")
        .single();
      if (!error && data) {
        return normalizeSettingsRow(data);
      }
    } catch (err) {
      console.warn("Supabase saveLoyaltySettingsStore error:", err);
    }
  }

  const disk = await safeReadJson();
  disk.settings = normalized;
  await safeWriteJson(disk);
  return normalized;
}

async function recomputeAndPersistCustomerLoyalty(params: {
  customerId: string;
  lastVisitDate?: string | null;
  expiryDate?: string | null;
}): Promise<CustomerLoyalty | null> {
  const { customerId, lastVisitDate, expiryDate } = params;
  if (!isValidUUID(customerId)) return null;

  if (isSupabaseConfigured() && supabase) {
    try {
      const [{ data: txRows }, { data: existingLoyalty }] = await Promise.all([
        supabase
          .from("loyalty_transactions")
          .select("*")
          .eq("customer_id", customerId)
          .order("created_at", { ascending: true }),
        supabase
          .from("customer_loyalty")
          .select("*")
          .eq("customer_id", customerId)
          .maybeSingle(),
      ]);

      const txs = (txRows || []).map(normalizeTransactionRow);
      const nextSnapshot = recalculateCustomerLoyaltyFromLedger({
        customerId,
        transactions: txs,
        lastVisitDate:
          lastVisitDate !== undefined
            ? lastVisitDate
            : existingLoyalty?.last_visit_date
            ? String(existingLoyalty.last_visit_date).slice(0, 10)
            : null,
        expiryDate:
          expiryDate !== undefined
            ? expiryDate
            : existingLoyalty?.expiry_date
            ? String(existingLoyalty.expiry_date).slice(0, 10)
            : null,
      });

      const { data: saved, error } = await supabase
        .from("customer_loyalty")
        .upsert(nextSnapshot, { onConflict: "customer_id" })
        .select("*")
        .single();

      if (!error && saved) {
        return normalizeCustomerLoyaltyRow(saved);
      }
      return nextSnapshot;
    } catch (err) {
      console.warn("recomputeAndPersistCustomerLoyalty Supabase error:", err);
    }
  }

  const disk = await safeReadJson();
  const existing = disk.customerLoyalty.find((c) => c.customer_id === customerId);
  const nextSnapshot = recalculateCustomerLoyaltyFromLedger({
    customerId,
    transactions: disk.transactions,
    lastVisitDate: lastVisitDate !== undefined ? lastVisitDate : existing?.last_visit_date ?? null,
    expiryDate: expiryDate !== undefined ? expiryDate : existing?.expiry_date ?? null,
  });
  disk.customerLoyalty = [
    ...disk.customerLoyalty.filter((c) => c.customer_id !== customerId),
    nextSnapshot,
  ];
  await safeWriteJson(disk);
  return nextSnapshot;
}

function getNetInvoiceLedgerTotals(txs: LoyaltyTransaction[]): {
  netEarnPoints: number;
  netRedeemPoints: number; // positive number representing net points redeemed
} {
  let netEarnPoints = 0;
  let netRedeemPoints = 0;

  for (const tx of txs) {
    const pts = Math.round(Number(tx.points) || 0);
    if (tx.tx_type === "earn") {
      netEarnPoints += pts;
    } else if (tx.tx_type === "redeem") {
      netRedeemPoints += Math.abs(pts);
    } else if (tx.tx_type === "reversal") {
      if (pts < 0) netEarnPoints += pts;
      else if (pts > 0) netRedeemPoints -= pts;
    }
  }

  return {
    netEarnPoints: Math.max(0, netEarnPoints),
    netRedeemPoints: Math.max(0, netRedeemPoints),
  };
}

export async function recordInvoiceLoyaltyStore(params: {
  invoice: Invoice;
  todayStr?: string;
}): Promise<{ customerLoyalty: CustomerLoyalty | null; transactions: LoyaltyTransaction[] }> {
  const { invoice } = params;
  const customerId = invoice.customer_id;
  if (
    !customerId ||
    !isValidUUID(customerId) ||
    !hasValidLoyaltyPhone(invoice.customer_phone) ||
    invoice.status === "void"
  ) {
    return { customerLoyalty: null, transactions: [] };
  }

  const todayStr = params.todayStr || getTodayDateString();
  const pointValueSnapshot = Math.max(0, Number(invoice.point_value_snapshot ?? 0.05));
  const expiryDaysSnapshot = Math.max(1, Math.round(Number(invoice.expiry_days_snapshot ?? 60)));
  const pointsUsed = Math.max(0, Math.floor(Number(invoice.points_used) || 0));
  const pointsEarned = Math.max(0, Math.floor(Number(invoice.points_earned) || 0));
  const nextExpiryDate = computeExpiryDate(todayStr, expiryDaysSnapshot);

  const newRows: LoyaltyTransaction[] = [];

  if (isSupabaseConfigured() && supabase) {
    try {
      // Idempotency check: skip if this invoice already has unreversed earn/redeem rows
      if (isValidUUID(invoice.id)) {
        const { data: existingForInv } = await supabase
          .from("loyalty_transactions")
          .select("*")
          .eq("invoice_id", invoice.id);
        const existingMapped = (existingForInv || []).map(normalizeTransactionRow);
        const { netEarnPoints, netRedeemPoints } = getNetInvoiceLedgerTotals(existingMapped);
        if (netEarnPoints > 0 || netRedeemPoints > 0) {
          const updatedLoyalty = await recomputeAndPersistCustomerLoyalty({
            customerId,
            lastVisitDate: todayStr,
            expiryDate: nextExpiryDate,
          });
          return { customerLoyalty: updatedLoyalty, transactions: existingMapped };
        }
      }

      if (pointsUsed > 0) {
        newRows.push({
          id: generateUUID(),
          customer_id: customerId,
          invoice_id: isValidUUID(invoice.id) ? invoice.id : null,
          tx_type: "redeem",
          points: -pointsUsed,
          rupee_value: Math.round(pointsUsed * pointValueSnapshot * 100) / 100,
          note: `Redeemed on Invoice #${invoice.invoice_number}`,
          created_at: new Date().toISOString(),
        });
      }

      if (pointsEarned > 0) {
        newRows.push({
          id: generateUUID(),
          customer_id: customerId,
          invoice_id: isValidUUID(invoice.id) ? invoice.id : null,
          tx_type: "earn",
          points: pointsEarned,
          rupee_value: Math.round(pointsEarned * pointValueSnapshot * 100) / 100,
          note: `Earned on Invoice #${invoice.invoice_number}`,
          created_at: new Date().toISOString(),
        });
      }

      if (newRows.length > 0) {
        const { error: txErr } = await supabase.from("loyalty_transactions").insert(newRows);
        if (txErr) {
          console.warn("Supabase insert loyalty_transactions error:", txErr);
        }
      }

      const updatedLoyalty = await recomputeAndPersistCustomerLoyalty({
        customerId,
        lastVisitDate: todayStr,
        expiryDate: nextExpiryDate,
      });

      return { customerLoyalty: updatedLoyalty, transactions: newRows };
    } catch (err) {
      console.warn("recordInvoiceLoyaltyStore Supabase error:", err);
    }
  }

  const disk = await safeReadJson();
  if (pointsUsed > 0) {
    newRows.push({
      id: generateUUID(),
      customer_id: customerId,
      invoice_id: invoice.id,
      tx_type: "redeem",
      points: -pointsUsed,
      rupee_value: Math.round(pointsUsed * pointValueSnapshot * 100) / 100,
      note: `Redeemed on Invoice #${invoice.invoice_number}`,
      created_at: new Date().toISOString(),
    });
  }
  if (pointsEarned > 0) {
    newRows.push({
      id: generateUUID(),
      customer_id: customerId,
      invoice_id: invoice.id,
      tx_type: "earn",
      points: pointsEarned,
      rupee_value: Math.round(pointsEarned * pointValueSnapshot * 100) / 100,
      note: `Earned on Invoice #${invoice.invoice_number}`,
      created_at: new Date().toISOString(),
    });
  }
  disk.transactions = [...newRows, ...disk.transactions];
  await safeWriteJson(disk);
  const updatedLoyalty = await recomputeAndPersistCustomerLoyalty({
    customerId,
    lastVisitDate: todayStr,
    expiryDate: nextExpiryDate,
  });
  return { customerLoyalty: updatedLoyalty, transactions: newRows };
}

export async function reverseInvoiceLoyaltyStore(params: {
  invoiceId: string;
  invoiceNumber?: string;
  customerId?: string | null;
  pointValueSnapshot?: number;
  reason?: string;
}): Promise<{ affectedCustomerIds: string[]; reversals: LoyaltyTransaction[] }> {
  const { invoiceId, invoiceNumber = "", pointValueSnapshot = 0.05, reason = "Invoice reversed" } = params;
  if (!invoiceId) return { affectedCustomerIds: [], reversals: [] };

  const reversals: LoyaltyTransaction[] = [];
  const affectedCustomerIds = new Set<string>();
  if (params.customerId && isValidUUID(params.customerId)) {
    affectedCustomerIds.add(params.customerId);
  }

  if (isSupabaseConfigured() && supabase && isValidUUID(invoiceId)) {
    try {
      const [{ data: txRows }, { data: invRow }] = await Promise.all([
        supabase.from("loyalty_transactions").select("*").eq("invoice_id", invoiceId),
        supabase
          .from("invoices")
          .select("customer_id, invoice_number, point_value_snapshot")
          .eq("id", invoiceId)
          .maybeSingle(),
      ]);

      const existingTxs = (txRows || []).map(normalizeTransactionRow);
      const effectiveSnap = Number(invRow?.point_value_snapshot ?? pointValueSnapshot) || 0.05;
      const effectiveInvNum = invoiceNumber || invRow?.invoice_number || invoiceId.slice(0, 8);

      // Group transactions by customer_id in case customer changed on prior edit
      const byCustomer = new Map<string, LoyaltyTransaction[]>();
      for (const tx of existingTxs) {
        affectedCustomerIds.add(tx.customer_id);
        const arr = byCustomer.get(tx.customer_id) || [];
        arr.push(tx);
        byCustomer.set(tx.customer_id, arr);
      }

      for (const [custId, custTxs] of byCustomer.entries()) {
        const { netEarnPoints, netRedeemPoints } = getNetInvoiceLedgerTotals(custTxs);
        if (netEarnPoints > 0) {
          reversals.push({
            id: generateUUID(),
            customer_id: custId,
            invoice_id: invoiceId,
            tx_type: "reversal",
            points: -netEarnPoints,
            rupee_value: Math.round(netEarnPoints * effectiveSnap * 100) / 100,
            note: `${reason} (Undo +${netEarnPoints} earned · #${effectiveInvNum})`,
            created_at: new Date().toISOString(),
          });
        }
        if (netRedeemPoints > 0) {
          reversals.push({
            id: generateUUID(),
            customer_id: custId,
            invoice_id: invoiceId,
            tx_type: "reversal",
            points: netRedeemPoints,
            rupee_value: Math.round(netRedeemPoints * effectiveSnap * 100) / 100,
            note: `${reason} (Refund ${netRedeemPoints} redeemed · #${effectiveInvNum})`,
            created_at: new Date().toISOString(),
          });
        }
      }

      if (reversals.length > 0) {
        await supabase.from("loyalty_transactions").insert(reversals);
      }

      for (const custId of affectedCustomerIds) {
        await recomputeAndPersistCustomerLoyalty({ customerId: custId });
      }

      return { affectedCustomerIds: Array.from(affectedCustomerIds), reversals };
    } catch (err) {
      console.warn("reverseInvoiceLoyaltyStore Supabase error:", err);
    }
  }

  const disk = await safeReadJson();
  const existingTxs = disk.transactions.filter((t) => t.invoice_id === invoiceId);
  const byCustomer = new Map<string, LoyaltyTransaction[]>();
  for (const tx of existingTxs) {
    affectedCustomerIds.add(tx.customer_id);
    const arr = byCustomer.get(tx.customer_id) || [];
    arr.push(tx);
    byCustomer.set(tx.customer_id, arr);
  }
  for (const [custId, custTxs] of byCustomer.entries()) {
    const { netEarnPoints, netRedeemPoints } = getNetInvoiceLedgerTotals(custTxs);
    if (netEarnPoints > 0) {
      reversals.push({
        id: generateUUID(),
        customer_id: custId,
        invoice_id: invoiceId,
        tx_type: "reversal",
        points: -netEarnPoints,
        rupee_value: Math.round(netEarnPoints * pointValueSnapshot * 100) / 100,
        note: `${reason} (Undo +${netEarnPoints} earned · #${invoiceNumber || invoiceId})`,
        created_at: new Date().toISOString(),
      });
    }
    if (netRedeemPoints > 0) {
      reversals.push({
        id: generateUUID(),
        customer_id: custId,
        invoice_id: invoiceId,
        tx_type: "reversal",
        points: netRedeemPoints,
        rupee_value: Math.round(netRedeemPoints * pointValueSnapshot * 100) / 100,
        note: `${reason} (Refund ${netRedeemPoints} redeemed · #${invoiceNumber || invoiceId})`,
        created_at: new Date().toISOString(),
      });
    }
  }
  if (reversals.length > 0) {
    disk.transactions = [...reversals, ...disk.transactions];
    await safeWriteJson(disk);
  }
  for (const custId of affectedCustomerIds) {
    await recomputeAndPersistCustomerLoyalty({ customerId: custId });
  }
  return { affectedCustomerIds: Array.from(affectedCustomerIds), reversals };
}

export async function reverseAndReapplyInvoiceLoyaltyStore(params: {
  invoice: Invoice;
  todayStr?: string;
}): Promise<{ customerLoyalty: CustomerLoyalty | null }> {
  const { invoice } = params;
  await reverseInvoiceLoyaltyStore({
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoice_number,
    customerId: invoice.customer_id,
    pointValueSnapshot: invoice.point_value_snapshot,
    reason: invoice.status === "void" ? "Voided invoice" : "Edited invoice recalculation",
  });

  if (
    invoice.status === "void" ||
    !invoice.customer_id ||
    !isValidUUID(invoice.customer_id) ||
    !hasValidLoyaltyPhone(invoice.customer_phone)
  ) {
    return { customerLoyalty: null };
  }

  const todayStr = params.todayStr || getTodayDateString();
  const pointValueSnapshot = Math.max(0, Number(invoice.point_value_snapshot ?? 0.05));
  const expiryDaysSnapshot = Math.max(1, Math.round(Number(invoice.expiry_days_snapshot ?? 60)));
  const pointsUsed = Math.max(0, Math.floor(Number(invoice.points_used) || 0));
  const pointsEarned = Math.max(0, Math.floor(Number(invoice.points_earned) || 0));
  const nextExpiryDate = computeExpiryDate(todayStr, expiryDaysSnapshot);

  const newRows: LoyaltyTransaction[] = [];
  if (pointsUsed > 0) {
    newRows.push({
      id: generateUUID(),
      customer_id: invoice.customer_id,
      invoice_id: isValidUUID(invoice.id) ? invoice.id : null,
      tx_type: "redeem",
      points: -pointsUsed,
      rupee_value: Math.round(pointsUsed * pointValueSnapshot * 100) / 100,
      note: `Redeemed on Edited Invoice #${invoice.invoice_number}`,
      created_at: new Date().toISOString(),
    });
  }
  if (pointsEarned > 0) {
    newRows.push({
      id: generateUUID(),
      customer_id: invoice.customer_id,
      invoice_id: isValidUUID(invoice.id) ? invoice.id : null,
      tx_type: "earn",
      points: pointsEarned,
      rupee_value: Math.round(pointsEarned * pointValueSnapshot * 100) / 100,
      note: `Earned on Edited Invoice #${invoice.invoice_number}`,
      created_at: new Date().toISOString(),
    });
  }

  if (isSupabaseConfigured() && supabase) {
    if (newRows.length > 0) {
      await supabase.from("loyalty_transactions").insert(newRows);
    }
    const updated = await recomputeAndPersistCustomerLoyalty({
      customerId: invoice.customer_id,
      lastVisitDate: todayStr,
      expiryDate: nextExpiryDate,
    });
    return { customerLoyalty: updated };
  }

  const disk = await safeReadJson();
  disk.transactions = [...newRows, ...disk.transactions];
  await safeWriteJson(disk);
  const updated = await recomputeAndPersistCustomerLoyalty({
    customerId: invoice.customer_id,
    lastVisitDate: todayStr,
    expiryDate: nextExpiryDate,
  });
  return { customerLoyalty: updated };
}

export async function logWhatsAppReminderStore(log: Omit<WhatsAppReminderLog, "id" | "sent_at">): Promise<WhatsAppReminderLog> {
  const row: WhatsAppReminderLog = {
    id: generateUUID(),
    customer_id: log.customer_id,
    reminder_type: log.reminder_type,
    invoice_id: log.invoice_id && isValidUUID(log.invoice_id) ? log.invoice_id : null,
    points_snapshot: Math.round(Number(log.points_snapshot) || 0),
    expiry_date_snapshot: log.expiry_date_snapshot ? String(log.expiry_date_snapshot).slice(0, 10) : null,
    status: log.status,
    meta_message_id: log.meta_message_id || null,
    sent_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured() && supabase && isValidUUID(row.customer_id)) {
    try {
      const { data, error } = await supabase
        .from("whatsapp_reminder_logs")
        .insert(row)
        .select("*")
        .single();
      if (!error && data) {
        return normalizeReminderLogRow(data);
      }
    } catch (err) {
      console.warn("logWhatsAppReminderStore Supabase error:", err);
    }
  }

  const disk = await safeReadJson();
  disk.reminderLogs = [row, ...disk.reminderLogs].slice(0, 2000);
  await safeWriteJson(disk);
  return row;
}
