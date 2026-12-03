import { describe, it, expect } from "vitest";
import { Customer, Invoice } from "@/types";
import {
  DEFAULT_AUDIENCE_FILTERS,
  buildAudienceProfiles,
  filterAndSortAudience,
} from "@/lib/whatsappAudience";

const mockCustomers: Customer[] = [
  {
    id: "c1",
    name: "Aarav Sharma",
    phone: "+91 98111 11111",
    total_visits: 3,
    total_spent: 3800,
    last_visit: "2026-11-28T12:00:00Z",
  },
  {
    id: "c2",
    name: "Priya Verma",
    phone: "9822222222",
    total_visits: 1,
    total_spent: 1200,
    last_visit: "2026-12-01T15:00:00Z",
  },
  {
    id: "c3",
    name: "Rohan Gupta",
    phone: "9833333333",
    total_visits: 2,
    total_spent: 700,
    last_visit: "2026-10-15T10:00:00Z",
  },
  {
    id: "c4",
    name: "Neha Kapoor",
    phone: "9844444444",
    total_visits: 1,
    total_spent: 450,
    last_visit: "2026-11-30T18:00:00Z",
  },
];

const mockInvoices: Invoice[] = [
  {
    id: "inv1",
    invoice_number: "BZ-101",
    customer_id: "c1",
    customer_name: "Aarav Sharma",
    customer_phone: "9811111111",
    subtotal: 2000,
    discount_amount: 0,
    discount_type: "flat",
    discount_value: 0,
    tax_amount: 0,
    tax_rate: 0,
    grand_total: 2000,
    payment_mode: "upi",
    status: "paid",
    created_at: "2026-11-28T12:00:00Z",
    items: [
      {
        id: "it1",
        item_name: "Facial - Kanpeki - 4-Step",
        item_type: "service",
        quantity: 1,
        unit_price: 2000,
        discount: 0,
        total_price: 2000,
      },
    ],
  },
  {
    id: "inv2",
    invoice_number: "BZ-102",
    customer_id: "c1",
    customer_name: "Aarav Sharma",
    customer_phone: "9811111111",
    subtotal: 1800,
    discount_amount: 0,
    discount_type: "flat",
    discount_value: 0,
    tax_amount: 0,
    tax_rate: 0,
    grand_total: 1800,
    payment_mode: "cash",
    status: "paid",
    created_at: "2026-11-01T12:00:00Z",
    items: [
      {
        id: "it2",
        item_name: "Hair Spa (Loreal)",
        item_type: "service",
        quantity: 1,
        unit_price: 1800,
        discount: 0,
        total_price: 1800,
      },
    ],
  },
  {
    id: "inv3",
    invoice_number: "BZ-103",
    customer_id: "c2",
    customer_name: "Priya Verma",
    customer_phone: "9822222222",
    subtotal: 1200,
    discount_amount: 0,
    discount_type: "flat",
    discount_value: 0,
    tax_amount: 0,
    tax_rate: 0,
    grand_total: 1200,
    payment_mode: "card",
    status: "paid",
    created_at: "2026-12-01T15:00:00Z",
    items: [
      {
        id: "it3",
        item_name: "Bridal Combo Package",
        item_type: "package",
        quantity: 1,
        unit_price: 1200,
        discount: 0,
        total_price: 1200,
        package_services: [
          { service_id: "s1", service_name: "Facial - O3+ - Power Glow Cleanup", price: 1200 },
        ],
      },
    ],
  },
  {
    id: "inv4",
    invoice_number: "BZ-104",
    customer_id: "c3",
    customer_name: "Rohan Gupta",
    customer_phone: "9833333333",
    subtotal: 350,
    discount_amount: 0,
    discount_type: "flat",
    discount_value: 0,
    tax_amount: 0,
    tax_rate: 0,
    grand_total: 350,
    payment_mode: "cash",
    status: "paid",
    created_at: "2026-10-15T10:00:00Z",
    items: [
      {
        id: "it4",
        item_name: "Men Haircut",
        item_type: "service",
        quantity: 1,
        unit_price: 350,
        discount: 0,
        total_price: 350,
      },
    ],
  },
  {
    id: "inv5",
    invoice_number: "BZ-105",
    customer_id: "c4",
    customer_name: "Neha Kapoor",
    customer_phone: "9844444444",
    subtotal: 450,
    discount_amount: 0,
    discount_type: "flat",
    discount_value: 0,
    tax_amount: 0,
    tax_rate: 0,
    grand_total: 450,
    payment_mode: "upi",
    status: "paid",
    created_at: "2026-11-30T18:00:00Z",
    items: [
      {
        id: "it5",
        item_name: "Detan - Ozon",
        item_type: "service",
        quantity: 1,
        unit_price: 450,
        discount: 0,
        total_price: 450,
      },
    ],
  },
  {
    id: "inv_void",
    invoice_number: "BZ-VOID",
    customer_id: "c4",
    customer_name: "Neha Kapoor",
    customer_phone: "9844444444",
    subtotal: 5000,
    discount_amount: 0,
    discount_type: "flat",
    discount_value: 0,
    tax_amount: 0,
    tax_rate: 0,
    grand_total: 5000,
    payment_mode: "upi",
    status: "void",
    created_at: "2026-12-01T18:00:00Z",
    items: [
      {
        id: "it6",
        item_name: "Facial - Gold",
        item_type: "service",
        quantity: 1,
        unit_price: 5000,
        discount: 0,
        total_price: 5000,
      },
    ],
  },
];

describe("WhatsApp Production Audience Filtering & Sorting", () => {
  const profiles = buildAudienceProfiles(mockCustomers, mockInvoices);

  it("enriches customer profiles and excludes void invoices", () => {
    expect(profiles).toHaveLength(4);
    const neha = profiles.find((p) => p.id === "c4");
    expect(neha?.maxBillAmount).toBe(450);
    expect(neha?.didFacial).toBe(false);
    expect(neha?.isNewCustomer).toBe(true);
  });

  it("filters by single bill amount thresholds (400+, 1000+, 1500+)", () => {
    const over400 = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, minBillAmount: 400 },
      "value_desc"
    );
    expect(over400.map((c) => c.id)).toEqual(["c1", "c2", "c4"]);

    const over1000 = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, minBillAmount: 1000 },
      "value_desc"
    );
    expect(over1000.map((c) => c.id)).toEqual(["c1", "c2"]);

    const over1500 = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, minBillAmount: 1500 },
      "value_desc"
    );
    expect(over1500.map((c) => c.id)).toEqual(["c1"]);
  });

  it("filters by customer lifetime value", () => {
    const highValue = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, minCustomerValue: 2500 },
      "value_desc"
    );
    expect(highValue.map((c) => c.id)).toEqual(["c1"]);
  });

  it("identifies customers who did facial previously (direct service or nested package)", () => {
    const facialDone = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, serviceTags: ["facial"] },
      "value_desc"
    );
    expect(facialDone.map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("filters frequent visitors (> 1 time) and new customers (<= 1 time)", () => {
    const frequent = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, visitSegments: ["frequent"] },
      "value_desc"
    );
    expect(frequent.map((c) => c.id)).toEqual(["c1", "c3"]);

    const newCustomers = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, visitSegments: ["new"] },
      "value_desc"
    );
    expect(newCustomers.map((c) => c.id)).toEqual(["c2", "c4"]);
  });

  it("combines multiple filters simultaneously (Bill >= 1000 AND Facial AND Frequent)", () => {
    const combined = filterAndSortAudience(
      profiles,
      {
        ...DEFAULT_AUDIENCE_FILTERS,
        minBillAmount: 1000,
        serviceTags: ["facial"],
        visitSegments: ["frequent"],
      },
      "value_desc"
    );
    expect(combined.map((c) => c.id)).toEqual(["c1"]);
  });

  it("supports sorting by bill, visits, recent visit, and alphabetical name", () => {
    const byRecentDesc = filterAndSortAudience(profiles, DEFAULT_AUDIENCE_FILTERS, "recent_desc");
    expect(byRecentDesc.map((c) => c.id)).toEqual(["c2", "c4", "c1", "c3"]);

    const byName = filterAndSortAudience(profiles, DEFAULT_AUDIENCE_FILTERS, "name_asc");
    expect(byName.map((c) => c.name)).toEqual([
      "Aarav Sharma",
      "Neha Kapoor",
      "Priya Verma",
      "Rohan Gupta",
    ]);

    const byVisits = filterAndSortAudience(profiles, DEFAULT_AUDIENCE_FILTERS, "visits_desc");
    expect(byVisits[0].id).toBe("c1");
    expect(byVisits[1].id).toBe("c3");
  });

  it("filters by persisted dispatch status (sent, failed, not_sent)", () => {
    const mockDispatchMap = {
      "9811111111": {
        phone: "9811111111",
        status: "sent" as const,
        updatedAt: "2026-12-03T12:00:00Z",
        attempts: 1,
      },
      "9822222222": {
        phone: "9822222222",
        status: "failed" as const,
        error: "131042",
        updatedAt: "2026-12-03T12:01:00Z",
        attempts: 1,
      },
    };

    const sentOnly = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, deliveryStatuses: ["sent"] },
      "value_desc",
      Date.now(),
      mockDispatchMap
    );
    expect(sentOnly.map((c) => c.id)).toEqual(["c1"]);

    const failedOnly = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, deliveryStatuses: ["failed"] },
      "value_desc",
      Date.now(),
      mockDispatchMap
    );
    expect(failedOnly.map((c) => c.id)).toEqual(["c2"]);

    const notSentOnly = filterAndSortAudience(
      profiles,
      { ...DEFAULT_AUDIENCE_FILTERS, deliveryStatuses: ["not_sent"] },
      "value_desc",
      Date.now(),
      mockDispatchMap
    );
    expect(notSentOnly.map((c) => c.id)).toEqual(["c3", "c4"]);
  });
});
