import {
  CatalogItem,
  Customer,
  MembershipRecord,
  MembershipServiceRule,
  MembershipSettings,
  MembershipStatusResult,
} from "@/types";
import { normalizePhoneNumber } from "./customerUtils";

export const DEFAULT_MEMBERSHIP_SETTINGS: MembershipSettings = {
  id: "00000000-0000-0000-0000-000000000001",
  membership_fee: 100,
  duration_days: 365,
  default_discount_percent: 5,
};

export const SALON_MEMBERSHIP_ITEM_ID = "33333333-3333-3333-3333-333333330901";

/**
 * Returns local calendar date as YYYY-MM-DD (or IST-safe local YYYY-MM-DD).
 */
export function getTodayDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Computes YYYY-MM-DD expiry date by adding durationDays to startDateStr (YYYY-MM-DD).
 */
export function computeExpiryDate(startDateStr: string, durationDays: number = 365): string {
  const parts = String(startDateStr || "").split("-").map((n) => parseInt(n, 10));
  const base =
    parts.length === 3 && !parts.some(isNaN)
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      : new Date();
  const safeDays = Math.max(1, Math.round(Number(durationDays) || 365));
  base.setUTCDate(base.getUTCDate() + safeDays);
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, "0");
  const d = String(base.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Formats YYYY-MM-DD as "DD MMM YYYY" (e.g. "10 Dec 2027").
 */
export function formatMembershipDate(dateStr?: string): string {
  if (!dateStr) return "";
  const clean = dateStr.slice(0, 10);
  const parts = clean.split("-").map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const [y, m, d] = parts;
  const monthLabel = MONTH_SHORT[m - 1];
  if (!monthLabel) return dateStr;
  return `${String(d).padStart(2, "0")} ${monthLabel} ${y}`;
}

/**
 * Generates the next sequential human-readable member card ID: BLZ-0001, BLZ-0002, ...
 */
export function generateNextMemberCardId(
  existingMemberships: Array<Pick<MembershipRecord, "member_card_id">>
): string {
  let maxNum = 0;
  for (const m of existingMemberships || []) {
    const match = String(m.member_card_id || "").trim().toUpperCase().match(/^BLZ-(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  const next = maxNum + 1;
  return `BLZ-${String(next).padStart(4, "0")}`;
}

/**
 * Evaluates whether a membership is active or expired relative to todayStr (YYYY-MM-DD).
 */
export function getMembershipStatus(
  membership: MembershipRecord | null | undefined,
  todayStr: string = getTodayDateString()
): MembershipStatusResult {
  if (!membership) {
    return { status: "none", membership: null, isActive: false };
  }
  const expiry = String(membership.expiry_date || "").slice(0, 10);
  const isActive = Boolean(expiry && expiry >= todayStr);
  return {
    status: isActive ? "active" : "expired",
    membership,
    isActive,
  };
}

/**
 * Picks the latest membership record for a customer (matched by customer.id or normalized phone).
 */
export function findCustomerMembership(
  customer: Partial<Customer> | null | undefined,
  memberships: MembershipRecord[],
  allCustomers: Customer[] = []
): MembershipRecord | null {
  if (!customer || !Array.isArray(memberships) || memberships.length === 0) {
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

  if (candidateIds.size === 0) return null;

  const matching = memberships.filter((m) => candidateIds.has(m.customer_id));
  if (matching.length === 0) return null;

  return matching.sort((a, b) => {
    const expCmp = String(b.expiry_date || "").localeCompare(String(a.expiry_date || ""));
    if (expCmp !== 0) return expCmp;
    return String(b.created_at || "").localeCompare(String(a.created_at || ""));
  })[0];
}

/**
 * Checks whether a customer (by customer_id) or phone number (across all customers)
 * already owns another membership record (excluding params.id when renewing/updating).
 */
export function findDuplicateMembership(
  params: { id?: string; customer_id?: string; phone?: string },
  memberships: MembershipRecord[],
  allCustomers: Array<Pick<Customer, "id" | "phone">> = []
): MembershipRecord | null {
  if (!Array.isArray(memberships) || memberships.length === 0) {
    return null;
  }

  const candidateIds = new Set<string>();
  if (params.customer_id) {
    candidateIds.add(params.customer_id);
  }

  let cleanPhone = normalizePhoneNumber(params.phone);
  if ((!cleanPhone || cleanPhone.length < 7) && params.customer_id) {
    const matchedCustomer = allCustomers.find((c) => c.id === params.customer_id);
    cleanPhone = normalizePhoneNumber(matchedCustomer?.phone);
  }

  if (cleanPhone && cleanPhone.length >= 7) {
    for (const c of allCustomers) {
      if (c.id && normalizePhoneNumber(c.phone) === cleanPhone) {
        candidateIds.add(c.id);
      }
    }
  }

  if (candidateIds.size === 0) {
    return null;
  }

  return (
    memberships.find(
      (m) => candidateIds.has(m.customer_id) && (!params.id || m.id !== params.id)
    ) || null
  );
}

/**
 * Checks whether a catalog item or invoice line item is the billable "Salon Membership" retail product.
 */
export function isSalonMembershipItem(
  item: { id?: string; item_id?: string; name?: string; item_name?: string } | null | undefined
): boolean {
  if (!item) return false;
  if (item.id === SALON_MEMBERSHIP_ITEM_ID || item.item_id === SALON_MEMBERSHIP_ITEM_ID) {
    return true;
  }
  const cleanName = String(item.name || item.item_name || "")
    .toLowerCase()
    .trim();
  return cleanName === "salon membership";
}

/**
 * Validates whether a customer can purchase "Salon Membership" via POS billing.
 * Returns { allowed: false, reason, existingMembership? } if already a member (or missing phone at checkout).
 */
export function checkMembershipPurchaseEligibility(params: {
  customer: Partial<Customer> | null | undefined;
  memberships: MembershipRecord[];
  allCustomers?: Array<Pick<Customer, "id" | "phone">>;
  requireCustomerPhone?: boolean;
}): {
  allowed: boolean;
  reason?: string;
  existingMembership?: MembershipRecord | null;
} {
  const { customer, memberships, allCustomers = [], requireCustomerPhone = false } = params;

  const existing = findDuplicateMembership(
    { customer_id: customer?.id, phone: customer?.phone },
    memberships,
    allCustomers
  );

  if (existing) {
    const validTill = formatMembershipDate(existing.expiry_date) || existing.expiry_date;
    return {
      allowed: false,
      existingMembership: existing,
      reason: `Already have membership till ${validTill} (Card ID: ${existing.member_card_id}). Cannot purchase Salon Membership again.`,
    };
  }

  if (requireCustomerPhone) {
    const cleanPhone = normalizePhoneNumber(customer?.phone);
    if (!customer || (!cleanPhone || cleanPhone.length < 7)) {
      return {
        allowed: false,
        existingMembership: null,
        reason:
          "Please select a customer or enter their mobile number before creating a Salon Membership invoice.",
      };
    }
  }

  return { allowed: true, existingMembership: null };
}

/**
 * Computes member reference rate for display in the Member Service Rate Chart.
 */
export function calculateMemberRatePreview(
  normalPrice: number,
  rule: Pick<MembershipServiceRule, "rule_type" | "rule_value">
): number {
  const price = Math.max(0, Number(normalPrice) || 0);
  const val = Math.max(0, Number(rule.rule_value) || 0);
  if (rule.rule_type === "fixed_price") {
    return val;
  }
  const pct = Math.min(100, val);
  return Math.round(price * (1 - pct / 100));
}

/**
 * Builds initial Member Service Rate Chart entries from catalog items:
 * - Cutting -> fixed ₹160
 * - Shave -> fixed ₹80
 * - Facial, Clean up, De-tan -> defaultDiscountPercent (5%) off
 */
export function seedDefaultMembershipRules(
  catalog: CatalogItem[],
  defaultDiscountPercent: number = 5
): MembershipServiceRule[] {
  const rules: MembershipServiceRule[] = [];
  const seenServiceIds = new Set<string>();
  const services = (catalog || []).filter((c) => c.type === "service" && c.is_active !== false);

  for (const svc of services) {
    if (!svc.id || seenServiceIds.has(svc.id)) continue;
    const lower = (svc.name || "").toLowerCase().trim();

    // Cutting (match standard cut, avoid overwriting Advance hair cut / multi-service combos)
    if (lower === "hair cut" || lower === "haircut" || lower === "cutting") {
      seenServiceIds.add(svc.id);
      rules.push({
        id: `rule-${svc.id}`,
        service_id: svc.id,
        rule_type: "fixed_price",
        rule_value: 160,
        is_active: true,
      });
      continue;
    }

    // Shave
    if (lower === "shave" || lower === "shaving") {
      seenServiceIds.add(svc.id);
      rules.push({
        id: `rule-${svc.id}`,
        service_id: svc.id,
        rule_type: "fixed_price",
        rule_value: 80,
        is_active: true,
      });
      continue;
    }

    // Facial, Clean up, De-tan (exclude bundled offer combos)
    if (
      !lower.startsWith("offer") &&
      (lower.includes("facial") ||
        lower.includes("clean up") ||
        lower.includes("cleanup") ||
        lower.includes("cleansing") ||
        lower.includes("detan") ||
        lower.includes("de-tan"))
    ) {
      seenServiceIds.add(svc.id);
      rules.push({
        id: `rule-${svc.id}`,
        service_id: svc.id,
        rule_type: "percentage_off",
        rule_value: defaultDiscountPercent,
        is_active: true,
      });
    }
  }

  return rules;
}
