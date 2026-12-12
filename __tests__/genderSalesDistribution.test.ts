import { describe, it, expect } from "vitest";
import { calculateGenderSalesDistribution } from "@/lib/calculations";
import { Customer, Invoice } from "@/types";

const makeCustomer = (overrides: Partial<Customer>): Customer => ({
  id: "cust-1",
  name: "Client",
  phone: "9876543210",
  gender: "female",
  total_visits: 1,
  total_spent: 1000,
  ...overrides,
});

const makeInvoice = (overrides: Partial<Invoice>): Invoice => ({
  id: "inv-1",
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
  items: [
    {
      id: "it-1",
      item_name: "Haircut",
      item_type: "service",
      quantity: 1,
      unit_price: 1000,
      discount: 0,
      total_price: 1000,
    },
  ],
  ...overrides,
});

describe("calculateGenderSalesDistribution", () => {
  it("resolves gender from invoice metadata, customer_id, and normalized phone while ignoring void invoices", () => {
    const customers: Customer[] = [
      makeCustomer({ id: "c-female", phone: "9999911111", gender: "female" }),
      makeCustomer({ id: "c-male", phone: "8888822222", gender: "male" }),
    ];

    const invoices: Invoice[] = [
      // Matched via customer_id (no customer_gender on synced invoice)
      makeInvoice({
        id: "inv-f",
        customer_id: "c-female",
        customer_phone: "9999911111",
        grand_total: 1500,
        subtotal: 1500,
        items: [
          {
            id: "it-f",
            item_name: "Hair Spa",
            item_type: "service",
            quantity: 1,
            unit_price: 1500,
            discount: 0,
            total_price: 1500,
          },
        ],
      }),
      // Matched via normalized phone (+91 prefix)
      makeInvoice({
        id: "inv-m",
        customer_id: undefined,
        customer_phone: "+91 88888-22222",
        grand_total: 500,
        subtotal: 500,
        items: [
          {
            id: "it-m",
            item_name: "Serum",
            item_type: "product",
            quantity: 1,
            unit_price: 500,
            discount: 0,
            total_price: 500,
          },
        ],
      }),
      // Voided invoice must be ignored
      makeInvoice({
        id: "inv-void",
        customer_gender: "other",
        status: "void",
        grand_total: 9000,
      }),
    ];

    const result = calculateGenderSalesDistribution(invoices, customers);
    const female = result.find((r) => r.gender === "female")!;
    const male = result.find((r) => r.gender === "male")!;
    const other = result.find((r) => r.gender === "other")!;

    expect(female.revenue).toBeCloseTo(1500);
    expect(female.serviceRev).toBeCloseTo(1500);
    expect(female.productRev).toBeCloseTo(0);
    expect(female.percentage).toBeCloseTo(75);
    expect(female.invoiceCount).toBe(1);
    expect(female.clientCount).toBe(1);

    expect(male.revenue).toBeCloseTo(500);
    expect(male.serviceRev).toBeCloseTo(0);
    expect(male.productRev).toBeCloseTo(500);
    expect(male.percentage).toBeCloseTo(25);
    expect(male.invoiceCount).toBe(1);

    expect(other.revenue).toBe(0);
    expect(other.invoiceCount).toBe(0);
  });

  it("splits multi-person and package companion guest_gender items proportionally with discounts", () => {
    const customers: Customer[] = [
      makeCustomer({ id: "c-female", phone: "9999911111", gender: "female" }),
    ];

    // Subtotal 2000, flat discount 200 (realization 0.9), grand_total 1800
    // 1000 female service + 1000 male package/item -> 900 each
    const invoice = makeInvoice({
      id: "inv-couple",
      customer_id: "c-female",
      customer_phone: "9999911111",
      subtotal: 2000,
      discount_amount: 200,
      discount_type: "flat",
      discount_value: 200,
      grand_total: 1800,
      items: [
        {
          id: "it-1",
          item_name: "Blowdry",
          item_type: "service",
          quantity: 1,
          unit_price: 1000,
          discount: 0,
          total_price: 1000,
        },
        {
          id: "it-2",
          item_name: "Couple Combo",
          item_type: "package",
          quantity: 1,
          unit_price: 1000,
          discount: 0,
          total_price: 1000,
          package_services: [
            {
              service_id: "s1",
              service_name: "Men Haircut",
              price: 600,
              guest_gender: "male",
              guest_name: "Partner",
            },
            {
              service_id: "s2",
              service_name: "Face Cleanup",
              price: 400,
              guest_gender: "female",
            },
          ],
        },
      ],
    });

    const result = calculateGenderSalesDistribution([invoice], customers);
    const female = result.find((r) => r.gender === "female")!;
    const male = result.find((r) => r.gender === "male")!;

    // Female gets 1000 + 400 = 1400/2000 of 1800 = 1260
    // Male gets 600/2000 of 1800 = 540
    expect(female.revenue).toBeCloseTo(1260);
    expect(male.revenue).toBeCloseTo(540);
    expect(female.revenue + male.revenue).toBeCloseTo(1800);
    expect(female.percentage).toBeCloseTo(70);
    expect(male.percentage).toBeCloseTo(30);
  });

  it("buckets walk-ins without known gender into unspecified", () => {
    const invoice = makeInvoice({
      id: "inv-walkin",
      customer_id: undefined,
      customer_name: "Walk-in Guest",
      customer_phone: "",
      customer_gender: undefined,
      grand_total: 400,
      subtotal: 400,
    });

    const result = calculateGenderSalesDistribution([invoice], []);
    const unspecified = result.find((r) => r.gender === "unspecified")!;
    expect(unspecified.revenue).toBe(400);
    expect(unspecified.invoiceCount).toBe(1);
    expect(unspecified.percentage).toBeCloseTo(100);
  });
});
