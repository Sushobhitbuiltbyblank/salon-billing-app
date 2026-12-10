import { describe, it, expect, beforeEach } from "vitest";
import { Storage } from "@/lib/storage";
import { getQuarterWindowStart } from "@/lib/supabaseSync";
import { Invoice } from "@/types";

class LocalStorageMock {
  private store: Record<string, string> = {};

  getItem(key: string): string | null {
    return this.store[key] || null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = value.toString();
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }
}

const mockStorage = new LocalStorageMock();
global.localStorage = mockStorage as any;
(global as any).window = { localStorage: mockStorage };

const makeInvoice = (id: string, createdAt: string): Invoice => ({
  id,
  invoice_number: `BZ-${id}`,
  customer_name: "Test Client",
  customer_phone: "9876543210",
  subtotal: 500,
  discount_amount: 0,
  discount_type: "flat",
  discount_value: 0,
  tax_amount: 0,
  tax_rate: 0,
  grand_total: 500,
  payment_mode: "upi",
  status: "paid",
  created_at: createdAt,
  items: [],
});

describe("1-Quarter Window Sync & Storage Pruning", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("getQuarterWindowStart covers full current calendar quarter late in quarter", () => {
    const dec10 = new Date(2026, 11, 10, 14, 0, 0); // Dec 10, 2026
    const start = getQuarterWindowStart(dec10);
    // 90 days before Dec 10 is Sep 11, which is earlier than Oct 1
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(8); // September
    expect(start.getDate()).toBe(11);
  });

  it("getQuarterWindowStart covers 90 days even on the first week of a quarter", () => {
    const jan5 = new Date(2026, 0, 5, 10, 0, 0); // Jan 5, 2026
    const start = getQuarterWindowStart(jan5);
    expect(start.getFullYear()).toBe(2025);
    expect(start.getTime()).toBeLessThan(new Date(2025, 11, 1).getTime());
  });

  it("getQuarterWindowStart matches calendar quarter start when >= 90 days into Q3/Q4", () => {
    const sep30 = new Date(2026, 8, 30, 10, 0, 0); // Sep 30, 2026 (Q3: Jul 1 = 91 days ago)
    const start = getQuarterWindowStart(sep30);
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(6); // July 1
    expect(start.getDate()).toBe(1);
  });

  it("mergeInvoices prunes synced pre-quarter local invoices when windowStartIso is given while keeping pending offline bills", () => {
    const windowStartIso = "2026-09-11T00:00:00.000Z";

    const oldSynced = makeInvoice("old-synced", "2026-06-01T10:00:00.000Z");
    const oldPending = makeInvoice("old-pending", "2026-06-02T10:00:00.000Z");
    const recentCloud = makeInvoice("recent-cloud", "2026-12-01T10:00:00.000Z");

    Storage.savePendingInvoiceSyncQueue([oldPending.id]);

    const merged = Storage.mergeInvoices([oldSynced, oldPending], [recentCloud], {
      windowStartIso,
    });

    expect(merged.some((inv) => inv.id === "recent-cloud")).toBe(true);
    expect(merged.some((inv) => inv.id === "old-pending")).toBe(true);
    expect(merged.some((inv) => inv.id === "old-synced")).toBe(false);
  });
});
