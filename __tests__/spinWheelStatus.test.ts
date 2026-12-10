import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";

const mockSupabaseState = vi.hoisted(() => ({
  configured: true,
  rowNotes: null as string | null,
  readError: null as { message: string } | null,
  lastUpsertedNotes: null as string | null,
}));

vi.mock("@/lib/supabaseClient", () => {
  return {
    isSupabaseConfigured: () => mockSupabaseState.configured,
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (mockSupabaseState.readError) {
                return { data: null, error: mockSupabaseState.readError };
              }
              return {
                data: mockSupabaseState.rowNotes !== null ? { id: "00000000-0000-0000-0000-000000000099", notes: mockSupabaseState.rowNotes } : null,
                error: null,
              };
            },
          }),
          neq: () => ({
            like: async () => ({ data: [], error: null }),
          }),
        }),
        upsert: (row: any) => {
          mockSupabaseState.lastUpsertedNotes = row.notes;
          mockSupabaseState.rowNotes = row.notes;
          return {
            select: async () => ({ data: [row], error: null }),
          };
        },
      }),
    },
  };
});

import { loadCloudSpinSettings, saveCloudSpinSettings } from "@/lib/spinCloudStore";
import { GET as getWheelInventory, POST as postWheelInventory } from "@/app/api/wheel-inventory/route";
import { DEFAULT_KANPEKI_CONFIG, DEFAULT_KANPEKI_INVENTORY, buildOfferPrefixFromBrand, BrandPreset } from "@/types/rewards";

const TMP_SETTINGS_FILE = path.join(os.tmpdir(), "belezia_spin_data", "spin_settings.json");
const TMP_INVENTORY_FILE = path.join(os.tmpdir(), "belezia_spin_data", "wheel_inventory.json");
const LOCAL_SETTINGS_FILE = path.join(process.cwd(), "data", "spin_settings.json");
const LOCAL_INVENTORY_FILE = path.join(process.cwd(), "data", "wheel_inventory.json");

describe("Spin Wheel Active/Concluded Status Consistency", () => {
  let originalLocalSettings: string | null = null;
  let originalLocalInventory: string | null = null;

  beforeAll(async () => {
    try {
      originalLocalSettings = await fs.readFile(LOCAL_SETTINGS_FILE, "utf-8");
    } catch {
      originalLocalSettings = null;
    }
    try {
      originalLocalInventory = await fs.readFile(LOCAL_INVENTORY_FILE, "utf-8");
    } catch {
      originalLocalInventory = null;
    }
  });

  afterAll(async () => {
    if (originalLocalSettings !== null) {
      await fs.writeFile(LOCAL_SETTINGS_FILE, originalLocalSettings, "utf-8");
    }
    if (originalLocalInventory !== null) {
      await fs.writeFile(LOCAL_INVENTORY_FILE, originalLocalInventory, "utf-8");
    }
    try {
      await fs.unlink(TMP_SETTINGS_FILE);
    } catch {}
    try {
      await fs.unlink(TMP_INVENTORY_FILE);
    } catch {}
  });

  beforeEach(async () => {
    mockSupabaseState.configured = true;
    mockSupabaseState.readError = null;
    mockSupabaseState.rowNotes = null;
    mockSupabaseState.lastUpsertedNotes = null;
    try {
      await fs.unlink(TMP_SETTINGS_FILE);
    } catch {}
  });

  it("reads Supabase first and ignores stale /tmp cache saying is_spin_active: true", async () => {
    // Simulate stale /tmp cache on another serverless instance with is_spin_active: true
    await fs.mkdir(path.dirname(TMP_SETTINGS_FILE), { recursive: true });
    await fs.writeFile(
      TMP_SETTINGS_FILE,
      JSON.stringify({
        is_spin_active: true,
        brand_config: { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: true },
      }),
      "utf-8"
    );

    // Supabase has is_spin_active: false (turned off by admin)
    mockSupabaseState.rowNotes = JSON.stringify({
      claims: [],
      wheel_inventory: [],
      is_spin_active: false,
      brand_config: { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: true }, // even if brand_config wasn't updated
    });

    const settings = await loadCloudSpinSettings();
    expect(settings.is_spin_active).toBe(false);
    expect(settings.brand_config.isSpinActive).toBe(false);
  });

  it("defaults to false (Thank You page) when Supabase record is missing or errored", async () => {
    mockSupabaseState.rowNotes = null;
    const emptyRes = await loadCloudSpinSettings();
    expect(emptyRes.is_spin_active).toBe(false);
    expect(emptyRes.brand_config.isSpinActive).toBe(false);

    mockSupabaseState.readError = { message: "Connection timeout" };
    const errRes = await getWheelInventory();
    const errJson = await errRes.json();
    expect(errJson.is_spin_active).toBe(false);
    expect(errJson.brand_config.isSpinActive).toBe(false);
  });

  it("keeps is_spin_active and brand_config.isSpinActive in sync when turned off via API", async () => {
    // Start with active wheel in Supabase
    mockSupabaseState.rowNotes = JSON.stringify({
      claims: [],
      wheel_inventory: [],
      is_spin_active: true,
      brand_config: { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: true },
    });

    // Admin clicks "Turn Off (Show Thank You Page)"
    const req = new Request("http://localhost/api/wheel-inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_spin_active: false }),
    });
    const postRes = await postWheelInventory(req);
    const postJson = await postRes.json();
    expect(postJson.success).toBe(true);
    expect(postJson.is_spin_active).toBe(false);

    // Verify GET returns false for both is_spin_active and brand_config.isSpinActive
    const getRes = await getWheelInventory();
    const getJson = await getRes.json();
    expect(getJson.is_spin_active).toBe(false);
    expect(getJson.brand_config.isSpinActive).toBe(false);
  });

  it("saveCloudSpinSettings syncs brand_config.isSpinActive when toggling status", async () => {
    await saveCloudSpinSettings({ is_spin_active: true });
    let loaded = await loadCloudSpinSettings();
    expect(loaded.is_spin_active).toBe(true);
    expect(loaded.brand_config.isSpinActive).toBe(true);

    await saveCloudSpinSettings({ is_spin_active: false });
    loaded = await loadCloudSpinSettings();
    expect(loaded.is_spin_active).toBe(false);
    expect(loaded.brand_config.isSpinActive).toBe(false);
  });

  it("creates, reads, updates, and deletes custom brand presets via API", async () => {
    expect(buildOfferPrefixFromBrand("Olaplex Pro")).toBe("BZ-OLAPLEXPRO-");
    expect(buildOfferPrefixFromBrand("Schwarzkopf")).toBe("BZ-SCHWARZKOPF-");

    const customBrand: BrandPreset = {
      id: "custom-olaplex-1",
      name: "Olaplex",
      isCustom: true,
      config: {
        ...DEFAULT_KANPEKI_CONFIG,
        brandName: "Olaplex",
        eventName: "Olaplex Bond Repair Day",
        tagline: "Exclusive Bond Repair Consults & Prizes",
        offerPrefix: "BZ-OLAPLEX-",
        isSpinActive: false,
      },
      inventory: DEFAULT_KANPEKI_INVENTORY.map((it, idx) => ({
        ...it,
        id: `custom-olaplex-prize-${idx}`,
        quantity: 30,
      })),
    };

    const createReq = new Request("http://localhost/api/wheel-inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_custom_brand", brand: customBrand }),
    });
    const createRes = await postWheelInventory(createReq);
    const createJson = await createRes.json();
    expect(createJson.success).toBe(true);
    expect(createJson.custom_brands).toHaveLength(1);
    expect(createJson.custom_brands[0].config.brandName).toBe("Olaplex");

    const getRes = await getWheelInventory();
    const getJson = await getRes.json();
    expect(getJson.custom_brands).toHaveLength(1);
    expect(getJson.custom_brands[0].id).toBe("custom-olaplex-1");

    const delReq = new Request("http://localhost/api/wheel-inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_custom_brand", brandId: "custom-olaplex-1" }),
    });
    const delRes = await postWheelInventory(delReq);
    const delJson = await delRes.json();
    expect(delJson.success).toBe(true);
    expect(delJson.custom_brands).toHaveLength(0);
  });
});
