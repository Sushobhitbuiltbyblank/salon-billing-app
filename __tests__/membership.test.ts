import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";

vi.mock("@/lib/supabaseClient", () => ({
  isSupabaseConfigured: () => false,
  supabase: {
    from: () => ({
      select: () => ({ data: null, error: { code: "PGRST205", message: "Could not find the table" } }),
    }),
  },
}));

import {
  SALON_MEMBERSHIP_ITEM_ID,
  calculateMemberRatePreview,
  computeExpiryDate,
  findCustomerMembership,
  formatMembershipDate,
  generateNextMemberCardId,
  getMembershipStatus,
  seedDefaultMembershipRules,
} from "@/lib/membershipUtils";
import { Storage, DEFAULT_CATALOG, initStorage } from "@/lib/storage";
import { formatMembershipWhatsAppMessage, getMembershipWhatsAppUrl } from "@/lib/whatsapp.js";
import { GET, POST } from "@/app/api/memberships/route";
import { CatalogItem, Customer, MembershipRecord } from "@/types";

const LOCAL_TEST_FILE = path.join(process.cwd(), "data", "memberships_data.json");
const TMP_TEST_FILE = path.join(os.tmpdir(), "belezia_spin_data", "memberships_data.json");

function createLocalStorageMock() {
  let store: Record<string, string> = {};
  return {
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem(key: string, value: string) {
      store[key] = String(value);
    },
    removeItem(key: string) {
      delete store[key];
    },
    clear() {
      store = {};
    },
  };
}

describe("Membership Module Utilities & Catalog", () => {
  beforeEach(() => {
    (globalThis as any).localStorage = createLocalStorageMock();
  });

  it("generates sequential BLZ-XXXX member card IDs", () => {
    expect(generateNextMemberCardId([])).toBe("BLZ-0001");
    expect(
      generateNextMemberCardId([
        { member_card_id: "BLZ-0001" },
        { member_card_id: "BLZ-0004" },
        { member_card_id: "BLZ-0002" },
      ])
    ).toBe("BLZ-0005");
  });

  it("computes expiry dates and formats dates as DD MMM YYYY", () => {
    expect(computeExpiryDate("2026-12-10", 365)).toBe("2027-12-10");
    expect(formatMembershipDate("2027-12-10")).toBe("10 Dec 2027");
  });

  it("evaluates active, expired, and none membership status accurately", () => {
    const activeRecord: MembershipRecord = {
      id: "m-1",
      member_card_id: "BLZ-0001",
      customer_id: "cust-1",
      start_date: "2026-01-01",
      expiry_date: "2027-01-01",
      fee_paid: 100,
    };
    const expiredRecord: MembershipRecord = {
      ...activeRecord,
      id: "m-2",
      member_card_id: "BLZ-0002",
      expiry_date: "2026-06-01",
    };

    expect(getMembershipStatus(activeRecord, "2026-12-10")).toEqual({
      status: "active",
      membership: activeRecord,
      isActive: true,
    });
    expect(getMembershipStatus(expiredRecord, "2026-12-10")).toEqual({
      status: "expired",
      membership: expiredRecord,
      isActive: false,
    });
    expect(getMembershipStatus(null, "2026-12-10")).toEqual({
      status: "none",
      membership: null,
      isActive: false,
    });
  });

  it("matches customer membership by customer_id or normalized phone", () => {
    const customers: Customer[] = [
      { id: "c-1", name: "Riya", phone: "9876543210", total_visits: 1, total_spent: 200, created_at: "2026-01-01" },
      { id: "c-2", name: "Riya Alt", phone: "+91 98765 43210", total_visits: 2, total_spent: 400, created_at: "2026-02-01" },
    ];
    const memberships: MembershipRecord[] = [
      {
        id: "m-1",
        member_card_id: "BLZ-0001",
        customer_id: "c-1",
        start_date: "2026-01-01",
        expiry_date: "2027-01-01",
        fee_paid: 100,
      },
    ];

    expect(findCustomerMembership(customers[1], memberships, customers)?.member_card_id).toBe("BLZ-0001");
  });

  it("seeds default member rate chart rules for Cutting, Shave, Facial, Clean up, De-tan", () => {
    const sampleCatalog: CatalogItem[] = [
      { id: "s1", category_id: "c1", name: "Hair Cut", price: 200, type: "service", is_active: true },
      { id: "s2", category_id: "c1", name: "Shave", price: 80, type: "service", is_active: true },
      { id: "s3", category_id: "c2", name: "Gold Facial", price: 1200, type: "service", is_active: true },
      { id: "s4", category_id: "c2", name: "Clean up", price: 600, type: "service", is_active: true },
      { id: "s5", category_id: "c2", name: "De-tan Pack", price: 500, type: "service", is_active: true },
    ];

    const rules = seedDefaultMembershipRules(sampleCatalog, 5);
    expect(rules).toHaveLength(5);

    const cutRule = rules.find((r) => r.service_id === "s1")!;
    const shaveRule = rules.find((r) => r.service_id === "s2")!;
    const facialRule = rules.find((r) => r.service_id === "s3")!;

    expect(calculateMemberRatePreview(200, cutRule)).toBe(160);
    expect(calculateMemberRatePreview(80, shaveRule)).toBe(80);
    expect(calculateMemberRatePreview(1200, facialRule)).toBe(1140);
  });

  it("includes billable Salon Membership product (₹100) in default catalog & Storage init", () => {
    const defaultItem = DEFAULT_CATALOG.find((c) => c.id === SALON_MEMBERSHIP_ITEM_ID);
    expect(defaultItem).toBeDefined();
    expect(defaultItem?.name).toBe("Salon Membership");
    expect(defaultItem?.price).toBe(100);

    initStorage();
    const catalog = Storage.getCatalog();
    expect(catalog.some((c) => c.id === SALON_MEMBERSHIP_ITEM_ID && c.price === 100)).toBe(true);
  });

  it("formats WhatsApp message and click-to-chat URL with Member ID and validity", () => {
    const msg = formatMembershipWhatsAppMessage({
      customerName: "Ananya",
      customerPhone: "9876543210",
      memberCardId: "BLZ-0007",
      startDateFormatted: "10 Dec 2026",
      expiryDateFormatted: "10 Dec 2027",
      feePaid: 100,
    });
    expect(msg).toContain("BLZ-0007");
    expect(msg).toContain("10 Dec 2027");
    expect(msg).toContain("₹100");

    const url = getMembershipWhatsAppUrl({
      customerName: "Ananya",
      customerPhone: "+91 98765 43210",
      memberCardId: "BLZ-0007",
      startDateFormatted: "10 Dec 2026",
      expiryDateFormatted: "10 Dec 2027",
    });
    expect(url.startsWith("https://wa.me/919876543210?text=")).toBe(true);
  });
});

describe("/api/memberships API routes", () => {
  beforeEach(async () => {
    await fs.rm(LOCAL_TEST_FILE, { force: true }).catch(() => {});
    await fs.rm(TMP_TEST_FILE, { force: true }).catch(() => {});
  });

  afterAll(async () => {
    await fs.rm(LOCAL_TEST_FILE, { force: true }).catch(() => {});
    await fs.rm(TMP_TEST_FILE, { force: true }).catch(() => {});
  });

  it("supports GET, settings save, rule upsert/delete, membership allot, and delete", async () => {
    const getRes = await GET();
    const initial = await getRes.json();
    expect(initial.success).toBe(true);
    expect(initial.settings.membership_fee).toBe(100);
    expect(initial.settings.duration_days).toBe(365);

    const saveSettingsReq = new Request("http://localhost/api/memberships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_settings",
        settings: { membership_fee: 150, duration_days: 365, default_discount_percent: 10 },
      }),
    });
    const saveSettingsRes = await (await POST(saveSettingsReq)).json();
    expect(saveSettingsRes.success).toBe(true);
    expect(saveSettingsRes.settings.membership_fee).toBe(150);
    expect(saveSettingsRes.settings.default_discount_percent).toBe(10);

    const allotReq = new Request("http://localhost/api/memberships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "allot_membership",
        membership: {
          customer_id: "cust-test-1",
          start_date: "2026-12-10",
          expiry_date: "2027-12-10",
          fee_paid: 150,
        },
      }),
    });
    const allotRes = await (await POST(allotReq)).json();
    expect(allotRes.success).toBe(true);
    expect(allotRes.membership.member_card_id).toBe("BLZ-0001");
    expect(allotRes.memberships).toHaveLength(1);

    const upsertRuleReq = new Request("http://localhost/api/memberships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_rule",
        rule: {
          service_id: "custom-service-1",
          rule_type: "percentage_off",
          rule_value: 10,
          is_active: true,
        },
      }),
    });
    const upsertRuleRes = await (await POST(upsertRuleReq)).json();
    expect(upsertRuleRes.success).toBe(true);
    expect(upsertRuleRes.rules.some((r: any) => r.service_id === "custom-service-1")).toBe(true);

    const delRuleReq = new Request("http://localhost/api/memberships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_rule", service_id: "custom-service-1" }),
    });
    const delRuleRes = await (await POST(delRuleReq)).json();
    expect(delRuleRes.success).toBe(true);
    expect(delRuleRes.rules.some((r: any) => r.service_id === "custom-service-1")).toBe(false);
  });
});
