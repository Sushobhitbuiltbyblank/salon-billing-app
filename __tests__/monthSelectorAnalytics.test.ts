import { describe, it, expect } from "vitest";
import {
  formatMonthKey,
  getMonthDayWiseSales,
  getMonthKeyBounds,
  parseMonthKey,
} from "@/lib/salesAnalytics";
import { Invoice } from "@/types";

const makeInvoice = (id: string, createdAt: string, total: number): Invoice => ({
  id,
  invoice_number: `BZ-${id}`,
  customer_name: "Client",
  subtotal: total,
  discount_amount: 0,
  discount_type: "flat",
  discount_value: 0,
  tax_amount: 0,
  tax_rate: 0,
  grand_total: total,
  payment_mode: "upi",
  status: "paid",
  created_at: createdAt,
  items: [],
});

describe("Month Picker Helpers & Historical Month Sales Aggregation", () => {
  it("parses and builds exact bounds for September 2026 and January 2025", () => {
    expect(formatMonthKey(2026, 8)).toBe("2026-09");
    expect(parseMonthKey("2025-01")).toEqual({ year: 2025, month: 0 });

    const sep2026 = getMonthKeyBounds("2026-09");
    expect(sep2026.label).toBe("September 2026");
    expect(sep2026.shortLabel).toBe("Sep 2026");
    expect(new Date(sep2026.startMs).getDate()).toBe(1);
    expect(new Date(sep2026.endMs).getDate()).toBe(30);

    const jan2025 = getMonthKeyBounds("2025-01");
    expect(jan2025.label).toBe("January 2025");
    expect(new Date(jan2025.startMs).getDate()).toBe(1);
    expect(new Date(jan2025.endMs).getDate()).toBe(31);
  });

  it("aggregates historical months accurately without marking past days as future", () => {
    const actualNow = new Date(2026, 11, 12, 18, 0, 0); // Dec 12, 2026
    const invoices: Invoice[] = [
      makeInvoice("jan-1", "2025-01-10T11:00:00", 3100),
      makeInvoice("sep-1", "2026-09-15T14:00:00", 6000),
      makeInvoice("dec-1", "2026-12-10T12:00:00", 2000),
    ];

    const jan2025 = getMonthDayWiseSales(invoices, new Date(2025, 0, 1), "all", actualNow);
    expect(jan2025.dataPoints).toHaveLength(31);
    expect(jan2025.totalSales).toBe(3100);
    expect(jan2025.periodTitle).toBe("January 2025 Daily Sales");
    expect(jan2025.averageSales).toBe(100); // 3100 / 31 days
    expect(jan2025.dataPoints.every((p) => !p.isFuture)).toBe(true);
    expect(jan2025.dataPoints.every((p) => !p.isCurrent)).toBe(true);

    const sep2026 = getMonthDayWiseSales(invoices, new Date(2026, 8, 1), "all", actualNow);
    expect(sep2026.dataPoints).toHaveLength(30);
    expect(sep2026.totalSales).toBe(6000);
    expect(sep2026.periodTitle).toBe("September 2026 Daily Sales");
    expect(sep2026.averageSales).toBe(200); // 6000 / 30 days
    expect(sep2026.dataPoints.every((p) => !p.isFuture)).toBe(true);
  });
});
