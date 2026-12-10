import fs from "fs/promises";
import path from "path";
import os from "os";
import {
  CatalogItem,
  MembershipRecord,
  MembershipServiceRule,
  MembershipSettings,
} from "@/types";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";
import {
  DEFAULT_MEMBERSHIP_SETTINGS,
  findDuplicateMembership,
  generateNextMemberCardId,
  seedDefaultMembershipRules,
} from "@/lib/membershipUtils";
import { normalizePhoneNumber } from "@/lib/customerUtils";
import { DEFAULT_CATALOG } from "@/lib/storage";

export class DuplicateMembershipError extends Error {
  existingMembership: MembershipRecord;
  constructor(message: string, existingMembership: MembershipRecord) {
    super(message);
    this.name = "DuplicateMembershipError";
    this.existingMembership = existingMembership;
  }
}

export const SYSTEM_MEMBERSHIP_DATA_ID = "00000000-0000-0000-0000-000000000096";
export const SYSTEM_MEMBERSHIP_NAME = "__SYSTEM_MEMBERSHIP_DATA__";
export const SYSTEM_MEMBERSHIP_PHONE = "0000000096";

const LOCAL_DATA_FILE = path.join(process.cwd(), "data", "memberships_data.json");
const TMP_DATA_FILE = path.join(os.tmpdir(), "belezia_spin_data", "memberships_data.json");

export interface MembershipStorePayload {
  settings: MembershipSettings;
  rules: MembershipServiceRule[];
  memberships: MembershipRecord[];
}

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

async function safeWriteJson(data: MembershipStorePayload): Promise<void> {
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

async function safeReadJson(): Promise<MembershipStorePayload | null> {
  try {
    const raw = await fs.readFile(TMP_DATA_FILE, "utf-8");
    return JSON.parse(raw);
  } catch {}
  try {
    const raw = await fs.readFile(LOCAL_DATA_FILE, "utf-8");
    return JSON.parse(raw);
  } catch {}
  return null;
}

async function loadFallbackSystemData(): Promise<MembershipStorePayload> {
  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase
        .from("customers")
        .select("notes")
        .eq("id", SYSTEM_MEMBERSHIP_DATA_ID)
        .maybeSingle();

      if (!error && data?.notes) {
        const parsed = JSON.parse(data.notes);
        return {
          settings: { ...DEFAULT_MEMBERSHIP_SETTINGS, ...(parsed.settings || {}) },
          rules: Array.isArray(parsed.rules) ? parsed.rules : [],
          memberships: Array.isArray(parsed.memberships) ? parsed.memberships : [],
        };
      }
    } catch {}
  }

  const disk = await safeReadJson();
  if (disk) {
    return {
      settings: { ...DEFAULT_MEMBERSHIP_SETTINGS, ...(disk.settings || {}) },
      rules: Array.isArray(disk.rules) ? disk.rules : [],
      memberships: Array.isArray(disk.memberships) ? disk.memberships : [],
    };
  }

  return {
    settings: DEFAULT_MEMBERSHIP_SETTINGS,
    rules: [],
    memberships: [],
  };
}

async function saveFallbackSystemData(payload: MembershipStorePayload): Promise<void> {
  await safeWriteJson(payload);
  if (isSupabaseConfigured() && supabase) {
    try {
      await supabase.from("customers").upsert(
        {
          id: SYSTEM_MEMBERSHIP_DATA_ID,
          name: SYSTEM_MEMBERSHIP_NAME,
          phone: SYSTEM_MEMBERSHIP_PHONE,
          notes: JSON.stringify({
            ...payload,
            updated_at: new Date().toISOString(),
          }),
        },
        { onConflict: "id" }
      );
    } catch {}
  }
}

async function getCatalogForSeeding(): Promise<CatalogItem[]> {
  if (isSupabaseConfigured() && supabase) {
    try {
      const { data } = await supabase
        .from("catalog_items")
        .select("id, category_id, name, type, price, is_active")
        .eq("is_active", true);
      if (Array.isArray(data) && data.length > 0) {
        return data as CatalogItem[];
      }
    } catch {}
  }
  return DEFAULT_CATALOG;
}

export async function loadMembershipData(): Promise<MembershipStorePayload> {
  if (isSupabaseConfigured() && supabase) {
    try {
      const [settingsRes, rulesRes, membershipsRes] = await Promise.all([
        supabase.from("membership_settings").select("*").limit(1).maybeSingle(),
        supabase.from("membership_service_rules").select("*"),
        supabase
          .from("memberships")
          .select("*")
          .order("created_at", { ascending: false }),
      ]);

      const missingTable =
        isMissingTableError(settingsRes.error) ||
        isMissingTableError(rulesRes.error) ||
        isMissingTableError(membershipsRes.error);

      if (!missingTable && !settingsRes.error && !rulesRes.error && !membershipsRes.error) {
        let settings: MembershipSettings = settingsRes.data
          ? {
              id: settingsRes.data.id,
              membership_fee: Number(settingsRes.data.membership_fee ?? 100),
              duration_days: Number(settingsRes.data.duration_days ?? 365),
              default_discount_percent: Number(settingsRes.data.default_discount_percent ?? 5),
              updated_at: settingsRes.data.updated_at,
            }
          : DEFAULT_MEMBERSHIP_SETTINGS;

        if (!settingsRes.data) {
          await supabase.from("membership_settings").upsert(settings, { onConflict: "id" });
        }

        let rules: MembershipServiceRule[] = (rulesRes.data || []).map((r: any) => ({
          id: r.id,
          service_id: r.service_id,
          rule_type: r.rule_type,
          rule_value: Number(r.rule_value),
          is_active: Boolean(r.is_active),
          created_at: r.created_at,
          updated_at: r.updated_at,
        }));

        if (rules.length === 0) {
          const catalog = await getCatalogForSeeding();
          const seeded = seedDefaultMembershipRules(catalog, settings.default_discount_percent);
          if (seeded.length > 0) {
            const rows = seeded.map((r) => ({
              service_id: r.service_id,
              rule_type: r.rule_type,
              rule_value: r.rule_value,
              is_active: r.is_active,
            }));
            const { data: inserted } = await supabase
              .from("membership_service_rules")
              .upsert(rows, { onConflict: "service_id" })
              .select("*");
            if (Array.isArray(inserted)) {
              rules = inserted.map((r: any) => ({
                id: r.id,
                service_id: r.service_id,
                rule_type: r.rule_type,
                rule_value: Number(r.rule_value),
                is_active: Boolean(r.is_active),
                created_at: r.created_at,
                updated_at: r.updated_at,
              }));
            }
          }
        }

        const memberships: MembershipRecord[] = (membershipsRes.data || []).map((m: any) => ({
          id: m.id,
          member_card_id: m.member_card_id,
          customer_id: m.customer_id,
          start_date: String(m.start_date || "").slice(0, 10),
          expiry_date: String(m.expiry_date || "").slice(0, 10),
          fee_paid: Number(m.fee_paid ?? 100),
          created_at: m.created_at,
        }));

        const payload = { settings, rules, memberships };
        safeWriteJson(payload).catch(() => {});
        return payload;
      }
    } catch {}
  }

  // Fallback path (when SQL migration is pending or Supabase unavailable)
  const fallback = await loadFallbackSystemData();
  if (fallback.rules.length === 0) {
    const catalog = await getCatalogForSeeding();
    fallback.rules = seedDefaultMembershipRules(catalog, fallback.settings.default_discount_percent);
    await saveFallbackSystemData(fallback);
  }
  return fallback;
}

export async function saveMembershipSettingsStore(
  settings: MembershipSettings
): Promise<MembershipSettings> {
  const clean: MembershipSettings = {
    id: settings.id || DEFAULT_MEMBERSHIP_SETTINGS.id,
    membership_fee: Math.max(0, Number(settings.membership_fee) || 0),
    duration_days: Math.max(1, Math.round(Number(settings.duration_days) || 365)),
    default_discount_percent: Math.min(100, Math.max(0, Number(settings.default_discount_percent) || 0)),
    updated_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured() && supabase) {
    const { data, error } = await supabase
      .from("membership_settings")
      .upsert(clean, { onConflict: "id" })
      .select("*")
      .maybeSingle();

    if (!error && data) {
      return {
        id: data.id,
        membership_fee: Number(data.membership_fee),
        duration_days: Number(data.duration_days),
        default_discount_percent: Number(data.default_discount_percent),
        updated_at: data.updated_at,
      };
    }
  }

  const current = await loadFallbackSystemData();
  current.settings = clean;
  await saveFallbackSystemData(current);
  return clean;
}

export async function upsertMembershipRuleStore(
  rule: Partial<MembershipServiceRule> & { service_id: string }
): Promise<MembershipServiceRule[]> {
  if (isSupabaseConfigured() && supabase) {
    const payload = {
      service_id: rule.service_id,
      rule_type: rule.rule_type || "percentage_off",
      rule_value: Math.max(0, Number(rule.rule_value) || 0),
      is_active: rule.is_active !== undefined ? Boolean(rule.is_active) : true,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase
      .from("membership_service_rules")
      .upsert(payload, { onConflict: "service_id" });

    if (!error) {
      const fresh = await loadMembershipData();
      return fresh.rules;
    }
  }

  const current = await loadFallbackSystemData();
  const nextRule: MembershipServiceRule = {
    id: rule.id || `rule-${rule.service_id}`,
    service_id: rule.service_id,
    rule_type: rule.rule_type || "percentage_off",
    rule_value: Math.max(0, Number(rule.rule_value) || 0),
    is_active: rule.is_active !== undefined ? Boolean(rule.is_active) : true,
    updated_at: new Date().toISOString(),
  };
  const idx = current.rules.findIndex((r) => r.service_id === nextRule.service_id);
  if (idx >= 0) {
    current.rules[idx] = { ...current.rules[idx], ...nextRule };
  } else {
    current.rules.push(nextRule);
  }
  await saveFallbackSystemData(current);
  return current.rules;
}

export async function deleteMembershipRuleStore(serviceIdOrRuleId: string): Promise<MembershipServiceRule[]> {
  if (isSupabaseConfigured() && supabase) {
    const { error } = await supabase
      .from("membership_service_rules")
      .delete()
      .or(`service_id.eq.${serviceIdOrRuleId},id.eq.${serviceIdOrRuleId}`);

    if (!error) {
      const fresh = await loadMembershipData();
      return fresh.rules;
    }
  }

  const current = await loadFallbackSystemData();
  current.rules = current.rules.filter(
    (r) => r.service_id !== serviceIdOrRuleId && r.id !== serviceIdOrRuleId
  );
  await saveFallbackSystemData(current);
  return current.rules;
}

async function checkDuplicateMembershipOnServer(input: {
  id?: string;
  customer_id: string;
  phone?: string;
  memberships: MembershipRecord[];
}): Promise<MembershipRecord | null> {
  if (!Array.isArray(input.memberships) || input.memberships.length === 0) {
    return null;
  }

  let customerRows: Array<{ id: string; phone: string }> = [];
  if (isSupabaseConfigured() && supabase) {
    try {
      // Collect existing member customer_ids + target customer_id + matching phone rows
      const memberCustomerIds = Array.from(
        new Set(input.memberships.map((m) => m.customer_id).concat(input.customer_id))
      ).filter(Boolean);

      if (memberCustomerIds.length > 0) {
        const { data } = await supabase
          .from("customers")
          .select("id, phone")
          .in("id", memberCustomerIds);
        if (Array.isArray(data)) {
          customerRows = data as Array<{ id: string; phone: string }>;
        }
      }

      let cleanPhone = normalizePhoneNumber(input.phone);
      if ((!cleanPhone || cleanPhone.length < 7) && input.customer_id) {
        const matched = customerRows.find((c) => c.id === input.customer_id);
        cleanPhone = normalizePhoneNumber(matched?.phone);
      }

      if (cleanPhone && cleanPhone.length >= 7) {
        const { data: phoneMatches } = await supabase
          .from("customers")
          .select("id, phone")
          .ilike("phone", `%${cleanPhone}%`);
        if (Array.isArray(phoneMatches)) {
          for (const row of phoneMatches as Array<{ id: string; phone: string }>) {
            if (!customerRows.some((c) => c.id === row.id)) {
              customerRows.push(row);
            }
          }
        }
      }
      // Also include any normalized phone cached on fallback membership records
      for (const m of input.memberships) {
        const cachedPhone = (m as any).customer_phone;
        if (m.customer_id && cachedPhone && !customerRows.some((c) => c.id === m.customer_id)) {
          customerRows.push({ id: m.customer_id, phone: cachedPhone });
        }
      }
    } catch {}
  } else {
    for (const m of input.memberships) {
      const cachedPhone = (m as any).customer_phone;
      if (m.customer_id && cachedPhone) {
        customerRows.push({ id: m.customer_id, phone: cachedPhone });
      }
    }
  }

  return findDuplicateMembership(
    { id: input.id, customer_id: input.customer_id, phone: input.phone },
    input.memberships,
    customerRows
  );
}

export async function createOrRenewMembershipStore(input: {
  id?: string;
  customer_id: string;
  phone?: string;
  start_date: string;
  expiry_date: string;
  fee_paid: number;
  member_card_id?: string;
}): Promise<{ membership: MembershipRecord; memberships: MembershipRecord[] }> {
  const currentData = await loadMembershipData();
  const duplicate = await checkDuplicateMembershipOnServer({
    id: input.id,
    customer_id: input.customer_id,
    phone: input.phone,
    memberships: currentData.memberships,
  });

  if (duplicate) {
    throw new DuplicateMembershipError(
      `Only one Salon Membership is allowed per customer/number (Existing Card: ${duplicate.member_card_id}). Use Renew to extend it.`,
      duplicate
    );
  }

  const memberCardId =
    input.member_card_id?.trim() || generateNextMemberCardId(currentData.memberships);

  if (isSupabaseConfigured() && supabase) {
    const row: any = {
      ...(input.id ? { id: input.id } : {}),
      member_card_id: memberCardId,
      customer_id: input.customer_id,
      start_date: input.start_date,
      expiry_date: input.expiry_date,
      fee_paid: Math.max(0, Number(input.fee_paid) || 0),
    };

    const { data, error } = await supabase
      .from("memberships")
      .upsert(row, { onConflict: "id" })
      .select("*")
      .maybeSingle();

    if (error && String(error.code) === "23505") {
      const fresh = await loadMembershipData();
      const existing = fresh.memberships.find((m) => m.customer_id === input.customer_id) || {
        id: input.id || "",
        member_card_id: memberCardId,
        customer_id: input.customer_id,
        start_date: input.start_date,
        expiry_date: input.expiry_date,
        fee_paid: input.fee_paid,
      };
      throw new DuplicateMembershipError(
        `Only one Salon Membership is allowed per customer/number (Existing Card: ${existing.member_card_id}). Use Renew to extend it.`,
        existing
      );
    }

    if (!error && data) {
      const saved: MembershipRecord = {
        id: data.id,
        member_card_id: data.member_card_id,
        customer_id: data.customer_id,
        start_date: String(data.start_date || "").slice(0, 10),
        expiry_date: String(data.expiry_date || "").slice(0, 10),
        fee_paid: Number(data.fee_paid ?? 100),
        created_at: data.created_at,
      };
      const fresh = await loadMembershipData();
      return { membership: saved, memberships: fresh.memberships };
    }
  }

  const fallback = await loadFallbackSystemData();
  const fallbackDup = await checkDuplicateMembershipOnServer({
    id: input.id,
    customer_id: input.customer_id,
    phone: input.phone,
    memberships: fallback.memberships,
  });
  if (fallbackDup) {
    throw new DuplicateMembershipError(
      `Only one Salon Membership is allowed per customer/number (Existing Card: ${fallbackDup.member_card_id}). Use Renew to extend it.`,
      fallbackDup
    );
  }

  const normalizedInputPhone = normalizePhoneNumber(input.phone);
  const saved: MembershipRecord & { customer_phone?: string } = {
    id: input.id || crypto.randomUUID(),
    member_card_id:
      input.member_card_id?.trim() || generateNextMemberCardId(fallback.memberships),
    customer_id: input.customer_id,
    ...(normalizedInputPhone ? { customer_phone: normalizedInputPhone } : {}),
    start_date: input.start_date,
    expiry_date: input.expiry_date,
    fee_paid: Math.max(0, Number(input.fee_paid) || 0),
    created_at: new Date().toISOString(),
  };

  const idx = fallback.memberships.findIndex((m) => m.id === saved.id);
  if (idx >= 0) {
    fallback.memberships[idx] = { ...fallback.memberships[idx], ...saved };
  } else {
    fallback.memberships.unshift(saved);
  }
  await saveFallbackSystemData(fallback);
  return { membership: saved, memberships: fallback.memberships };
}

export async function deleteMembershipStore(membershipId: string): Promise<MembershipRecord[]> {
  if (isSupabaseConfigured() && supabase) {
    const { error } = await supabase.from("memberships").delete().eq("id", membershipId);
    if (!error) {
      const fresh = await loadMembershipData();
      return fresh.memberships;
    }
  }

  const fallback = await loadFallbackSystemData();
  fallback.memberships = fallback.memberships.filter((m) => m.id !== membershipId);
  await saveFallbackSystemData(fallback);
  return fallback.memberships;
}
