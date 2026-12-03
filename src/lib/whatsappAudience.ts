import { Customer, Invoice } from "@/types";
import { deduplicateCustomerArray, normalizePhoneNumber } from "./customerUtils";
import { cleanPhoneNumber } from "./whatsapp";
import type { WhatsAppDispatchMap, WhatsAppDispatchStatus } from "./whatsappDispatchTypes";

export interface EnrichedWhatsAppCustomer {
  id: string;
  name: string;
  phone: string; // normalized 10-digit mobile number
  visitCount: number;
  totalSpent: number;
  maxBillAmount: number;
  lastBillAmount: number;
  lastVisitDate: string | null;
  isNewCustomer: boolean; // visitCount <= 1
  isFrequentCustomer: boolean; // visitCount > 1
  didFacial: boolean;
  servicesDone: string[];
  rawCustomer: Customer;
}

export type VisitSegment = "frequent" | "new" | "vip";
export type ServiceTagFilter = "facial" | "kanpeki" | "detan" | "hair_spa" | "haircut";
export type AudienceSortOption =
  | "value_desc"
  | "bill_desc"
  | "visits_desc"
  | "recent_desc"
  | "recent_asc"
  | "name_asc";

export interface AudienceFilterCriteria {
  minBillAmount: number | null; // customer has single bill >= X (or > 0 check)
  minCustomerValue: number | null; // lifetime spend >= X
  visitSegments: VisitSegment[]; // union within visitSegments, intersected across other filters
  serviceTags: ServiceTagFilter[]; // customer did ANY of the selected services
  deliveryStatuses: WhatsAppDispatchStatus[]; // multi-select: sent | failed | not_sent
  customServiceQuery: string; // substring match across servicesDone
  searchQuery: string; // name or phone search
  recentDaysOnly: number | null; // e.g. visited in last N days
}

export const DEFAULT_AUDIENCE_FILTERS: AudienceFilterCriteria = {
  minBillAmount: null,
  minCustomerValue: null,
  visitSegments: [],
  serviceTags: [],
  deliveryStatuses: [],
  customServiceQuery: "",
  searchQuery: "",
  recentDaysOnly: null,
};

export function getCustomerDeliveryStatus(
  phone: string,
  dispatchMap?: WhatsAppDispatchMap
): WhatsAppDispatchStatus {
  const clean = cleanPhoneNumber(phone);
  if (!clean || !dispatchMap) return "not_sent";
  const rec = dispatchMap[clean];
  if (!rec) return "not_sent";
  return rec.status === "failed" ? "failed" : "sent";
}

const FACIAL_REGEX = /\bfacial|clean\s*up|cleanup|hydra\s*facial|meladerm|power\s*glow/i;
const SERVICE_TAG_REGEX: Record<ServiceTagFilter, RegExp> = {
  facial: FACIAL_REGEX,
  kanpeki: /kanpeki/i,
  detan: /de[\s-]?tan|d[\s-]?tan/i,
  hair_spa: /hair\s*spa/i,
  haircut: /hair\s*cut|haircut/i,
};

/**
 * Enriches deduplicated customers with invoice-derived metrics:
 * - visitCount, totalSpent (customer value), maxBillAmount, lastBillAmount
 * - servicesDone list (including nested package services)
 * - didFacial, isFrequentCustomer (> 1 visit), isNewCustomer (<= 1 visit)
 */
export function buildAudienceProfiles(
  customers: Customer[],
  invoices: Invoice[]
): EnrichedWhatsAppCustomer[] {
  const unified = deduplicateCustomerArray(customers || []);
  const validInvoices = (invoices || []).filter((inv) => inv && inv.status !== "void");

  // Group non-void invoices by customer_id and normalized 10-digit phone
  const byCustomerId = new Map<string, Invoice[]>();
  const byPhone = new Map<string, Invoice[]>();

  for (const inv of validInvoices) {
    if (inv.customer_id) {
      const arr = byCustomerId.get(inv.customer_id) || [];
      arr.push(inv);
      byCustomerId.set(inv.customer_id, arr);
    }
    const phone = cleanPhoneNumber(inv.customer_phone);
    if (phone.length === 10) {
      const arr = byPhone.get(phone) || [];
      arr.push(inv);
      byPhone.set(phone, arr);
    }
  }

  const seenPhones = new Set<string>();
  const profiles: EnrichedWhatsAppCustomer[] = [];

  for (const cust of unified) {
    if (cust.name?.startsWith("__SYSTEM_")) continue;
    const phone = cleanPhoneNumber(normalizePhoneNumber(cust.phone));
    if (phone.length !== 10 || phone.startsWith("000000000")) continue;
    if (seenPhones.has(phone)) continue;
    seenPhones.add(phone);

    // Merge unique invoices matched by customer ID or phone number
    const matchedMap = new Map<string, Invoice>();
    for (const inv of byCustomerId.get(cust.id) || []) {
      matchedMap.set(inv.id, inv);
    }
    for (const inv of byPhone.get(phone) || []) {
      matchedMap.set(inv.id, inv);
    }

    const custInvoices = Array.from(matchedMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const invoiceSum = custInvoices.reduce(
      (sum, inv) => sum + (Number(inv.grand_total) || 0),
      0
    );
    const maxInvoiceBill = custInvoices.reduce(
      (max, inv) => Math.max(max, Number(inv.grand_total) || 0),
      0
    );

    const visitCount = Math.max(Number(cust.total_visits) || 0, custInvoices.length);
    const totalSpent = Math.max(Number(cust.total_spent) || 0, invoiceSum);
    const maxBillAmount =
      custInvoices.length > 0 ? maxInvoiceBill : Number(cust.total_spent) || 0;
    const lastBillAmount =
      custInvoices.length > 0
        ? Number(custInvoices[0].grand_total) || 0
        : Number(cust.total_spent) || 0;

    const latestInvoiceDate = custInvoices[0]?.created_at || null;
    const custLastVisit = cust.last_visit || null;
    let lastVisitDate: string | null = latestInvoiceDate || custLastVisit;
    if (latestInvoiceDate && custLastVisit) {
      lastVisitDate =
        new Date(latestInvoiceDate).getTime() >= new Date(custLastVisit).getTime()
          ? latestInvoiceDate
          : custLastVisit;
    }

    const serviceSet = new Set<string>();
    for (const inv of custInvoices) {
      for (const item of inv.items || []) {
        if (item.item_name?.trim()) {
          serviceSet.add(item.item_name.trim());
        }
        for (const pkg of item.package_services || []) {
          if (pkg.service_name?.trim()) {
            serviceSet.add(pkg.service_name.trim());
          }
        }
      }
    }

    const servicesDone = Array.from(serviceSet);
    const didFacial =
      servicesDone.some((s) => FACIAL_REGEX.test(s)) ||
      Boolean(cust.notes && FACIAL_REGEX.test(cust.notes));

    profiles.push({
      id: cust.id || phone,
      name: cust.name || "Customer",
      phone,
      visitCount,
      totalSpent,
      maxBillAmount,
      lastBillAmount,
      lastVisitDate,
      isNewCustomer: visitCount <= 1,
      isFrequentCustomer: visitCount > 1,
      didFacial,
      servicesDone,
      rawCustomer: cust,
    });
  }

  return profiles;
}

/**
 * Applies multiple simultaneous filters and sorting to the enriched customer audience.
 * - Filters across distinct dimensions are combined with logical AND.
 * - Selections within multi-select dimensions (visitSegments, serviceTags) match ANY selected tag in that dimension.
 */
export function filterAndSortAudience(
  profiles: EnrichedWhatsAppCustomer[],
  filters: AudienceFilterCriteria,
  sortBy: AudienceSortOption,
  nowMs: number = Date.now(),
  dispatchMap?: WhatsAppDispatchMap
): EnrichedWhatsAppCustomer[] {
  const filtered = profiles.filter((p) => {
    // 1. Minimum single bill filter (> 400, > 1000, > 1500, or custom)
    if (filters.minBillAmount !== null && filters.minBillAmount > 0) {
      if (p.maxBillAmount < filters.minBillAmount) return false;
    }

    // 2. Minimum lifetime customer value filter
    if (filters.minCustomerValue !== null && filters.minCustomerValue > 0) {
      if (p.totalSpent < filters.minCustomerValue) return false;
    }

    // 3. Visit frequency / customer type (multi-select)
    if (filters.visitSegments.length > 0) {
      const matchesVisit = filters.visitSegments.some((seg) => {
        if (seg === "frequent") return p.isFrequentCustomer; // visitCount > 1
        if (seg === "new") return p.isNewCustomer; // visitCount <= 1
        if (seg === "vip") return p.visitCount >= 5;
        return false;
      });
      if (!matchesVisit) return false;
    }

    // 4. Previous services filter (multi-select, e.g. Facial, Kanpeki, Detan, etc.)
    if (filters.serviceTags.length > 0) {
      const matchesTag = filters.serviceTags.some((tag) => {
        if (tag === "facial") return p.didFacial;
        const regex = SERVICE_TAG_REGEX[tag];
        return (
          p.servicesDone.some((s) => regex.test(s)) ||
          Boolean(p.rawCustomer.notes && regex.test(p.rawCustomer.notes))
        );
      });
      if (!matchesTag) return false;
    }

    // 5. Custom service keyword filter
    if (filters.customServiceQuery.trim()) {
      const q = filters.customServiceQuery.toLowerCase().trim();
      const hasMatch =
        p.servicesDone.some((s) => s.toLowerCase().includes(q)) ||
        (p.rawCustomer.notes || "").toLowerCase().includes(q);
      if (!hasMatch) return false;
    }

    // 6. Recent visit window filter (optional)
    if (filters.recentDaysOnly !== null && filters.recentDaysOnly > 0) {
      if (!p.lastVisitDate) return false;
      const visitMs = new Date(p.lastVisitDate).getTime();
      if (Number.isNaN(visitMs)) return false;
      const cutoff = nowMs - filters.recentDaysOnly * 24 * 60 * 60 * 1000;
      if (visitMs < cutoff) return false;
    }

    // 7. Name or phone search
    if (filters.searchQuery.trim()) {
      const q = filters.searchQuery.toLowerCase().trim();
      const digits = q.replace(/\D/g, "");
      const nameMatch = p.name.toLowerCase().includes(q);
      const phoneMatch = digits ? p.phone.includes(digits) : p.phone.includes(q);
      if (!nameMatch && !phoneMatch) return false;
    }

    // 8. Persisted WhatsApp dispatch status filter (sent / failed / not_sent)
    if (filters.deliveryStatuses && filters.deliveryStatuses.length > 0) {
      const currentStatus = getCustomerDeliveryStatus(p.phone, dispatchMap);
      if (!filters.deliveryStatuses.includes(currentStatus)) return false;
    }

    return true;
  });

  // Sort results cleanly without mutating original array
  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case "bill_desc":
        return b.maxBillAmount - a.maxBillAmount || b.totalSpent - a.totalSpent;
      case "visits_desc":
        return b.visitCount - a.visitCount || b.totalSpent - a.totalSpent;
      case "recent_desc": {
        const ta = a.lastVisitDate ? new Date(a.lastVisitDate).getTime() : 0;
        const tb = b.lastVisitDate ? new Date(b.lastVisitDate).getTime() : 0;
        return tb - ta;
      }
      case "recent_asc": {
        const ta = a.lastVisitDate ? new Date(a.lastVisitDate).getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.lastVisitDate ? new Date(b.lastVisitDate).getTime() : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      }
      case "name_asc":
        return a.name.localeCompare(b.name);
      case "value_desc":
      default:
        return b.totalSpent - a.totalSpent || b.visitCount - a.visitCount;
    }
  });
}
