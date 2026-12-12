import { describe, it, expect } from "vitest";
import {
  buildCustomerClientLookup,
  calculateVisitRetentionAnalytics,
  matchesInvoiceClientSegment,
} from "@/lib/calculations";
import { Customer, Invoice } from "@/types";

const makeCustomer = (overrides: Partial<Customer>): Customer => ({
  id: "c1",
  name: "Client",
  phone: "9876543210",
  gender: "female",
  total_visits: 1,
  total_spent: 500,
  ...overrides,
});

const makeInvoice = (overrides: Partial<Invoice>): Invoice => ({
  id: "inv1",
  invoice_number: "BZ-001",
  customer_name: "Client",
  customer_phone: "9876543210",
  subtotal: 1000,
  discount_amount: 0,
  discount_type: "flat",
  discount_value: 0,
  tax_amount: 0,
  tax_rate: 0,
  grand_total: 1000,
  payment_mode: "upi",
  status: "paid",
  created_at: "2026-12-10T10:00:00.000Z",
  items: [],
  ...overrides,
});

describe("Executive Analytics Retention & Segment Filters", () => {
  const customers: Customer[] = [
    makeCustomer({ id: "c-f1", phone: "9999900001", gender: "female", total_visits: 1 }),
    makeCustomer({ id: "c-f2", phone: "9999900002", gender: "female", total_visits: 3 }),
    makeCustomer({ id: "c-m2", phone: "8888800003", gender: "male", total_visits: 5 }),
    makeCustomer({ id: "c-0", phone: "7777700004", gender: "male", total_visits: 0 }),
  ];

  const invoices: Invoice[] = [
    makeInvoice({ id: "inv-1", customer_id: "c-f1", customer_phone: "9999900001", grand_total: 600 }),
    makeInvoice({ id: "inv-2", customer_id: "c-f2", customer_phone: "9999900002", grand_total: 1400 }),
    makeInvoice({ id: "inv-3", customer_id: "c-m2", customer_phone: "8888800003", grand_total: 2000 }),
    makeInvoice({ id: "inv-void", customer_id: "c-m2", status: "void", grand_total: 5000 }),
  ];

  it("filters invoices by gender and visit count segment using CRM customer profiles", () => {
    const lookup = buildCustomerClientLookup(customers, invoices);

    const femaleRepeat = invoices.filter(
      (inv) =>
        inv.status !== "void" &&
        matchesInvoiceClientSegment(inv, lookup, { genderFilter: "female", visitFilter: "2+" })
    );
    expect(femaleRepeat.map((i) => i.id)).toEqual(["inv-2"]);

    const vipMale = invoices.filter(
      (inv) =>
        inv.status !== "void" &&
        matchesInvoiceClientSegment(inv, lookup, { genderFilter: "male", visitFilter: "5+" })
    );
    expect(vipMale.map((i) => i.id)).toEqual(["inv-3"]);

    const customThreePlus = invoices.filter(
      (inv) =>
        inv.status !== "void" &&
        matchesInvoiceClientSegment(inv, lookup, { genderFilter: "all", visitFilter: "custom", customMinVisits: 3 })
    );
    expect(customThreePlus.map((i) => i.id)).toEqual(["inv-2", "inv-3"]);
  });

  it("computes CRM repeat rates, gender repeat split, and period revenue by visit tier", () => {
    const retention = calculateVisitRetentionAnalytics(invoices, customers);

    expect(retention.crmTotalCustomers).toBe(4);
    expect(retention.crmVisitedCustomers).toBe(3);
    expect(retention.crmRepeatCustomers).toBe(2);
    expect(retention.crmRetentionRate).toBeCloseTo((2 / 3) * 100);
    expect(retention.crmRepeatFemale).toBe(1);
    expect(retention.crmRepeatMale).toBe(1);

    expect(retention.periodClientsServed).toBe(3);
    expect(retention.periodRepeatClients).toBe(2);
    expect(retention.periodRepeatRevenue).toBe(3400);
    expect(retention.periodRepeatRevenueShare).toBeCloseTo((3400 / 4000) * 100);

    const tier1 = retention.tiers.find((t) => t.tier === "1")!;
    const tier34 = retention.tiers.find((t) => t.tier === "3-4")!;
    const tier5 = retention.tiers.find((t) => t.tier === "5+")!;
    const tier0 = retention.tiers.find((t) => t.tier === "0")!;

    expect(tier1.crmClientCount).toBe(1);
    expect(tier1.periodRevenue).toBe(600);
    expect(tier34.crmClientCount).toBe(1);
    expect(tier34.periodRevenue).toBe(1400);
    expect(tier5.crmClientCount).toBe(1);
    expect(tier5.periodRevenue).toBe(2000);
    expect(tier0.crmClientCount).toBe(1);
    expect(tier0.periodRevenue).toBe(0);
  });
});
