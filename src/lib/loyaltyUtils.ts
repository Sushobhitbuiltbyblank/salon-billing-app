import {
  Customer,
  CustomerLoyalty,
  DiscountType,
  InvoiceItem,
  LoyaltySettings,
  LoyaltyTransaction,
  WhatsAppReminderType,
} from "@/types";
import { normalizePhoneNumber } from "./customerUtils";
import { computeExpiryDate, formatMembershipDate, getTodayDateString, isSalonMembershipItem } from "./membershipUtils";

export const DEFAULT_LOYALTY_SETTINGS: LoyaltySettings = {
  id: "00000000-0000-0000-0000-000000000001",
  points_per_rupee: 1,
  point_value_inr: 0.05,
  expiry_days: 60,
  max_redeem_percent: 50,
  min_points_for_reminder: 100,
  exclude_memberships_and_products: true,
  is_active: true,
};

export function formatLoyaltyDate(dateStr?: string | null): string {
  return formatMembershipDate(dateStr || undefined);
}

/**
 * Loyalty points require a valid customer phone number (>= 7 digits).
 * Walk-in guests without a phone number are never eligible to earn or redeem points.
 */
export function hasValidLoyaltyPhone(phone?: string | null): boolean {
  return normalizePhoneNumber(phone || "").length >= 7;
}

/**
 * Determines whether a line item is eligible for loyalty earning & redemption.
 * When excludeMembershipsAndProducts is true, retail products and "Salon Membership" are excluded.
 */
export function isLoyaltyEligibleItem(
  item: Partial<InvoiceItem>,
  excludeMembershipsAndProducts: boolean = true
): boolean {
  if (!excludeMembershipsAndProducts) return true;
  if (isSalonMembershipItem(item)) return false;
  return item.item_type !== "product";
}

/**
 * Computes eligible service amount after deducting proportional bill-level cashier discounts
 * (and strictly excluding retail products + Salon Membership when enabled).
 */
export function computeEligibleServiceAmount(params: {
  items: InvoiceItem[];
  discountType?: DiscountType;
  discountValue?: number;
  discountAmount?: number;
  excludeMembershipsAndProducts?: boolean;
}): number {
  const {
    items = [],
    discountType = "flat",
    discountValue = 0,
    discountAmount: explicitDiscountAmount,
    excludeMembershipsAndProducts = true,
  } = params;

  const subtotal = items.reduce((sum, it) => sum + Math.max(0, Number(it.total_price) || 0), 0);
  if (subtotal <= 0) return 0;

  const eligibleRaw = items
    .filter((it) => isLoyaltyEligibleItem(it, excludeMembershipsAndProducts))
    .reduce((sum, it) => sum + Math.max(0, Number(it.total_price) || 0), 0);

  if (eligibleRaw <= 0) return 0;

  const billDiscount =
    explicitDiscountAmount !== undefined
      ? Math.min(subtotal, Math.max(0, Number(explicitDiscountAmount) || 0))
      : discountType === "percentage"
      ? (subtotal * Math.min(100, Math.max(0, Number(discountValue) || 0))) / 100
      : Math.min(subtotal, Math.max(0, Number(discountValue) || 0));

  // When a customer purchases Salon Membership, bill-level discount applies strictly to services
  // so the full membership fee stays excluded from absorbing discount share.
  const hasMembershipItem = items.some((it) => isSalonMembershipItem(it));
  if (excludeMembershipsAndProducts && hasMembershipItem) {
    return Math.max(0, Math.round((eligibleRaw - billDiscount) * 100) / 100);
  }

  const realization = Math.max(0, (subtotal - billDiscount) / subtotal);
  return Math.max(0, Math.round(eligibleRaw * realization * 100) / 100);
}

export interface LoyaltyBalanceStatus {
  rawPoints: number;
  usablePoints: number;
  isExpired: boolean;
  expiryDate: string | null;
  daysUntilExpiry: number | null;
}

export function diffCalendarDays(fromYmd: string, toYmd: string): number {
  const p1 = fromYmd.slice(0, 10).split("-").map((n) => parseInt(n, 10));
  const p2 = toYmd.slice(0, 10).split("-").map((n) => parseInt(n, 10));
  if (p1.length !== 3 || p2.length !== 3 || p1.some(isNaN) || p2.some(isNaN)) return 0;
  const utc1 = Date.UTC(p1[0], p1[1] - 1, p1[2]);
  const utc2 = Date.UTC(p2[0], p2[1] - 1, p2[2]);
  return Math.round((utc2 - utc1) / 86400000);
}

/**
 * Shifts a YYYY-MM-DD calendar date by any positive or negative integer number of days.
 */
export function shiftYmdDays(baseYmd: string, deltaDays: number): string {
  const parts = String(baseYmd || "").slice(0, 10).split("-").map((n) => parseInt(n, 10));
  const base =
    parts.length === 3 && !parts.some(isNaN)
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      : new Date();
  base.setUTCDate(base.getUTCDate() + Math.round(Number(deltaDays) || 0));
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, "0");
  const d = String(base.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getLoyaltyBalanceStatus(
  loyalty: Pick<CustomerLoyalty, "points_balance" | "expiry_date"> | null | undefined,
  todayStr: string = getTodayDateString()
): LoyaltyBalanceStatus {
  const rawPoints = Math.max(0, Math.floor(Number(loyalty?.points_balance) || 0));
  const expiryDate = loyalty?.expiry_date ? String(loyalty.expiry_date).slice(0, 10) : null;

  if (!expiryDate) {
    return {
      rawPoints,
      usablePoints: rawPoints,
      isExpired: false,
      expiryDate: null,
      daysUntilExpiry: null,
    };
  }

  const daysUntilExpiry = diffCalendarDays(todayStr, expiryDate);
  const isExpired = rawPoints > 0 && expiryDate < todayStr;

  return {
    rawPoints,
    usablePoints: isExpired ? 0 : rawPoints,
    isExpired,
    expiryDate,
    daysUntilExpiry,
  };
}

/**
 * Picks the loyalty record for a customer (matched by customer.id or normalized phone).
 */
export function findCustomerLoyalty(
  customer: Partial<Customer> | null | undefined,
  customerLoyaltyList: CustomerLoyalty[],
  allCustomers: Customer[] = []
): CustomerLoyalty | null {
  if (!customer || !Array.isArray(customerLoyaltyList) || customerLoyaltyList.length === 0) {
    return null;
  }

  const candidateIds = new Set<string>();
  if (customer.id) candidateIds.add(customer.id);

  const cleanPhone = normalizePhoneNumber(customer.phone);
  if (cleanPhone && cleanPhone.length >= 7) {
    for (const c of allCustomers) {
      if (c.id && normalizePhoneNumber(c.phone) === cleanPhone) {
        candidateIds.add(c.id);
      }
    }
  }

  const matched = customerLoyaltyList.filter((l) => candidateIds.has(l.customer_id));
  if (matched.length === 0) return null;
  matched.sort((a, b) => (b.points_balance || 0) - (a.points_balance || 0));
  return matched[0];
}

export interface BillLoyaltyCalculation {
  eligibleServiceAmount: number;
  usableBalance: number;
  isExpired: boolean;
  maxRedeemRupees: number;
  maxUsablePoints: number;
  pointsUsed: number;
  loyaltyDiscountAmount: number;
  netServicePaid: number;
  pointsEarned: number;
  pointValueSnapshot: number;
  expiryDaysSnapshot: number;
  nextExpiryDate: string;
}

/**
 * Calculates redemption cap (50% of eligible service amount), loyalty discount,
 * and points earned on remaining cash/UPI/card paid on eligible services.
 */
export function calculateLoyaltyForBill(params: {
  items: InvoiceItem[];
  discountType?: DiscountType;
  discountValue?: number;
  discountAmount?: number;
  loyaltySettings?: Partial<LoyaltySettings>;
  customerLoyalty?: Pick<CustomerLoyalty, "points_balance" | "expiry_date"> | null;
  utilizePoints?: boolean;
  requestedPointsToUse?: number;
  pointValueOverride?: number;
  expiryDaysOverride?: number;
  pointsPerRupeeOverride?: number;
  maxRedeemPercentOverride?: number;
  todayStr?: string;
}): BillLoyaltyCalculation {
  const settings: LoyaltySettings = {
    ...DEFAULT_LOYALTY_SETTINGS,
    ...(params.loyaltySettings || {}),
  };

  const todayStr = params.todayStr || getTodayDateString();
  const pointValueSnapshot = Math.max(
    0,
    Number(params.pointValueOverride ?? settings.point_value_inr) || 0
  );
  const expiryDaysSnapshot = Math.max(
    1,
    Math.round(Number(params.expiryDaysOverride ?? settings.expiry_days) || 60)
  );
  const pointsPerRupee = Math.max(
    0,
    Number(params.pointsPerRupeeOverride ?? settings.points_per_rupee) || 0
  );
  const maxRedeemPercent = Math.min(
    100,
    Math.max(0, Number(params.maxRedeemPercentOverride ?? settings.max_redeem_percent) || 0)
  );

  const eligibleServiceAmount = computeEligibleServiceAmount({
    items: params.items,
    discountType: params.discountType,
    discountValue: params.discountValue,
    discountAmount: params.discountAmount,
    excludeMembershipsAndProducts: settings.exclude_memberships_and_products,
  });

  const balanceStatus = getLoyaltyBalanceStatus(params.customerLoyalty, todayStr);
  const maxRedeemRupees = Math.round(eligibleServiceAmount * (maxRedeemPercent / 100) * 100) / 100;

  const maxPointsByCap =
    pointValueSnapshot > 0
      ? Math.floor((maxRedeemRupees + 1e-9) / pointValueSnapshot)
      : 0;

  const maxUsablePoints = settings.is_active
    ? Math.max(0, Math.min(balanceStatus.usablePoints, maxPointsByCap))
    : 0;

  let pointsUsed = 0;
  if (settings.is_active && params.utilizePoints && maxUsablePoints > 0) {
    const requested =
      params.requestedPointsToUse !== undefined
        ? Math.floor(Number(params.requestedPointsToUse) || 0)
        : maxUsablePoints;
    pointsUsed = Math.max(0, Math.min(requested, maxUsablePoints));
  }

  const loyaltyDiscountAmount = Math.min(
    eligibleServiceAmount,
    Math.round(pointsUsed * pointValueSnapshot * 100) / 100
  );
  const netServicePaid = Math.max(0, Math.round((eligibleServiceAmount - loyaltyDiscountAmount) * 100) / 100);
  const pointsEarned = settings.is_active ? Math.floor(netServicePaid * pointsPerRupee + 1e-9) : 0;

  return {
    eligibleServiceAmount,
    usableBalance: balanceStatus.usablePoints,
    isExpired: balanceStatus.isExpired,
    maxRedeemRupees,
    maxUsablePoints,
    pointsUsed,
    loyaltyDiscountAmount,
    netServicePaid,
    pointsEarned,
    pointValueSnapshot,
    expiryDaysSnapshot,
    nextExpiryDate: computeExpiryDate(todayStr, expiryDaysSnapshot),
  };
}

/**
 * Recomputes customer_loyalty aggregate snapshot strictly from the immutable ledger.
 */
export function recalculateCustomerLoyaltyFromLedger(params: {
  customerId: string;
  transactions: LoyaltyTransaction[];
  lastVisitDate?: string | null;
  expiryDate?: string | null;
}): CustomerLoyalty {
  const customerTxs = (params.transactions || []).filter((t) => t.customer_id === params.customerId);

  let rawBalance = 0;
  let totalEarned = 0;
  let totalUsed = 0;

  for (const tx of customerTxs) {
    const pts = Math.round(Number(tx.points) || 0);
    rawBalance += pts;

    if (tx.tx_type === "earn") {
      totalEarned += Math.max(0, pts);
    } else if (tx.tx_type === "redeem") {
      totalUsed += Math.abs(pts);
    } else if (tx.tx_type === "reversal") {
      // Negative reversal undoes an earn; positive reversal undoes a redeem
      if (pts < 0) {
        totalEarned += pts;
      } else if (pts > 0) {
        totalUsed -= pts;
      }
    } else if (tx.tx_type === "adjust" && pts > 0) {
      totalEarned += pts;
    }
  }

  return {
    customer_id: params.customerId,
    points_balance: Math.max(0, rawBalance),
    total_points_earned: Math.max(0, totalEarned),
    total_points_used: Math.max(0, totalUsed),
    last_visit_date: params.lastVisitDate ?? null,
    expiry_date: params.expiryDate ?? null,
    updated_at: new Date().toISOString(),
  };
}

export interface DailyLoyaltyRow {
  date: string; // YYYY-MM-DD
  pointsEarned: number;
  earnRupeeValue: number;
  pointsUsed: number;
  redeemRupeeValue: number;
  reversalsNet: number;
  netPoints: number;
}

export function toLocalYmd(isoOrDate: string): string {
  if (!isoOrDate) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  return getTodayDateString(d);
}

/**
 * Aggregates daily loyalty stats (Points Provided, Points Utilized, ₹ values) within [startYmd, endYmd].
 */
export function buildDailyLoyaltySummary(
  transactions: LoyaltyTransaction[],
  startYmd: string,
  endYmd: string
): {
  totalEarned: number;
  totalEarnValue: number;
  totalUsed: number;
  totalRedeemValue: number;
  rows: DailyLoyaltyRow[];
} {
  const byDate = new Map<string, DailyLoyaltyRow>();

  for (const tx of transactions || []) {
    const ymd = toLocalYmd(tx.created_at);
    if (!ymd) continue;
    if (startYmd && ymd < startYmd) continue;
    if (endYmd && ymd > endYmd) continue;

    const row = byDate.get(ymd) || {
      date: ymd,
      pointsEarned: 0,
      earnRupeeValue: 0,
      pointsUsed: 0,
      redeemRupeeValue: 0,
      reversalsNet: 0,
      netPoints: 0,
    };

    const pts = Math.round(Number(tx.points) || 0);
    const val = Math.abs(Number(tx.rupee_value) || 0);

    if (tx.tx_type === "earn") {
      row.pointsEarned += Math.max(0, pts);
      row.earnRupeeValue += val;
    } else if (tx.tx_type === "redeem") {
      row.pointsUsed += Math.abs(pts);
      row.redeemRupeeValue += val;
    } else if (tx.tx_type === "reversal") {
      row.reversalsNet += pts;
      if (pts < 0) {
        row.pointsEarned += pts;
        row.earnRupeeValue -= val;
      } else if (pts > 0) {
        row.pointsUsed -= pts;
        row.redeemRupeeValue -= val;
      }
    }

    row.netPoints += pts;
    byDate.set(ymd, row);
  }

  const rows = Array.from(byDate.values())
    .map((r) => ({
      ...r,
      pointsEarned: Math.max(0, r.pointsEarned),
      earnRupeeValue: Math.max(0, Math.round(r.earnRupeeValue * 100) / 100),
      pointsUsed: Math.max(0, r.pointsUsed),
      redeemRupeeValue: Math.max(0, Math.round(r.redeemRupeeValue * 100) / 100),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const totalEarned = rows.reduce((s, r) => s + r.pointsEarned, 0);
  const totalEarnValue = Math.round(rows.reduce((s, r) => s + r.earnRupeeValue, 0) * 100) / 100;
  const totalUsed = rows.reduce((s, r) => s + r.pointsUsed, 0);
  const totalRedeemValue = Math.round(rows.reduce((s, r) => s + r.redeemRupeeValue, 0) * 100) / 100;

  return { totalEarned, totalEarnValue, totalUsed, totalRedeemValue, rows };
}

export function computeActiveLoyaltyLiability(
  customerLoyaltyList: CustomerLoyalty[],
  pointValueInr: number,
  todayStr: string = getTodayDateString()
): { totalActivePoints: number; totalLiabilityInr: number; activeCustomersCount: number } {
  let totalActivePoints = 0;
  let activeCustomersCount = 0;

  for (const row of customerLoyaltyList || []) {
    const status = getLoyaltyBalanceStatus(row, todayStr);
    if (!status.isExpired && status.usablePoints > 0) {
      totalActivePoints += status.usablePoints;
      activeCustomersCount += 1;
    }
  }

  return {
    totalActivePoints,
    totalLiabilityInr: Math.round(totalActivePoints * Math.max(0, pointValueInr) * 100) / 100,
    activeCustomersCount,
  };
}

export function getReminderTypeForDaysLeft(daysLeft: number): WhatsAppReminderType | null {
  if (daysLeft === 15) return "expiry_15d";
  if (daysLeft === 7) return "expiry_7d";
  if (daysLeft === 1) return "expiry_1d";
  return null;
}

export interface InvoiceLoyaltySummary {
  hasLoyaltyActivity: boolean;
  pointsEarned: number;
  pointsUsed: number;
  loyaltyDiscountAmount: number;
  remainingBalance: number;
  remainingRupeeValue: number;
  expiryDate: string | null;
  pointValueInr: number;
  isExpired: boolean;
}

/**
 * Resolves consistent loyalty summary (earned, redeemed, remaining balance & expiry)
 * for printed receipts, digital receipt URLs, and WhatsApp bill messages.
 */
export function resolveInvoiceLoyaltySummary(params: {
  invoice: {
    customer_id?: string | null;
    customer_phone?: string | null;
    created_at?: string;
    points_earned?: number | null;
    points_used?: number | null;
    loyalty_discount_amount?: number | null;
    point_value_snapshot?: number | null;
    expiry_days_snapshot?: number | null;
  };
  customerLoyaltyList?: CustomerLoyalty[];
  allCustomers?: Customer[];
  directCustomerLoyalty?: CustomerLoyalty | null;
  loyaltySettings?: Partial<LoyaltySettings> | null;
}): InvoiceLoyaltySummary {
  const { invoice, customerLoyaltyList = [], allCustomers = [], directCustomerLoyalty, loyaltySettings } =
    params;

  const pointValueInr = Math.max(
    0,
    Number(
      invoice.point_value_snapshot ??
        loyaltySettings?.point_value_inr ??
        DEFAULT_LOYALTY_SETTINGS.point_value_inr
    ) || 0
  );
  const expiryDays = Math.max(
    1,
    Math.round(
      Number(
        invoice.expiry_days_snapshot ??
          loyaltySettings?.expiry_days ??
          DEFAULT_LOYALTY_SETTINGS.expiry_days
      ) || 60
    )
  );

  const pointsEarned = Math.max(0, Math.round(Number(invoice.points_earned) || 0));
  const pointsUsed = Math.max(0, Math.round(Number(invoice.points_used) || 0));
  const loyaltyDiscountAmount = Math.max(0, Number(invoice.loyalty_discount_amount) || 0);

  const matchedLoyalty =
    directCustomerLoyalty ||
    findCustomerLoyalty(
      { id: invoice.customer_id || undefined, phone: invoice.customer_phone || undefined },
      customerLoyaltyList,
      allCustomers
    );

  const rawBalance = matchedLoyalty
    ? Math.max(0, Math.round(Number(matchedLoyalty.points_balance) || 0))
    : pointsEarned;

  let expiryDate: string | null = matchedLoyalty?.expiry_date
    ? String(matchedLoyalty.expiry_date).slice(0, 10)
    : null;

  if (!expiryDate && (pointsEarned > 0 || rawBalance > 0) && invoice.created_at) {
    expiryDate = computeExpiryDate(toLocalYmd(invoice.created_at), expiryDays);
  }

  const status = getLoyaltyBalanceStatus({
    points_balance: rawBalance,
    expiry_date: expiryDate,
  });

  const remainingBalance = status.isExpired ? 0 : rawBalance;
  const remainingRupeeValue =
    Math.round(remainingBalance * pointValueInr * 100) / 100;

  const hasLoyaltyActivity = Boolean(
    pointsEarned > 0 ||
      pointsUsed > 0 ||
      loyaltyDiscountAmount > 0 ||
      remainingBalance > 0
  );

  return {
    hasLoyaltyActivity,
    pointsEarned,
    pointsUsed,
    loyaltyDiscountAmount,
    remainingBalance,
    remainingRupeeValue,
    expiryDate,
    pointValueInr,
    isExpired: status.isExpired,
  };
}
