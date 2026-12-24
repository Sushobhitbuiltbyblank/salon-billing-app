import { describe, it, expect } from "vitest";
import {
  DEFAULT_LOYALTY_SETTINGS,
  buildDailyLoyaltySummary,
  calculateLoyaltyForBill,
  computeActiveLoyaltyLiability,
  computeEligibleServiceAmount,
  getLoyaltyBalanceStatus,
  getReminderTypeForDaysLeft,
  hasValidLoyaltyPhone,
  isLoyaltyEligibleItem,
  recalculateCustomerLoyaltyFromLedger,
  resolveInvoiceLoyaltySummary,
  shiftYmdDays,
} from "@/lib/loyaltyUtils";
import { generateWhatsAppMessageText, getReceiptPublicUrl } from "@/lib/utils";
import { DEFAULT_SETTINGS } from "@/lib/storage";
import { calculateInvoiceTotals } from "@/lib/calculations";
import { SALON_MEMBERSHIP_ITEM_ID } from "@/lib/membershipUtils";
import { CustomerLoyalty, Invoice, InvoiceItem, LoyaltyTransaction } from "@/types";

const makeItem = (overrides: Partial<InvoiceItem>): InvoiceItem => ({
  id: "item-1",
  item_id: "svc-1",
  item_name: "Haircut & Styling",
  item_type: "service",
  unit_price: 1000,
  quantity: 1,
  discount: 0,
  total_price: 1000,
  ...overrides,
});

describe("Loyalty Points Program Business Logic", () => {
  it("excludes retail products and Salon Membership when exclude_memberships_and_products is true", () => {
    const items: InvoiceItem[] = [
      makeItem({ id: "i1", item_id: "svc-1", item_name: "Keratin", item_type: "service", total_price: 2000 }),
      makeItem({ id: "i2", item_id: "prd-1", item_name: "Shampoo", item_type: "product", total_price: 800 }),
      makeItem({
        id: "i3",
        item_id: SALON_MEMBERSHIP_ITEM_ID,
        item_name: "Salon Membership",
        item_type: "product",
        total_price: 100,
      }),
    ];

    expect(isLoyaltyEligibleItem(items[0], true)).toBe(true);
    expect(isLoyaltyEligibleItem(items[1], true)).toBe(false);
    expect(isLoyaltyEligibleItem(items[2], true)).toBe(false);

    const eligible = computeEligibleServiceAmount({
      items,
      excludeMembershipsAndProducts: true,
    });
    expect(eligible).toBe(2000);
  });

  it("applies bill discount solely to services when Salon Membership is purchased (e.g. 1600 services + 199 membership - 100 discount = 1500 pts)", () => {
    const items: InvoiceItem[] = [
      makeItem({ id: "s1", item_id: "svc-1", item_name: "fruit clean-up", item_type: "service", unit_price: 600, total_price: 600 }),
      makeItem({ id: "s2", item_id: "svc-2", item_name: "Hair spa", item_type: "service", unit_price: 1000, total_price: 1000 }),
      makeItem({
        id: "m1",
        item_id: SALON_MEMBERSHIP_ITEM_ID,
        item_name: "Salon Membership",
        item_type: "product",
        unit_price: 199,
        total_price: 199,
      }),
    ];

    const calc = calculateLoyaltyForBill({
      items,
      discountType: "flat",
      discountValue: 100,
      loyaltySettings: DEFAULT_LOYALTY_SETTINGS,
      utilizePoints: false,
      todayStr: "2026-12-23",
    });

    expect(calc.eligibleServiceAmount).toBe(1500);
    expect(calc.pointsEarned).toBe(1500);
  });

  it("caps redemption at 50% of eligible service amount and earns on remaining service paid", () => {
    // Example from spec: Rs. 1,000 service bill, 1,000 pts redeemed = Rs. 50 off, remaining Rs. 950 -> 950 pts earned
    const items: InvoiceItem[] = [
      makeItem({ id: "i1", total_price: 1000 }),
    ];
    const customerLoyalty: CustomerLoyalty = {
      customer_id: "cust-1",
      points_balance: 15000, // Worth Rs. 750 > 50% cap (Rs. 500 = 10,000 pts)
      total_points_earned: 15000,
      total_points_used: 0,
      last_visit_date: "2026-12-01",
      expiry_date: "2027-01-30",
    };

    const maxCapResult = calculateLoyaltyForBill({
      items,
      loyaltySettings: DEFAULT_LOYALTY_SETTINGS,
      customerLoyalty,
      utilizePoints: true,
      todayStr: "2026-12-20",
    });

    expect(maxCapResult.eligibleServiceAmount).toBe(1000);
    expect(maxCapResult.maxRedeemRupees).toBe(500);
    expect(maxCapResult.maxUsablePoints).toBe(10000);
    expect(maxCapResult.pointsUsed).toBe(10000);
    expect(maxCapResult.loyaltyDiscountAmount).toBe(500);
    expect(maxCapResult.netServicePaid).toBe(500);
    expect(maxCapResult.pointsEarned).toBe(500);

    // Partial redemption of 1,000 pts = Rs. 50 off -> pays Rs. 950 -> earns 950 pts
    const partialResult = calculateLoyaltyForBill({
      items,
      loyaltySettings: DEFAULT_LOYALTY_SETTINGS,
      customerLoyalty,
      utilizePoints: true,
      requestedPointsToUse: 1000,
      todayStr: "2026-12-20",
    });
    expect(partialResult.pointsUsed).toBe(1000);
    expect(partialResult.loyaltyDiscountAmount).toBe(50);
    expect(partialResult.netServicePaid).toBe(950);
    expect(partialResult.pointsEarned).toBe(950);
    expect(partialResult.nextExpiryDate).toBe("2027-02-18");
  });

  it("treats expired loyalty balance as 0 usable points", () => {
    const expiredRow: CustomerLoyalty = {
      customer_id: "cust-exp",
      points_balance: 2500,
      total_points_earned: 2500,
      total_points_used: 0,
      last_visit_date: "2026-10-01",
      expiry_date: "2026-11-30",
    };

    const status = getLoyaltyBalanceStatus(expiredRow, "2026-12-20");
    expect(status.isExpired).toBe(true);
    expect(status.usablePoints).toBe(0);

    const calc = calculateLoyaltyForBill({
      items: [makeItem({ total_price: 1000 })],
      customerLoyalty: expiredRow,
      utilizePoints: true,
      todayStr: "2026-12-20",
    });

    expect(calc.isExpired).toBe(true);
    expect(calc.maxUsablePoints).toBe(0);
    expect(calc.pointsUsed).toBe(0);
    expect(calc.loyaltyDiscountAmount).toBe(0);
    expect(calc.pointsEarned).toBe(1000);
  });

  it("deducts loyalty discount cleanly in calculateInvoiceTotals", () => {
    const totals = calculateInvoiceTotals({
      items: [
        makeItem({ id: "s1", item_type: "service", total_price: 1000 }),
        makeItem({ id: "p1", item_type: "product", total_price: 500 }),
      ],
      discountType: "flat",
      discountValue: 0,
      loyaltyDiscountAmount: 50,
      taxEnabled: false,
      taxRate: 0,
    });

    expect(totals.subtotal).toBe(1500);
    expect(totals.loyaltyDiscountAmount).toBe(50);
    expect(totals.grandTotal).toBe(1450);
  });

  it("recalculates customer_loyalty accurately after invoice edit/delete ledger reversals", () => {
    const transactions: LoyaltyTransaction[] = [
      // Invoice 1: earned 950, redeemed 1000
      {
        id: "t1",
        customer_id: "c1",
        invoice_id: "inv1",
        tx_type: "redeem",
        points: -1000,
        rupee_value: 50,
        created_at: "2026-12-20T10:00:00Z",
      },
      {
        id: "t2",
        customer_id: "c1",
        invoice_id: "inv1",
        tx_type: "earn",
        points: 950,
        rupee_value: 47.5,
        created_at: "2026-12-20T10:00:01Z",
      },
      // Reversal when Invoice 1 was deleted
      {
        id: "t3",
        customer_id: "c1",
        invoice_id: "inv1",
        tx_type: "reversal",
        points: 1000,
        rupee_value: 50,
        created_at: "2026-12-20T11:00:00Z",
      },
      {
        id: "t4",
        customer_id: "c1",
        invoice_id: "inv1",
        tx_type: "reversal",
        points: -950,
        rupee_value: 47.5,
        created_at: "2026-12-20T11:00:01Z",
      },
    ];

    const summary = recalculateCustomerLoyaltyFromLedger({
      customerId: "c1",
      transactions,
      lastVisitDate: "2026-12-20",
      expiryDate: "2027-02-18",
    });

    expect(summary.points_balance).toBe(0);
    expect(summary.total_points_earned).toBe(0);
    expect(summary.total_points_used).toBe(0);
  });

  it("computes daily stats, active liability, and 15d/7d/1d reminder milestones", () => {
    const txs: LoyaltyTransaction[] = [
      {
        id: "a1",
        customer_id: "c1",
        invoice_id: "inv-a",
        tx_type: "earn",
        points: 1200,
        rupee_value: 60,
        created_at: "2026-12-22T09:00:00",
      },
      {
        id: "a2",
        customer_id: "c2",
        invoice_id: "inv-b",
        tx_type: "redeem",
        points: -400,
        rupee_value: 20,
        created_at: "2026-12-22T10:00:00",
      },
    ];

    const daily = buildDailyLoyaltySummary(txs, "2026-12-22", "2026-12-22");
    expect(daily.totalEarned).toBe(1200);
    expect(daily.totalEarnValue).toBe(60);
    expect(daily.totalUsed).toBe(400);
    expect(daily.totalRedeemValue).toBe(20);

    const liability = computeActiveLoyaltyLiability(
      [
        {
          customer_id: "c1",
          points_balance: 1000,
          total_points_earned: 1000,
          total_points_used: 0,
          expiry_date: "2027-01-10",
        },
        {
          customer_id: "c2",
          points_balance: 500,
          total_points_earned: 500,
          total_points_used: 0,
          expiry_date: "2026-12-01", // expired relative to 2026-12-22
        },
      ],
      0.05,
      "2026-12-22"
    );

    expect(liability.totalActivePoints).toBe(1000);
    expect(liability.totalLiabilityInr).toBe(50);
    expect(liability.activeCustomersCount).toBe(1);

    expect(getReminderTypeForDaysLeft(15)).toBe("expiry_15d");
    expect(getReminderTypeForDaysLeft(7)).toBe("expiry_7d");
    expect(getReminderTypeForDaysLeft(1)).toBe("expiry_1d");
    expect(getReminderTypeForDaysLeft(10)).toBeNull();
  });

  it("includes loyalty points earned, remaining balance, expiry, and excitement on bill & WhatsApp text", () => {
    const inv: Invoice = {
      id: "inv-wa-1",
      invoice_number: "BZ-999",
      customer_id: "cust-wa-1",
      customer_name: "Ananya",
      customer_phone: "9810123456",
      subtotal: 1000,
      discount_amount: 0,
      discount_type: "flat",
      discount_value: 0,
      eligible_service_amount: 1000,
      points_earned: 950,
      points_used: 1000,
      loyalty_discount_amount: 50,
      point_value_snapshot: 0.05,
      expiry_days_snapshot: 60,
      tax_amount: 0,
      tax_rate: 0,
      grand_total: 950,
      payment_mode: "upi",
      status: "paid",
      created_at: "2026-12-22T12:00:00Z",
      items: [makeItem({ total_price: 1000 })],
    };

    const summary = resolveInvoiceLoyaltySummary({
      invoice: inv,
      directCustomerLoyalty: {
        customer_id: "cust-wa-1",
        points_balance: 1150,
        total_points_earned: 2150,
        total_points_used: 1000,
        last_visit_date: "2026-12-22",
        expiry_date: "2027-02-20",
      },
      loyaltySettings: DEFAULT_LOYALTY_SETTINGS,
    });

    expect(summary.hasLoyaltyActivity).toBe(true);
    expect(summary.pointsEarned).toBe(950);
    expect(summary.pointsUsed).toBe(1000);
    expect(summary.remainingBalance).toBe(1150);
    expect(summary.remainingRupeeValue).toBe(57.5);
    expect(summary.expiryDate).toBe("2027-02-20");

    const { text } = generateWhatsAppMessageText(inv, DEFAULT_SETTINGS, summary);
    expect(text).toContain("WOOHOO! BELEZIA LOYALTY REWARDS");
    expect(text).toContain("+950 pts");
    expect(text).toContain("1,150 pts");
    expect(text).not.toContain("Worth");
    expect(text).not.toContain("57.50");
    expect(text).toContain("20 Feb 2027");
    expect(text).toContain("Loyalty Redeemed (-1000 pts): -₹50.00");
    expect(text).toContain("EXCITING SALE BONANZA IS LIVE");
    expect(text).toContain("https://www.beleziasalon.in/");
    expect(getReceiptPublicUrl(inv)).toBe("https://beleziasalon.in/receipt/BZ-999");
    expect(text).toContain("https://beleziasalon.in/receipt/BZ-999");
  });

  it("shifts dates backwards cleanly for Last 7 Days & Custom ranges", () => {
    expect(shiftYmdDays("2026-12-23", -6)).toBe("2026-12-17");
    expect(shiftYmdDays("2026-12-23", -29)).toBe("2026-11-24");

    const txs: LoyaltyTransaction[] = [
      {
        id: "w1",
        customer_id: "c1",
        invoice_id: "inv1",
        tx_type: "earn",
        points: 1000,
        rupee_value: 50,
        created_at: "2026-12-22T12:00:00",
      },
      {
        id: "w2",
        customer_id: "c1",
        invoice_id: "inv2",
        tx_type: "earn",
        points: 1960,
        rupee_value: 98,
        created_at: "2026-12-23T12:00:00",
      },
    ];

    const last7 = buildDailyLoyaltySummary(txs, shiftYmdDays("2026-12-23", -6), "2026-12-23");
    expect(last7.totalEarned).toBe(2960);
    expect(last7.rows).toHaveLength(2);
  });

  it("blocks walk-in customers without a valid mobile number from loyalty eligibility", () => {
    expect(hasValidLoyaltyPhone("")).toBe(false);
    expect(hasValidLoyaltyPhone(undefined)).toBe(false);
    expect(hasValidLoyaltyPhone("12345")).toBe(false);
    expect(hasValidLoyaltyPhone("9810123456")).toBe(true);
    expect(hasValidLoyaltyPhone("+91 98101 23456")).toBe(true);
  });
});
