import fs from "fs/promises";
import path from "path";
import os from "os";
import {
  SpinClaimRecord,
  WheelInventoryItem,
  DEFAULT_WHEEL_INVENTORY,
  DEFAULT_KANPEKI_INVENTORY,
  SpinBrandConfig,
  BrandPreset,
  DEFAULT_KANPEKI_CONFIG,
} from "@/types/rewards";
import { cleanPhoneNumber } from "@/lib/whatsapp";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";

export const SYSTEM_SPIN_DATA_ID = "00000000-0000-0000-0000-000000000099";
export const SYSTEM_SPIN_NAME = "__SYSTEM_SPIN_DATA__";
export const SYSTEM_SPIN_PHONE = "0000000000";

const LOCAL_DATA_DIR = path.join(process.cwd(), "data");
const TMP_DATA_DIR = path.join(os.tmpdir(), "belezia_spin_data");

const LOCAL_CLAIMS_FILE = path.join(LOCAL_DATA_DIR, "spin_claims.json");
const TMP_CLAIMS_FILE = path.join(TMP_DATA_DIR, "spin_claims.json");

const LOCAL_INVENTORY_FILE = path.join(LOCAL_DATA_DIR, "wheel_inventory.json");
const TMP_INVENTORY_FILE = path.join(TMP_DATA_DIR, "wheel_inventory.json");

const LOCAL_SETTINGS_FILE = path.join(LOCAL_DATA_DIR, "spin_settings.json");
const TMP_SETTINGS_FILE = path.join(TMP_DATA_DIR, "spin_settings.json");

/**
 * Filter out facewash variants and deduplicate inventory items
 */
export function sanitizeWheelInventory(items: WheelInventoryItem[]): WheelInventoryItem[] {
  if (!Array.isArray(items) || items.length === 0) return DEFAULT_WHEEL_INVENTORY;
  const filtered = items.filter((item) => {
    if (!item || !item.id || !item.title?.trim()) return false;
    if (
      item.id === "00000000-0000-0000-0000-000000000202" ||
      item.id === "prize-loreal-facewash" ||
      item.id.includes("facewash")
    ) {
      return false;
    }
    const clean = item.title.toLowerCase().replace(/[\s\-_]/g, "");
    if (clean.includes("facewash") || clean.includes("facecleaner")) {
      return false;
    }
    return true;
  });

  const seen = new Set<string>();
  const deduped: WheelInventoryItem[] = [];
  for (const it of filtered) {
    if (!seen.has(it.id)) {
      seen.add(it.id);
      deduped.push(it);
    }
  }
  return deduped.length > 0 ? deduped : DEFAULT_WHEEL_INVENTORY;
}

/**
 * Sanitize and deduplicate custom brand presets
 */
export function sanitizeCustomBrands(brands: any[]): BrandPreset[] {
  if (!Array.isArray(brands)) return [];
  const seen = new Set<string>();
  const result: BrandPreset[] = [];
  for (const b of brands) {
    if (!b || typeof b !== "object" || !b.id || !b.config?.brandName?.trim()) continue;
    const id = String(b.id).trim();
    if (seen.has(id)) continue;
    seen.add(id);
    const brandName = String(b.config.brandName).trim();
    result.push({
      id,
      name: String(b.name || brandName).trim(),
      isCustom: true,
      config: {
        ...DEFAULT_KANPEKI_CONFIG,
        ...b.config,
        brandName,
        isSpinActive: typeof b.config.isSpinActive === "boolean" ? b.config.isSpinActive : false,
      },
      inventory: sanitizeWheelInventory(Array.isArray(b.inventory) && b.inventory.length > 0 ? b.inventory : DEFAULT_KANPEKI_INVENTORY),
    });
  }
  return result;
}

/**
 * Filter only valid claims with non-empty customer name and phone
 */
export function sanitizeClaims(claims: any[]): SpinClaimRecord[] {
  if (!Array.isArray(claims)) return [];
  const valid = claims.filter(
    (c) =>
      c &&
      typeof c === "object" &&
      Boolean(c.customerName && String(c.customerName).trim()) &&
      Boolean(c.customerPhone && String(c.customerPhone).trim()) &&
      Boolean(c.claimCode && String(c.claimCode).trim())
  );

  const seenPhones = new Set<string>();
  const seenCodes = new Set<string>();
  const seenIds = new Set<string>();
  const deduped: SpinClaimRecord[] = [];

  for (const c of valid) {
    const idKey = String(c.id || "").trim();
    const codeKey = String(c.claimCode || "").trim().toLowerCase();
    const cleanPhone = cleanPhoneNumber(String(c.customerPhone || ""));

    // Anti-duplicate: Enforce single claim per phone number, claimCode, and ID
    if (idKey && seenIds.has(idKey)) continue;
    if (codeKey && seenCodes.has(codeKey)) continue;
    if (cleanPhone && cleanPhone.length === 10 && seenPhones.has(cleanPhone)) continue;

    if (idKey) seenIds.add(idKey);
    if (codeKey) seenCodes.add(codeKey);
    if (cleanPhone && cleanPhone.length === 10) seenPhones.add(cleanPhone);

    deduped.push({
      ...c,
      customerPhone: cleanPhone || c.customerPhone,
      customerName: String(c.customerName).trim(),
    } as SpinClaimRecord);
  }

  return deduped;
}

// Write to disk safely with fallback to /tmp on serverless environments
async function safeWriteJson(primaryPath: string, tmpPath: string, data: any): Promise<void> {
  const jsonStr = JSON.stringify(data, null, 2);
  let written = false;

  try {
    const dir = path.dirname(primaryPath);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(primaryPath, jsonStr, "utf-8");
    written = true;
  } catch {
    // Primary path is read-only on Vercel lambda
  }

  try {
    const tmpDir = path.dirname(tmpPath);
    await fs.mkdir(tmpDir, { recursive: true });
    await fs.writeFile(tmpPath, jsonStr, "utf-8");
    written = true;
  } catch {
    // /tmp write fallback
  }
}

// Read from disk or /tmp safely
async function safeReadJson(primaryPath: string, tmpPath: string): Promise<any | null> {
  // Check /tmp first as it might have latest serverless changes
  try {
    const content = await fs.readFile(tmpPath, "utf-8");
    return JSON.parse(content);
  } catch {}

  try {
    const content = await fs.readFile(primaryPath, "utf-8");
    return JSON.parse(content);
  } catch {}

  return null;
}

/**
 * Load the Supabase System Record notes JSON containing { claims, wheel_inventory, is_spin_active, brand_config }
 */
async function getSupabaseSystemData(): Promise<{
  claims: SpinClaimRecord[];
  wheel_inventory: WheelInventoryItem[];
  is_spin_active: boolean;
  brand_config?: SpinBrandConfig;
  custom_brands: BrandPreset[];
  ok?: boolean;
}> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      claims: [],
      wheel_inventory: [],
      is_spin_active: false,
      brand_config: { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: false },
      custom_brands: [],
      ok: false,
    };
  }

  try {
    const { data, error } = await supabase
      .from("customers")
      .select("id, name, phone, notes")
      .eq("id", SYSTEM_SPIN_DATA_ID)
      .maybeSingle();

    console.log("[SYSTEM_DATA_READ]", { error: error?.message, hasData: Boolean(data), notesLen: data?.notes?.length });

    let sysClaims: SpinClaimRecord[] = [];
    let sysInv: WheelInventoryItem[] = [];
    let isSpinActive = false;
    let brandConfig: SpinBrandConfig = { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: false };
    let customBrands: BrandPreset[] = [];

    if (!error && data?.notes) {
      try {
        const parsed = JSON.parse(data.notes);
        sysClaims = sanitizeClaims(parsed.claims || []);
        sysInv = sanitizeWheelInventory(parsed.wheel_inventory || []);
        customBrands = sanitizeCustomBrands(parsed.custom_brands || []);
        isSpinActive =
          typeof parsed.is_spin_active === "boolean"
            ? parsed.is_spin_active
            : typeof parsed.brand_config?.isSpinActive === "boolean"
            ? parsed.brand_config.isSpinActive
            : false;
        if (parsed.brand_config && typeof parsed.brand_config === "object") {
          brandConfig = { ...DEFAULT_KANPEKI_CONFIG, ...parsed.brand_config, isSpinActive };
          if (brandConfig.eventDate && brandConfig.eventDate.includes("November 28")) {
            brandConfig.eventDate = "Saturday, December 5, 2026";
          }
        } else {
          brandConfig = { ...DEFAULT_KANPEKI_CONFIG, isSpinActive };
        }
      } catch {}
    }

    // Auto-heal / Resilience: Check individual customer records that have spin claims
    // so no claim is ever lost even if concurrent writes or race conditions affected the system row
    try {
      const { data: custWithNotes } = await supabase
        .from("customers")
        .select("id, name, phone, notes")
        .neq("id", SYSTEM_SPIN_DATA_ID)
        .like("notes", "%spin_claim%");

      if (custWithNotes && custWithNotes.length > 0) {
        const phoneMap = new Map<string, SpinClaimRecord>();
        for (const c of sysClaims) {
          if (c.customerPhone) phoneMap.set(c.customerPhone, c);
        }

        let needsResync = false;
        for (const cust of custWithNotes) {
          if (!cust.notes) continue;
          try {
            const parsed = JSON.parse(cust.notes);
            if (parsed.spin_claim && parsed.spin_claim.customerPhone) {
              const phone = cleanPhoneNumber(parsed.spin_claim.customerPhone);
              if (phone && !phoneMap.has(phone)) {
                phoneMap.set(phone, parsed.spin_claim);
                needsResync = true;
              }
            }
          } catch {}
        }

        if (needsResync) {
          sysClaims = sanitizeClaims(Array.from(phoneMap.values()));
          // Re-sync merged claims to system record in background
          saveSupabaseSystemData({ claims: sysClaims }).catch(() => {});
        }
      }
    } catch (mergeErr) {
      console.warn("Error auto-merging customer profile claims:", mergeErr);
    }

    return {
      claims: sysClaims,
      wheel_inventory: sysInv.length > 0 ? sysInv : DEFAULT_KANPEKI_INVENTORY,
      is_spin_active: isSpinActive,
      brand_config: brandConfig,
      custom_brands: customBrands,
      ok: !error,
    };
  } catch (err) {
    console.warn("Error reading Supabase system spin data:", err);
  }

  return {
    claims: [],
    wheel_inventory: [],
    is_spin_active: false,
    brand_config: { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: false },
    custom_brands: [],
    ok: false,
  };
}

/**
 * Save the Supabase System Record notes JSON containing { claims, wheel_inventory, is_spin_active, brand_config, custom_brands }
 */
async function saveSupabaseSystemData(payload: {
  claims?: SpinClaimRecord[];
  wheel_inventory?: WheelInventoryItem[];
  is_spin_active?: boolean;
  brand_config?: SpinBrandConfig;
  custom_brands?: BrandPreset[];
}): Promise<boolean> {
  if (!isSupabaseConfigured() || !supabase) return false;

  try {
    const current = await getSupabaseSystemData();
    const claimsToSave = payload.claims !== undefined ? sanitizeClaims(payload.claims) : current.claims;
    const inventoryToSave =
      payload.wheel_inventory !== undefined
        ? sanitizeWheelInventory(payload.wheel_inventory)
        : current.wheel_inventory;
    const isSpinActiveToSave =
      payload.is_spin_active !== undefined ? payload.is_spin_active : current.is_spin_active;
    const brandConfigToSave: SpinBrandConfig = {
      ...(payload.brand_config !== undefined ? payload.brand_config : (current.brand_config || DEFAULT_KANPEKI_CONFIG)),
      isSpinActive: isSpinActiveToSave,
    };
    const customBrandsToSave =
      payload.custom_brands !== undefined ? sanitizeCustomBrands(payload.custom_brands) : current.custom_brands;

    const notesStr = JSON.stringify({
      claims: claimsToSave,
      wheel_inventory: inventoryToSave,
      is_spin_active: isSpinActiveToSave,
      brand_config: brandConfigToSave,
      custom_brands: customBrandsToSave,
      updated_at: new Date().toISOString(),
    });

    console.log("[SYSTEM_DATA_SAVING]", {
      claimsCount: claimsToSave.length,
      brand: brandConfigToSave.brandName,
      isSpinActive: isSpinActiveToSave,
    });

    const { data: upsertData, error } = await supabase.from("customers").upsert(
      {
        id: SYSTEM_SPIN_DATA_ID,
        name: SYSTEM_SPIN_NAME,
        phone: SYSTEM_SPIN_PHONE,
        notes: notesStr,
      },
      { onConflict: "id" }
    ).select();

    if (error) {
      console.warn("Failed to upsert Supabase system spin data:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Exception saving Supabase system spin data:", err);
    return false;
  }
}

// -------------------------------------------------------------
// PUBLIC METHODS FOR SPIN CLAIMS
// -------------------------------------------------------------

/**
 * Load all spin claims from cloud (Supabase), falling back to disk cache if cloud is unavailable.
 */
export async function loadCloudClaims(): Promise<SpinClaimRecord[]> {
  // 1. Supabase is the central source of truth across all devices
  if (isSupabaseConfigured() && supabase) {
    const systemData = await getSupabaseSystemData();
    // Cache to local disk without unnecessary write-back on read
    safeWriteJson(LOCAL_CLAIMS_FILE, TMP_CLAIMS_FILE, systemData.claims).catch(() => {});
    return systemData.claims;
  }

  // 2. Fallback to local disk only when Supabase is completely unavailable
  const diskData = await safeReadJson(LOCAL_CLAIMS_FILE, TMP_CLAIMS_FILE);
  return sanitizeClaims(Array.isArray(diskData) ? diskData : []);
}

/**
 * Save full list of claims to cloud and cache
 */
export async function saveCloudClaims(claims: SpinClaimRecord[]): Promise<void> {
  const sanitized = sanitizeClaims(claims);
  await saveSupabaseSystemData({ claims: sanitized });
  await safeWriteJson(LOCAL_CLAIMS_FILE, TMP_CLAIMS_FILE, sanitized);
}

/**
 * Add a new claim record:
 * 1. Appends to central Supabase spin registry row
 * 2. Creates/updates customer row in Supabase customers table with their claim
 * 3. Updates local serverless cache
 */
export async function addCloudClaim(newClaim: SpinClaimRecord): Promise<SpinClaimRecord[]> {
  const currentClaims = await loadCloudClaims();
  const cleanPhone = cleanPhoneNumber(newClaim.customerPhone || "");
  const cleanName = (newClaim.customerName || "").trim();

  // Strictly reject duplicate claims for the same phone number
  if (cleanPhone && cleanPhone.length === 10) {
    const existing = currentClaims.find(
      (c) => c.customerPhone && cleanPhoneNumber(c.customerPhone) === cleanPhone
    );
    if (existing) {
      console.warn(`[AntiDuplicate] Rejected duplicate claim for ${cleanPhone}. Existing: ${existing.claimCode}`);
      return currentClaims;
    }
  }

  const updatedClaim: SpinClaimRecord = {
    ...newClaim,
    customerName: cleanName,
    customerPhone: cleanPhone,
    inventoryDeducted: true,
  };

  // Auto-decrement inventory stock for this prize slice
  try {
    const currentInventory = await loadCloudWheelInventory();
    const cleanLabel = (updatedClaim.prizeLabel || "").toLowerCase().trim();
    const matched = currentInventory.find(
      (it) =>
        it.id === updatedClaim.prizeId ||
        it.title.toLowerCase().trim() === cleanLabel ||
        cleanLabel.includes(it.title.toLowerCase().trim())
    );
    if (matched) {
      const prevQty = matched.quantity ?? 0;
      matched.quantity = Math.max(0, prevQty - 1);
      await saveCloudWheelInventory(currentInventory);
      console.log(`[INVENTORY_AUTO_DECREMENT] Prize "${matched.title}": ${prevQty} -> ${matched.quantity}`);
    }
  } catch (invErr) {
    console.warn("Failed to auto-decrement wheel inventory on claim:", invErr);
  }

  const updatedList = [
    updatedClaim,
    ...currentClaims.filter(
      (c) =>
        c.id !== updatedClaim.id &&
        c.claimCode.trim().toLowerCase() !== updatedClaim.claimCode.trim().toLowerCase() &&
        (!cleanPhone || !c.customerPhone || cleanPhoneNumber(c.customerPhone) !== cleanPhone)
    ),
  ];

  // Save to central cloud registry and disk cache
  await saveCloudClaims(updatedList);

  // Also upsert/attach to customer profile in Supabase customers table
  if (isSupabaseConfigured() && supabase && cleanPhone && cleanPhone.length === 10) {
    try {
      const { data: existingCust } = await supabase
        .from("customers")
        .select("id, name, notes")
        .eq("phone", cleanPhone)
        .maybeSingle();

      let notesObj: any = {};
      if (existingCust?.notes && typeof existingCust.notes === "string" && existingCust.notes.startsWith("{")) {
        try {
          notesObj = JSON.parse(existingCust.notes);
        } catch {}
      }

      const pastClaims: SpinClaimRecord[] = Array.isArray(notesObj.spin_claims) ? notesObj.spin_claims : [];
      const updatedCustClaims = [
        updatedClaim,
        ...pastClaims.filter((c) => c.claimCode !== updatedClaim.claimCode),
      ];

      notesObj.spin_claim = updatedClaim;
      notesObj.spin_claims = updatedCustClaims;
      notesObj.updated_at = new Date().toISOString();

      await supabase.from("customers").upsert(
        {
          id: existingCust?.id || undefined,
          name: existingCust?.name || cleanName || `Guest (${cleanPhone})`,
          phone: cleanPhone,
          notes: JSON.stringify(notesObj),
          last_visit: new Date().toISOString(),
        },
        { onConflict: "phone" }
      );
    } catch (err) {
      console.warn("Failed to attach spin claim to customer row in Supabase:", err);
    }
  }

  // Also insert into spin_logs table for audit trail
  if (isSupabaseConfigured() && supabase) {
    try {
      await supabase.from("spin_logs").upsert(
        {
          id: updatedClaim.id,
          offer_token: updatedClaim.claimCode,
          customer_name: updatedClaim.customerName || "Valued Guest",
          phone_number: cleanPhone || "",
          won_item: updatedClaim.prizeLabel,
          prize_id: updatedClaim.prizeId,
          is_redeemed: true,
          redeemed_at: updatedClaim.createdAt || new Date().toISOString(),
          created_at: updatedClaim.createdAt || new Date().toISOString(),
        },
        { onConflict: "id" }
      );
    } catch {}
  }

  return updatedList;
}

/**
 * Update an existing claim record:
 * Updates customer name, phone number, prize, or code in central registry and customer profile.
 */
export async function updateCloudClaim(
  claimId: string,
  updatedData: Partial<SpinClaimRecord>
): Promise<SpinClaimRecord | null> {
  const currentClaims = await loadCloudClaims();
  const index = currentClaims.findIndex(
    (c) => c.id === claimId || (c.claimCode && c.claimCode.toLowerCase() === claimId.toLowerCase())
  );

  if (index === -1) {
    return null;
  }

  const existing = currentClaims[index];
  const oldPhone = cleanPhoneNumber(existing.customerPhone || "");
  const newPhone =
    updatedData.customerPhone !== undefined
      ? cleanPhoneNumber(updatedData.customerPhone)
      : oldPhone;
  const newName =
    updatedData.customerName !== undefined
      ? updatedData.customerName.trim()
      : existing.customerName;
  const newPrizeLabel =
    updatedData.prizeLabel !== undefined
      ? updatedData.prizeLabel.trim()
      : existing.prizeLabel;
  const newPrizeId = updatedData.prizeId || existing.prizeId;
  const newPrizeType = updatedData.prizeType || existing.prizeType;
  const newClaimCode =
    updatedData.claimCode !== undefined
      ? updatedData.claimCode.trim()
      : existing.claimCode;

  // Check if new phone number conflicts with another customer's claim
  if (newPhone && newPhone !== oldPhone && newPhone.length === 10) {
    const conflict = currentClaims.find(
      (c) => c.id !== existing.id && c.customerPhone && cleanPhoneNumber(c.customerPhone) === newPhone
    );
    if (conflict) {
      throw new Error(`Phone number ${newPhone} is already linked to another offer (${conflict.claimCode})`);
    }
  }

  const updatedClaim: SpinClaimRecord = {
    ...existing,
    customerName: newName,
    customerPhone: newPhone || existing.customerPhone,
    prizeLabel: newPrizeLabel,
    prizeId: newPrizeId,
    prizeType: newPrizeType,
    claimCode: newClaimCode,
  };

  const updatedList = [...currentClaims];
  updatedList[index] = updatedClaim;

  // 1. Save updated list to central cloud registry
  await saveCloudClaims(updatedList);

  // 2. Sync to Supabase customers table
  if (isSupabaseConfigured() && supabase) {
    // If phone number changed, clean old customer profile
    if (oldPhone && newPhone && oldPhone !== newPhone) {
      try {
        const { data: oldCust } = await supabase
          .from("customers")
          .select("id, notes")
          .eq("phone", oldPhone)
          .maybeSingle();

        if (oldCust?.notes) {
          const parsed = JSON.parse(oldCust.notes);
          delete parsed.spin_claim;
          delete parsed.spin_claims;
          await supabase
            .from("customers")
            .update({ notes: JSON.stringify(parsed) })
            .eq("id", oldCust.id);
        }
      } catch {}
    }

    // Attach to new customer profile
    if (newPhone && newPhone.length === 10) {
      try {
        const { data: existingCust } = await supabase
          .from("customers")
          .select("id, name, notes")
          .eq("phone", newPhone)
          .maybeSingle();

        let notesObj: any = {};
        if (existingCust?.notes && typeof existingCust.notes === "string" && existingCust.notes.startsWith("{")) {
          try {
            notesObj = JSON.parse(existingCust.notes);
          } catch {}
        }

        const pastClaims: SpinClaimRecord[] = Array.isArray(notesObj.spin_claims) ? notesObj.spin_claims : [];
        const updatedCustClaims = [
          updatedClaim,
          ...pastClaims.filter((c) => c.id !== updatedClaim.id && c.claimCode !== updatedClaim.claimCode),
        ];

        notesObj.spin_claim = updatedClaim;
        notesObj.spin_claims = updatedCustClaims;
        notesObj.updated_at = new Date().toISOString();

        await supabase.from("customers").upsert(
          {
            id: existingCust?.id || undefined,
            name: existingCust?.name || newName || `Guest (${newPhone})`,
            phone: newPhone,
            notes: JSON.stringify(notesObj),
            last_visit: new Date().toISOString(),
          },
          { onConflict: "phone" }
        );
      } catch (err) {
        console.warn("Failed to update customer row in Supabase:", err);
      }
    }
  }

  return updatedClaim;
}

/**
 * Delete a claim by ID, claim code, phone number, or clear all claims
 */
export async function deleteCloudClaim(options: {
  id?: string | null;
  code?: string | null;
  phone?: string | null;
  clearAll?: boolean;
}): Promise<SpinClaimRecord[]> {
  if (options.clearAll) {
    // 1. Clear spin_claim from all customer profiles in Supabase first so auto-heal does not resurrect them
    if (isSupabaseConfigured() && supabase) {
      try {
        const { data: custs } = await supabase
          .from("customers")
          .select("id, notes")
          .ilike("notes", "%spin_claim%");

        if (custs && custs.length > 0) {
          for (const cust of custs) {
            if (cust.id === SYSTEM_SPIN_DATA_ID) continue;
            try {
              const parsed = JSON.parse(cust.notes);
              delete parsed.spin_claim;
              delete parsed.spin_claims;
              parsed.updated_at = new Date().toISOString();
              await supabase
                .from("customers")
                .update({ notes: JSON.stringify(parsed) })
                .eq("id", cust.id);
            } catch {}
          }
        }
      } catch (err) {
        console.warn("Error cleaning customer spin claims on clearAll:", err);
      }

      // Also purge from spin_logs audit table if present
      try {
        await supabase.from("spin_logs").delete().neq("id", "00000000-0000-0000-0000-000000000000");
      } catch {}
    }

    // 2. Clear central system row and local disk cache
    await saveCloudClaims([]);

    return [];
  }

  const current = await loadCloudClaims();
  const cleanPhone = options.phone ? cleanPhoneNumber(options.phone) : null;
  const cleanCode = options.code ? options.code.trim().toLowerCase() : null;

  let phoneToClean = cleanPhone;
  let deletedClaim: SpinClaimRecord | null = null;

  const filtered = current.filter((c) => {
    const matchesId = Boolean(options.id && c.id === options.id);
    const matchesCode = Boolean(cleanCode && c.claimCode.trim().toLowerCase() === cleanCode);
    const matchesPhone = Boolean(cleanPhone && c.customerPhone && cleanPhoneNumber(c.customerPhone) === cleanPhone);

    if (matchesId || matchesCode || matchesPhone) {
      if (!phoneToClean && c.customerPhone) {
        phoneToClean = cleanPhoneNumber(c.customerPhone);
      }
      deletedClaim = c;
      return false; // remove from list
    }
    return true;
  });

  await saveCloudClaims(filtered);

  // Restore inventory stock if deleted claim was deducted
  if (deletedClaim && (deletedClaim as SpinClaimRecord).inventoryDeducted) {
    try {
      const currentInventory = await loadCloudWheelInventory();
      const cleanLabel = ((deletedClaim as SpinClaimRecord).prizeLabel || "").toLowerCase().trim();
      const matched = currentInventory.find(
        (it) =>
          it.id === (deletedClaim as SpinClaimRecord).prizeId ||
          it.title.toLowerCase().trim() === cleanLabel ||
          cleanLabel.includes(it.title.toLowerCase().trim())
      );
      if (matched) {
        matched.quantity = (matched.quantity ?? 0) + 1;
        await saveCloudWheelInventory(currentInventory);
        console.log(`[INVENTORY_RESTORE] "${matched.title}": restored to ${matched.quantity}`);
      }
    } catch (restoreErr) {
      console.warn("Failed to restore inventory on claim delete:", restoreErr);
    }
  }

  // If deleting for a customer with phone, also remove spin_claim from their customer profile
  if (isSupabaseConfigured() && supabase && phoneToClean) {
    try {
      const { data: cust } = await supabase
        .from("customers")
        .select("id, notes")
        .eq("phone", phoneToClean)
        .maybeSingle();

      if (cust?.notes && cust.notes.startsWith("{")) {
        try {
          const parsed = JSON.parse(cust.notes);
          delete parsed.spin_claim;
          delete parsed.spin_claims;
          await supabase
            .from("customers")
            .update({ notes: JSON.stringify(parsed) })
            .eq("id", cust.id);
        } catch {}
      }
    } catch {}
  }

  // Also purge from spin_logs table in Supabase if present
  if (isSupabaseConfigured() && supabase) {
    try {
      if (options.id) await supabase.from("spin_logs").delete().eq("id", options.id);
      if (cleanCode) await supabase.from("spin_logs").delete().ilike("offer_token", cleanCode);
      if (phoneToClean) await supabase.from("spin_logs").delete().ilike("phone_number", `%${phoneToClean}%`);
    } catch {}
  }

  return filtered;
}

// -------------------------------------------------------------
// PUBLIC METHODS FOR WHEEL INVENTORY
// -------------------------------------------------------------

/**
 * Load wheel pool stock inventory from cloud, falling back to disk cache or default inventory
 */
export async function loadCloudWheelInventory(): Promise<WheelInventoryItem[]> {
  if (isSupabaseConfigured() && supabase) {
    const systemData = await getSupabaseSystemData();
    if (systemData.wheel_inventory && systemData.wheel_inventory.length > 0) {
      safeWriteJson(LOCAL_INVENTORY_FILE, TMP_INVENTORY_FILE, systemData.wheel_inventory).catch(() => {});
      return systemData.wheel_inventory;
    }
  }

  const diskData = await safeReadJson(LOCAL_INVENTORY_FILE, TMP_INVENTORY_FILE);
  if (Array.isArray(diskData) && diskData.length > 0) {
    return sanitizeWheelInventory(diskData);
  }

  const initial = sanitizeWheelInventory(DEFAULT_KANPEKI_INVENTORY);
  if (isSupabaseConfigured()) {
    saveSupabaseSystemData({ wheel_inventory: initial }).catch(() => {});
  }
  safeWriteJson(LOCAL_INVENTORY_FILE, TMP_INVENTORY_FILE, initial).catch(() => {});
  return initial;
}

/**
 * Save wheel pool stock inventory to cloud and local cache
 */
export async function saveCloudWheelInventory(items: WheelInventoryItem[]): Promise<WheelInventoryItem[]> {
  const sanitized = sanitizeWheelInventory(items);
  await saveSupabaseSystemData({ wheel_inventory: sanitized });
  await safeWriteJson(LOCAL_INVENTORY_FILE, TMP_INVENTORY_FILE, sanitized);
  return sanitized;
}

/**
 * Load whether the Spin The Wheel game is actively enabled or in Event Concluded mode,
 * and current brand & campaign configuration.
 * Always reads from Supabase (central source of truth) first to avoid stale per-instance /tmp caches.
 */
export async function loadCloudSpinSettings(): Promise<{
  is_spin_active: boolean;
  brand_config: SpinBrandConfig;
  custom_brands: BrandPreset[];
}> {
  // 1. Supabase is the central source of truth across all devices and serverless instances
  if (isSupabaseConfigured() && supabase) {
    const sys = await getSupabaseSystemData();
    if (sys.ok) {
      const isSpinActive = Boolean(sys.is_spin_active);
      const brandConfig: SpinBrandConfig = {
        ...(sys.brand_config || DEFAULT_KANPEKI_CONFIG),
        isSpinActive,
      };
      if (brandConfig.eventDate && (brandConfig.eventDate.includes("November 28") || brandConfig.eventDate.includes("October 31"))) {
        brandConfig.eventDate = "Saturday, December 5, 2026";
      }
      const customBrands = sanitizeCustomBrands(sys.custom_brands || []);
      safeWriteJson(LOCAL_SETTINGS_FILE, TMP_SETTINGS_FILE, {
        is_spin_active: isSpinActive,
        brand_config: brandConfig,
        custom_brands: customBrands,
        updated_at: new Date().toISOString(),
      }).catch(() => {});
      return {
        is_spin_active: isSpinActive,
        brand_config: brandConfig,
        custom_brands: customBrands,
      };
    }
  }

  // 2. Fallback to disk / tmp only when Supabase is unavailable or errored
  const disk = await safeReadJson(LOCAL_SETTINGS_FILE, TMP_SETTINGS_FILE);
  if (disk && typeof disk.is_spin_active === "boolean") {
    const isSpinActive = Boolean(disk.is_spin_active);
    const brandConfig: SpinBrandConfig = {
      ...(disk.brand_config || DEFAULT_KANPEKI_CONFIG),
      isSpinActive,
    };
    if (brandConfig.eventDate && (brandConfig.eventDate.includes("November 28") || brandConfig.eventDate.includes("October 31"))) {
      brandConfig.eventDate = "Saturday, December 5, 2026";
    }
    return {
      is_spin_active: isSpinActive,
      brand_config: brandConfig,
      custom_brands: sanitizeCustomBrands(disk.custom_brands || []),
    };
  }

  return {
    is_spin_active: false,
    brand_config: { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: false },
    custom_brands: [],
  };
}

/**
 * Save whether the Spin The Wheel game is actively enabled or in Event Concluded mode,
 * and save brand & campaign configuration
 */
export async function saveCloudSpinSettings(settings: {
  is_spin_active?: boolean;
  brand_config?: SpinBrandConfig;
  custom_brands?: BrandPreset[];
}): Promise<boolean> {
  const current = await loadCloudSpinSettings();
  const nextIsActive =
    settings.is_spin_active !== undefined
      ? settings.is_spin_active
      : settings.brand_config?.isSpinActive !== undefined
      ? settings.brand_config.isSpinActive
      : current.is_spin_active;
  const nextBrand: SpinBrandConfig = {
    ...(settings.brand_config || current.brand_config || DEFAULT_KANPEKI_CONFIG),
    isSpinActive: nextIsActive,
  };
  if (nextBrand.eventDate && nextBrand.eventDate.includes("November 28")) {
    nextBrand.eventDate = "Saturday, December 5, 2026";
  }
  const nextCustomBrands =
    settings.custom_brands !== undefined ? sanitizeCustomBrands(settings.custom_brands) : current.custom_brands;

  const combined = {
    is_spin_active: nextIsActive,
    brand_config: nextBrand,
    custom_brands: nextCustomBrands,
    updated_at: new Date().toISOString(),
  };

  await safeWriteJson(LOCAL_SETTINGS_FILE, TMP_SETTINGS_FILE, combined);
  return await saveSupabaseSystemData({
    is_spin_active: nextIsActive,
    brand_config: nextBrand,
    custom_brands: nextCustomBrands,
  });
}

/**
 * Upsert a custom brand preset in cloud storage and local cache
 */
export async function saveCloudCustomBrand(brand: BrandPreset): Promise<BrandPreset[]> {
  const current = await loadCloudSpinSettings();
  const sanitizedList = sanitizeCustomBrands([brand]);
  if (sanitizedList.length === 0) return current.custom_brands;
  const target = sanitizedList[0];

  const idx = current.custom_brands.findIndex((b) => b.id === target.id);
  const nextBrands = [...current.custom_brands];
  if (idx >= 0) {
    nextBrands[idx] = target;
  } else {
    nextBrands.push(target);
  }

  await saveCloudSpinSettings({ custom_brands: nextBrands });
  return nextBrands;
}

/**
 * Delete a custom brand preset by ID from cloud storage and local cache
 */
export async function deleteCloudCustomBrand(brandId: string): Promise<BrandPreset[]> {
  const current = await loadCloudSpinSettings();
  const nextBrands = current.custom_brands.filter((b) => b.id !== brandId);
  await saveCloudSpinSettings({ custom_brands: nextBrands });
  return nextBrands;
}

/**
 * Directly decrement stock quantity for a prize slice by ID or Title
 */
export async function decrementCloudWheelInventory(
  itemIdOrTitle: string
): Promise<WheelInventoryItem | null> {
  const current = await loadCloudWheelInventory();
  const cleanTarget = itemIdOrTitle.toLowerCase().trim();
  const matched = current.find(
    (it) =>
      it.id === itemIdOrTitle ||
      it.title.toLowerCase().trim() === cleanTarget ||
      cleanTarget.includes(it.title.toLowerCase().trim())
  );
  if (!matched) return null;
  matched.quantity = Math.max(0, (matched.quantity ?? 0) - 1);
  await saveCloudWheelInventory(current);
  return matched;
}
