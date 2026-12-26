import { Customer, Invoice, InvoiceItem, Staff, StaffPerformanceSummary, DiscountType } from "@/types";
import { CustomerVisitFilter, matchesCustomerVisitFilter, normalizePhoneNumber } from "./customerUtils";
import { isSalonMembershipItem } from "./membershipUtils";

export function calculateItemTotal(
  unitPrice: number,
  quantity: number,
  discount: number = 0
): number {
  const base = Math.max(0, unitPrice) * Math.max(1, quantity);
  return Math.max(0, base - Math.max(0, discount));
}

export function calculateInvoiceTotals(params: {
  items: InvoiceItem[];
  discountType: DiscountType;
  discountValue: number;
  taxEnabled: boolean;
  taxRate: number;
  loyaltyDiscountAmount?: number;
}) {
  const { items, discountType, discountValue, taxEnabled, taxRate, loyaltyDiscountAmount = 0 } = params;

  // Breakdown by item type: Services & Packages vs Retail Products
  const servicesSubtotal = items
    .filter((item) => item.item_type !== "product")
    .reduce((sum, item) => sum + (item.total_price || 0), 0);

  const productsSubtotal = items
    .filter((item) => item.item_type === "product")
    .reduce((sum, item) => sum + (item.total_price || 0), 0);

  // Subtotal = Sum of all line item totals
  const subtotal = items.reduce((sum, item) => sum + (item.total_price || 0), 0);

  // Discount calculation
  let discountAmount = 0;
  if (discountType === "percentage") {
    const pct = Math.min(100, Math.max(0, discountValue));
    discountAmount = (subtotal * pct) / 100;
  } else {
    discountAmount = Math.min(subtotal, Math.max(0, discountValue));
  }

  const safeLoyaltyDiscount = Math.min(
    Math.max(0, subtotal - discountAmount),
    Math.max(0, Number(loyaltyDiscountAmount) || 0)
  );

  // Taxable amount
  const taxableAmount = Math.max(0, subtotal - discountAmount - safeLoyaltyDiscount);

  // Tax calculation
  const taxAmount = taxEnabled ? (taxableAmount * Math.max(0, taxRate)) / 100 : 0;

  // Grand Total rounded to nearest integer / standard currency
  const grandTotal = Math.max(0, Math.round(taxableAmount + taxAmount));

  // Salon Membership fee is never reduced by bill-level discount unless bill discount exceeds all other items
  const membershipSubtotal = items
    .filter((item) => isSalonMembershipItem(item))
    .reduce((sum, item) => sum + (item.total_price || 0), 0);
  const retailProductsSubtotal = Math.max(0, productsSubtotal - membershipSubtotal);
  const discountableBase = Math.max(0, subtotal - membershipSubtotal);
  const discountOnDiscountable = Math.min(discountableBase, discountAmount);
  const overflowOnMembership = Math.max(0, discountAmount - discountableBase);

  const servicesNetTotal =
    discountableBase > 0
      ? Math.max(0, servicesSubtotal - discountOnDiscountable * (servicesSubtotal / discountableBase))
      : 0;
  const retailProductsNet =
    discountableBase > 0
      ? Math.max(0, retailProductsSubtotal - discountOnDiscountable * (retailProductsSubtotal / discountableBase))
      : 0;
  const membershipNet = Math.max(0, membershipSubtotal - overflowOnMembership);
  const productsNetTotal = membershipNet + retailProductsNet;

  return {
    subtotal,
    servicesSubtotal,
    productsSubtotal,
    servicesNetTotal,
    productsNetTotal,
    discountAmount,
    loyaltyDiscountAmount: safeLoyaltyDiscount,
    taxableAmount,
    taxAmount,
    grandTotal,
  };
}

/**
 * Calculates the realization factor (net sales / subtotal) for an invoice (or specific item)
 * after overall bill discounts, preserving Salon Membership fee at 100% whenever other items absorb the discount.
 */
export function getInvoiceRealizationFactor(
  invoice: Partial<Invoice>,
  item?: Partial<InvoiceItem>
): number {
  const {
    invoiceSubtotal,
    discountAmount,
    membershipSubtotal,
    discountableBase,
    discountOnDiscountable,
    overflowOnMembership,
  } = getInvoiceItemBreakdownAndDiscount(invoice);

  if (invoiceSubtotal <= 0) return 0;

  if (item && membershipSubtotal > 0) {
    if (isSalonMembershipItem(item)) {
      return membershipSubtotal > 0
        ? Math.max(0, (membershipSubtotal - overflowOnMembership) / membershipSubtotal)
        : 1;
    }
    if (discountableBase > 0) {
      return Math.max(0, (discountableBase - discountOnDiscountable) / discountableBase);
    }
    return 1;
  }

  return Math.max(0, (invoiceSubtotal - discountAmount) / invoiceSubtotal);
}

function getInvoiceItemBreakdownAndDiscount(invoice: Partial<Invoice>) {
  const items = invoice.items || [];
  const itemSum = (list: InvoiceItem[]) =>
    list.reduce(
      (sum, it) =>
        sum +
        (it.total_price !== undefined
          ? it.total_price
          : calculateItemTotal(it.unit_price, it.quantity, it.discount)),
      0
    );

  const computedSubtotal = itemSum(items);
  const invoiceSubtotal =
    invoice.subtotal !== undefined && invoice.subtotal > 0 ? invoice.subtotal : computedSubtotal;

  const discountAmount =
    invoice.discount_amount !== undefined
      ? invoice.discount_amount
      : invoice.discount_type === "percentage"
      ? (invoiceSubtotal * (invoice.discount_value || 0)) / 100
      : Math.min(invoiceSubtotal, invoice.discount_value || 0);

  const serviceItems = items.filter((it) => it.item_type !== "product");
  const productItems = items.filter((it) => it.item_type === "product");
  const membershipItems = productItems.filter((it) => isSalonMembershipItem(it));
  const retailProductItems = productItems.filter((it) => !isSalonMembershipItem(it));

  const servicesSubtotal = itemSum(serviceItems);
  const productsSubtotal = itemSum(productItems);
  const membershipSubtotal = itemSum(membershipItems);
  const retailProductsSubtotal = itemSum(retailProductItems);

  const discountableBase = Math.max(0, invoiceSubtotal - membershipSubtotal);
  const discountOnDiscountable = Math.min(discountableBase, discountAmount);
  const overflowOnMembership = Math.max(0, discountAmount - discountableBase);

  return {
    invoiceSubtotal,
    discountAmount,
    serviceItems,
    productItems,
    servicesSubtotal,
    productsSubtotal,
    membershipSubtotal,
    retailProductsSubtotal,
    discountableBase,
    discountOnDiscountable,
    overflowOnMembership,
  };
}

/**
 * Calculates the actual realized sale price sum of retail products in an invoice,
 * deducting both item-level discounts and any bill-level invoice discount.
 *
 * When Salon Membership is on the bill alongside services/retail products, the bill discount
 * is absorbed by the discountable services/retail items rather than discounting the membership fee.
 */
export function calculateInvoiceProductSaleTotal(invoice: Partial<Invoice>): number {
  if (invoice.status === "void" || (invoice.status as string) === "cancelled") {
    return 0;
  }

  const {
    invoiceSubtotal,
    discountAmount,
    serviceItems,
    productItems,
    productsSubtotal,
    membershipSubtotal,
    retailProductsSubtotal,
    discountableBase,
    discountOnDiscountable,
    overflowOnMembership,
  } = getInvoiceItemBreakdownAndDiscount(invoice);

  if (productItems.length === 0) return 0;

  if (serviceItems.length === 0 && membershipSubtotal === 0) {
    return Math.max(0, productsSubtotal - discountAmount);
  }

  if (invoiceSubtotal <= 0) return 0;

  const membershipNet = Math.max(0, membershipSubtotal - overflowOnMembership);
  const retailNet =
    discountableBase > 0
      ? Math.max(
          0,
          retailProductsSubtotal - discountOnDiscountable * (retailProductsSubtotal / discountableBase)
        )
      : 0;

  return Math.max(0, membershipNet + retailNet);
}

/**
 * Calculates the actual realized sale price sum of services/packages in an invoice,
 * deducting both item-level discounts and any bill-level invoice discount.
 */
export function calculateInvoiceServiceSaleTotal(invoice: Partial<Invoice>): number {
  if (invoice.status === "void" || (invoice.status as string) === "cancelled") {
    return 0;
  }

  const {
    invoiceSubtotal,
    discountAmount,
    serviceItems,
    productItems,
    servicesSubtotal,
    discountableBase,
    discountOnDiscountable,
  } = getInvoiceItemBreakdownAndDiscount(invoice);

  if (serviceItems.length === 0) return 0;

  if (productItems.length === 0) {
    return Math.max(0, servicesSubtotal - discountAmount);
  }

  if (invoiceSubtotal <= 0 || discountableBase <= 0) return 0;
  const serviceDiscountShare = discountOnDiscountable * (servicesSubtotal / discountableBase);
  return Math.max(0, servicesSubtotal - serviceDiscountShare);
}

export interface InvoiceSalesBreakdown {
  servicesCollection: number;
  retailProductsCollection: number;
  membershipCollection: number;
  retailUnitsSold: number;
  membershipCount: number;
}

/**
 * Separates an invoice's realized net collection into three clean buckets:
 * 1. Services Collection (services & packages after bill & loyalty discounts)
 * 2. Retail Products Collection (take-home retail products ONLY, excluding Salon Membership)
 * 3. Membership Collection (Salon Membership fee ONLY)
 */
export function calculateInvoiceSalesBreakdown(invoice: Partial<Invoice>): InvoiceSalesBreakdown {
  if (invoice.status === "void" || (invoice.status as string) === "cancelled") {
    return {
      servicesCollection: 0,
      retailProductsCollection: 0,
      membershipCollection: 0,
      retailUnitsSold: 0,
      membershipCount: 0,
    };
  }

  const {
    invoiceSubtotal,
    serviceItems,
    productItems,
    servicesSubtotal,
    membershipSubtotal,
    retailProductsSubtotal,
    discountableBase,
    discountOnDiscountable,
    overflowOnMembership,
    discountAmount,
  } = getInvoiceItemBreakdownAndDiscount(invoice);

  const retailProductItems = productItems.filter((it) => !isSalonMembershipItem(it));
  const membershipItems = productItems.filter((it) => isSalonMembershipItem(it));

  const retailUnitsSold = retailProductItems.reduce(
    (sum, it) => sum + (Number(it.quantity) || 1),
    0
  );
  const membershipCount = membershipItems.reduce(
    (sum, it) => sum + (Number(it.quantity) || 1),
    0
  );

  if (invoiceSubtotal <= 0) {
    return {
      servicesCollection: 0,
      retailProductsCollection: 0,
      membershipCollection: 0,
      retailUnitsSold,
      membershipCount,
    };
  }

  const loyaltyDiscount = Math.max(0, Number(invoice.loyalty_discount_amount) || 0);

  let servicesAfterBillDiscount = 0;
  let retailAfterBillDiscount = 0;
  let membershipAfterBillDiscount = 0;

  if (serviceItems.length === 0 && membershipItems.length === 0) {
    // Retail-only bill
    retailAfterBillDiscount = Math.max(0, retailProductsSubtotal - discountAmount);
  } else if (productItems.length === 0) {
    // Services-only bill
    servicesAfterBillDiscount = Math.max(0, servicesSubtotal - discountAmount);
  } else {
    membershipAfterBillDiscount = Math.max(0, membershipSubtotal - overflowOnMembership);
    if (discountableBase > 0) {
      servicesAfterBillDiscount = Math.max(
        0,
        servicesSubtotal - discountOnDiscountable * (servicesSubtotal / discountableBase)
      );
      retailAfterBillDiscount = Math.max(
        0,
        retailProductsSubtotal - discountOnDiscountable * (retailProductsSubtotal / discountableBase)
      );
    }
  }

  const servicesCollection = Math.max(0, servicesAfterBillDiscount - loyaltyDiscount);

  return {
    servicesCollection: Math.round(servicesCollection * 100) / 100,
    retailProductsCollection: Math.round(retailAfterBillDiscount * 100) / 100,
    membershipCollection: Math.round(membershipAfterBillDiscount * 100) / 100,
    retailUnitsSold,
    membershipCount,
  };
}


export interface IndividualStaffCommission {
  staffId: string;
  staffName?: string;
  salesVolume: number;
  commission: number;
  ratio: number;
}

export interface LineItemCommission {
  splits: IndividualStaffCommission[];
  primaryStaffId?: string;
  primaryStaffName?: string;
  primaryCommission: number;
  primarySplitRatio: number;
  primarySalesVolume: number;
  secondaryStaffId?: string;
  secondaryStaffName?: string;
  secondaryCommission: number;
  secondarySplitRatio: number;
  secondarySalesVolume: number;
}

export function calculateItemStaffCommissions(
  item: InvoiceItem,
  staffList: Staff[],
  invoiceRealizationFactor: number = 1
): LineItemCommission {
  const isProduct = item.item_type === "product";
  const itemNetTotal =
    item.total_price !== undefined
      ? item.total_price
      : calculateItemTotal(item.unit_price, item.quantity, item.discount);

  // Realized net total for this line item after bill-level discounts
  const realizedItemTotal = itemNetTotal * invoiceRealizationFactor;
  const splits: IndividualStaffCommission[] = [];

  let effectiveSplits = item.staff_splits;
  // If staff_splits is a single-stylist assignment and primary_staff_id is set to a different valid staff member,
  // harmonize staff_splits to match primary_staff_id so a stale split doesn't falsely attribute credit.
  if (
    effectiveSplits &&
    effectiveSplits.length === 1 &&
    item.primary_staff_id &&
    effectiveSplits[0].staff_id !== item.primary_staff_id
  ) {
    const matchedPrimary = staffList.find((s) => s.id === item.primary_staff_id);
    effectiveSplits = [
      {
        ...effectiveSplits[0],
        staff_id: item.primary_staff_id,
        staff_name: matchedPrimary?.name || effectiveSplits[0].staff_name,
      },
    ];
  }

  if (effectiveSplits && effectiveSplits.length > 0) {
    // Process N-Staff Split Assignments
    const totalSplitAmount = effectiveSplits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    effectiveSplits.forEach((split) => {
      const staffMember = staffList.find((s) => s.id === split.staff_id);
      const rawAmount = Number(split.amount) || 0;
      const ratio =
        split.ratio !== undefined && !isNaN(split.ratio)
          ? split.ratio
          : totalSplitAmount > 0
          ? (rawAmount / totalSplitAmount) * 100
          : 100;

      const salesVolume = (realizedItemTotal * ratio) / 100;

      let commission = 0;
      if (staffMember) {
        const rate = isProduct
          ? (staffMember.product_commission_rate ?? staffMember.commission_rate)
          : staffMember.commission_rate;
        const type = isProduct
          ? (staffMember.product_commission_type ?? staffMember.commission_type ?? "percent")
          : (staffMember.commission_type ?? "percent");

        if (type === "fixed") {
          commission =
            itemNetTotal > 0
              ? (rate * item.quantity * (salesVolume / itemNetTotal))
              : (item.unit_price > 0 ? 0 : rate * item.quantity);
        } else {
          commission = (salesVolume * rate) / 100;
        }
      }

      splits.push({
        staffId: split.staff_id,
        staffName: staffMember?.name || split.staff_name,
        salesVolume,
        commission,
        ratio,
      });
    });
  } else {
    // Backwards compatibility with primary and secondary staff
    const primaryStaff = staffList.find((s) => s.id === item.primary_staff_id);
    const secondaryStaff = staffList.find((s) => s.id === item.secondary_staff_id);
    const primaryRatio = item.primary_split_ratio ?? 100;
    const secondaryRatio = item.secondary_split_ratio ?? 0;

    if (primaryStaff) {
      const primarySalesVolume = (realizedItemTotal * primaryRatio) / 100;
      const rate = isProduct
        ? (primaryStaff.product_commission_rate ?? primaryStaff.commission_rate)
        : primaryStaff.commission_rate;
      const type = isProduct
        ? (primaryStaff.product_commission_type ?? primaryStaff.commission_type ?? "percent")
        : (primaryStaff.commission_type ?? "percent");

      let primaryCommission = 0;
      if (type === "fixed") {
        primaryCommission =
          itemNetTotal > 0
            ? rate * item.quantity * (primarySalesVolume / itemNetTotal)
            : (item.unit_price > 0 ? 0 : (rate * item.quantity * primaryRatio) / 100);
      } else {
        primaryCommission = (primarySalesVolume * rate) / 100;
      }

      splits.push({
        staffId: primaryStaff.id,
        staffName: primaryStaff.name,
        salesVolume: primarySalesVolume,
        commission: primaryCommission,
        ratio: primaryRatio,
      });
    }

    if (secondaryStaff) {
      const secondarySalesVolume = (realizedItemTotal * secondaryRatio) / 100;
      const rate = isProduct
        ? (secondaryStaff.product_commission_rate ?? secondaryStaff.commission_rate)
        : secondaryStaff.commission_rate;
      const type = isProduct
        ? (secondaryStaff.product_commission_type ?? secondaryStaff.commission_type ?? "percent")
        : (secondaryStaff.commission_type ?? "percent");

      let secondaryCommission = 0;
      if (type === "fixed") {
        secondaryCommission =
          itemNetTotal > 0
            ? rate * item.quantity * (secondarySalesVolume / itemNetTotal)
            : (item.unit_price > 0 ? 0 : (rate * item.quantity * secondaryRatio) / 100);
      } else {
        secondaryCommission = (secondarySalesVolume * rate) / 100;
      }

      splits.push({
        staffId: secondaryStaff.id,
        staffName: secondaryStaff.name,
        salesVolume: secondarySalesVolume,
        commission: secondaryCommission,
        ratio: secondaryRatio,
      });
    }
  }

  const primary = splits[0];
  const secondary = splits[1];

  return {
    splits,
    primaryStaffId: primary?.staffId,
    primaryStaffName: primary?.staffName,
    primaryCommission: primary?.commission || 0,
    primarySplitRatio: primary?.ratio || 100,
    primarySalesVolume: primary?.salesVolume || 0,
    secondaryStaffId: secondary?.staffId,
    secondaryStaffName: secondary?.staffName,
    secondaryCommission: secondary?.commission || 0,
    secondarySplitRatio: secondary?.ratio || 0,
    secondarySalesVolume: secondary?.salesVolume || 0,
  };
}

export function calculateStaffPerformance(
  invoices: Invoice[],
  staffList: Staff[]
): StaffPerformanceSummary[] {
  const summaryMap = new Map<string, StaffPerformanceSummary>();

  // Initialize for all staff members
  staffList.forEach((staff) => {
    summaryMap.set(staff.id, {
      staff,
      services_count: 0,
      products_count: 0,
      total_sales_generated: 0,
      total_commission_earned: 0,
      invoices_count: 0,
    });
  });

  // Track unique invoice ids per staff to count distinct invoices
  const staffInvoices = new Map<string, Set<string>>();
  staffList.forEach((s) => staffInvoices.set(s.id, new Set()));

  invoices
    .filter((inv) => inv.status !== "void" && (inv.status as string) !== "cancelled")
    .forEach((invoice) => {
      (invoice.items || []).forEach((item) => {
        const itemRealizationFactor = getInvoiceRealizationFactor(invoice, item);
        // PACKAGE COMBO: CREDIT INDIVIDUAL SERVICES TO RESPECTIVE ASSIGNED STYLISTS
        if (
          item.item_type === "package" &&
          item.package_services &&
          item.package_services.length > 0
        ) {
          const itemNetTotal =
            (item.total_price !== undefined
              ? item.total_price
              : calculateItemTotal(item.unit_price, item.quantity, item.discount)) *
            itemRealizationFactor;

          const totalServicesCatalogPrice = item.package_services.reduce(
            (s, ps) => s + (Number(ps.price) || 0),
            0
          );

          item.package_services.forEach((pkgSvc) => {
            const svcWeight =
              totalServicesCatalogPrice > 0
                ? (Number(pkgSvc.price) || 0) / totalServicesCatalogPrice
                : 1 / item.package_services!.length;

            const svcNetSales = itemNetTotal * svcWeight;

            let effectivePkgSplits = pkgSvc.staff_splits;
            // Defensive: If staff_splits is a single-stylist assignment and primary_staff_id is set to a different valid staff member,
            // harmonize staff_splits to match primary_staff_id so a stale split doesn't falsely attribute credit.
            if (
              effectivePkgSplits &&
              effectivePkgSplits.length === 1 &&
              pkgSvc.primary_staff_id &&
              effectivePkgSplits[0].staff_id !== pkgSvc.primary_staff_id
            ) {
              const matchedPrimary = staffList.find((s) => s.id === pkgSvc.primary_staff_id);
              effectivePkgSplits = [
                {
                  ...effectivePkgSplits[0],
                  staff_id: pkgSvc.primary_staff_id,
                  staff_name: matchedPrimary?.name || effectivePkgSplits[0].staff_name,
                },
              ];
            }

            if (effectivePkgSplits && effectivePkgSplits.length > 0) {
              const totalSplitAmount = effectivePkgSplits.reduce(
                (s, x) => s + (Number(x.amount) || 0),
                0
              );

              effectivePkgSplits.forEach((split) => {
                if (summaryMap.has(split.staff_id)) {
                  const staffMember = staffList.find((s) => s.id === split.staff_id);
                  const entry = summaryMap.get(split.staff_id)!;
                  const rawAmount = Number(split.amount) || 0;
                  const ratio =
                    split.ratio !== undefined && !isNaN(split.ratio)
                      ? split.ratio
                      : totalSplitAmount > 0
                      ? (rawAmount / totalSplitAmount) * 100
                      : 100;

                  const svcSales = (svcNetSales * ratio) / 100;
                  let svcCommission = 0;
                  if (staffMember) {
                    const rate = staffMember.commission_rate;
                    const type = staffMember.commission_type ?? "percent";
                    svcCommission =
                      type === "fixed"
                        ? svcNetSales > 0
                          ? (rate * item.quantity * ratio * (svcSales / (itemNetTotal * svcWeight || 1))) / 100
                          : 0
                        : (svcSales * rate) / 100;
                  }

                  entry.services_count += item.quantity;
                  entry.total_sales_generated += svcSales;
                  entry.total_commission_earned += svcCommission;
                  staffInvoices.get(split.staff_id)?.add(invoice.id);
                }
              });
            } else if (pkgSvc.primary_staff_id && summaryMap.has(pkgSvc.primary_staff_id)) {
              const staffMember = staffList.find((s) => s.id === pkgSvc.primary_staff_id);
              const entry = summaryMap.get(pkgSvc.primary_staff_id)!;
              const svcSales = svcNetSales;

              let svcCommission = 0;
              if (staffMember) {
                const rate = staffMember.commission_rate;
                const type = staffMember.commission_type ?? "percent";
                svcCommission =
                  type === "fixed" ? (svcSales > 0 ? rate * item.quantity : 0) : (svcSales * rate) / 100;
              }

              entry.services_count += item.quantity;
              entry.total_sales_generated += svcSales;
              entry.total_commission_earned += svcCommission;
              staffInvoices.get(pkgSvc.primary_staff_id)?.add(invoice.id);
            }
          });
          return;
        }

        // REGULAR SERVICE / PRODUCT COMMISSIONS (N-STAFF SUPPORT)
        const comm = calculateItemStaffCommissions(item, staffList, itemRealizationFactor);
        comm.splits.forEach((split) => {
          if (split.staffId && summaryMap.has(split.staffId)) {
            const entry = summaryMap.get(split.staffId)!;
            if (item.item_type === "service" || item.item_type === "package") {
              entry.services_count += item.quantity;
            } else {
              entry.products_count += item.quantity;
            }
            entry.total_sales_generated += split.salesVolume;
            entry.total_commission_earned += split.commission;
            staffInvoices.get(split.staffId)?.add(invoice.id);
          }
        });
      });
    });

  // Set invoice counts
  summaryMap.forEach((entry, staffId) => {
    entry.invoices_count = staffInvoices.get(staffId)?.size || 0;
  });

  return Array.from(summaryMap.values()).sort(
    (a, b) => b.total_sales_generated - a.total_sales_generated
  );
}

export type GenderBucket = "female" | "male" | "other" | "unspecified";

export interface GenderSalesSummary {
  gender: GenderBucket;
  label: string;
  revenue: number;
  serviceRev: number;
  productRev: number;
  invoiceCount: number;
  clientCount: number;
  avgTicket: number;
  percentage: number;
}

const GENDER_LABELS: Record<GenderBucket, string> = {
  female: "Female",
  male: "Male",
  other: "Other",
  unspecified: "Unspecified",
};

function normalizeGenderBucket(gender?: string | null): GenderBucket {
  if (gender === "female" || gender === "male" || gender === "other") {
    return gender;
  }
  return "unspecified";
}

function getInvoiceClientKey(inv: Partial<Invoice>): string | null {
  const cleanPhone = normalizePhoneNumber(inv.customer_phone);
  if (cleanPhone && cleanPhone.length >= 7) {
    return cleanPhone;
  }
  if (inv.customer_name && inv.customer_name.toLowerCase() !== "walk-in guest") {
    return `inv_${inv.id || inv.invoice_number || inv.customer_name}`;
  }
  return null;
}

/**
 * Computes sales distribution across genders (Female, Male, Other, Unspecified),
 * resolving customer gender from invoice metadata or the CRM customer profile and
 * honoring item/package-level `guest_gender` tags when present.
 */
export function calculateGenderSalesDistribution(
  invoices: Invoice[],
  customers: Customer[] = []
): GenderSalesSummary[] {
  const genderById = new Map<string, GenderBucket>();
  const genderByPhone = new Map<string, GenderBucket>();

  customers.forEach((c) => {
    const g = normalizeGenderBucket(c.gender);
    if (g === "unspecified") return;
    if (c.id) genderById.set(c.id, g);
    const phone = normalizePhoneNumber(c.phone);
    if (phone && phone.length >= 7) {
      genderByPhone.set(phone, g);
    }
  });

  const buckets: Record<
    GenderBucket,
    {
      revenue: number;
      serviceRev: number;
      productRev: number;
      invoiceIds: Set<string>;
      clientKeys: Set<string>;
    }
  > = {
    female: { revenue: 0, serviceRev: 0, productRev: 0, invoiceIds: new Set(), clientKeys: new Set() },
    male: { revenue: 0, serviceRev: 0, productRev: 0, invoiceIds: new Set(), clientKeys: new Set() },
    other: { revenue: 0, serviceRev: 0, productRev: 0, invoiceIds: new Set(), clientKeys: new Set() },
    unspecified: { revenue: 0, serviceRev: 0, productRev: 0, invoiceIds: new Set(), clientKeys: new Set() },
  };

  invoices.forEach((inv, idx) => {
    if (!inv || inv.status === "void" || (inv.status as string) === "cancelled") return;

    const invKey = inv.id || inv.invoice_number || `idx_${idx}`;
    const invGrandTotal = Number(inv.grand_total) || 0;
    const primaryClientKey = getInvoiceClientKey(inv);

    const directGender = normalizeGenderBucket(inv.customer_gender);
    const phoneKey = normalizePhoneNumber(inv.customer_phone);
    const baseGender: GenderBucket =
      directGender !== "unspecified"
        ? directGender
        : (inv.customer_id && genderById.get(inv.customer_id)) ||
          (phoneKey.length >= 7 && genderByPhone.get(phoneKey)) ||
          "unspecified";

    const slices: Array<{
      gender: GenderBucket;
      isProduct: boolean;
      netAmount: number;
      clientKey: string | null;
    }> = [];

    (inv.items || []).forEach((it) => {
      const rawItemTotal =
        it.total_price !== undefined
          ? Number(it.total_price) || 0
          : calculateItemTotal(it.unit_price || 0, it.quantity || 1, it.discount || 0);
      const itemNet = rawItemTotal * getInvoiceRealizationFactor(inv, it);
      const itemGuestGender = normalizeGenderBucket(it.guest_gender);

      const getGuestClientKey = (guestPhone?: string, guestName?: string): string | null => {
        const cleanGPhone = normalizePhoneNumber(guestPhone);
        if (cleanGPhone && cleanGPhone.length >= 7) return cleanGPhone;
        if (guestName && guestName.trim()) return `guest_${invKey}_${guestName.trim().toLowerCase()}`;
        return primaryClientKey;
      };

      if (it.item_type === "package" && it.package_services && it.package_services.length > 0) {
        const totalPkgCatalog = it.package_services.reduce((s, ps) => s + (Number(ps.price) || 0), 0);
        it.package_services.forEach((ps) => {
          const svcWeight =
            totalPkgCatalog > 0
              ? (Number(ps.price) || 0) / totalPkgCatalog
              : 1 / it.package_services!.length;
          const psGender = normalizeGenderBucket(ps.guest_gender);
          const resolvedGender =
            psGender !== "unspecified"
              ? psGender
              : itemGuestGender !== "unspecified"
              ? itemGuestGender
              : baseGender;
          const clientKey =
            psGender !== "unspecified"
              ? getGuestClientKey(ps.guest_phone || it.guest_phone, ps.guest_name || it.guest_name)
              : itemGuestGender !== "unspecified"
              ? getGuestClientKey(it.guest_phone, it.guest_name)
              : primaryClientKey;

          slices.push({
            gender: resolvedGender,
            isProduct: false,
            netAmount: itemNet * svcWeight,
            clientKey,
          });
        });
        return;
      }

      const resolvedGender = itemGuestGender !== "unspecified" ? itemGuestGender : baseGender;
      const clientKey =
        itemGuestGender !== "unspecified"
          ? getGuestClientKey(it.guest_phone, it.guest_name)
          : primaryClientKey;

      slices.push({
        gender: resolvedGender,
        isProduct: it.item_type === "product",
        netAmount: itemNet,
        clientKey,
      });
    });

    const totalSliceNet = slices.reduce((sum, sl) => sum + sl.netAmount, 0);

    if (slices.length > 0 && totalSliceNet > 0) {
      slices.forEach((sl) => {
        const bucket = buckets[sl.gender];
        bucket.revenue += invGrandTotal * (sl.netAmount / totalSliceNet);
        if (sl.isProduct) {
          bucket.productRev += sl.netAmount;
        } else {
          bucket.serviceRev += sl.netAmount;
        }
        bucket.invoiceIds.add(invKey);
        if (sl.clientKey) {
          bucket.clientKeys.add(sl.clientKey);
        }
      });
    } else {
      const bucket = buckets[baseGender];
      bucket.revenue += invGrandTotal;
      bucket.invoiceIds.add(invKey);
      if (primaryClientKey) {
        bucket.clientKeys.add(primaryClientKey);
      }
    }
  });

  const totalRevenue = (Object.keys(buckets) as GenderBucket[]).reduce(
    (sum, g) => sum + buckets[g].revenue,
    0
  );

  const orderedGenders: GenderBucket[] = ["female", "male", "other", "unspecified"];
  return orderedGenders.map((g) => {
    const b = buckets[g];
    const invoiceCount = b.invoiceIds.size;
    return {
      gender: g,
      label: GENDER_LABELS[g],
      revenue: b.revenue,
      serviceRev: b.serviceRev,
      productRev: b.productRev,
      invoiceCount,
      clientCount: b.clientKeys.size,
      avgTicket: invoiceCount > 0 ? Math.round(b.revenue / invoiceCount) : 0,
      percentage: totalRevenue > 0 ? (b.revenue / totalRevenue) * 100 : 0,
    };
  });
}

export interface CustomerClientLookup {
  customerById: Map<string, Customer>;
  customerByPhone: Map<string, Customer>;
  invoiceCountByClientKey: Map<string, number>;
}

export interface InvoiceClientMeta {
  gender: GenderBucket;
  totalVisits: number;
  clientKey: string | null;
}

/**
 * Builds fast lookup maps from CRM customers and loaded invoices so analytics
 * filters and retention breakdowns resolve customer gender and visit count consistently.
 */
export function buildCustomerClientLookup(
  customers: Customer[] = [],
  referenceInvoices: Invoice[] = []
): CustomerClientLookup {
  const customerById = new Map<string, Customer>();
  const customerByPhone = new Map<string, Customer>();

  customers.forEach((c) => {
    if (!c) return;
    if (c.id) customerById.set(c.id, c);
    const phone = normalizePhoneNumber(c.phone);
    if (phone && phone.length >= 7 && !customerByPhone.has(phone)) {
      customerByPhone.set(phone, c);
    }
  });

  const invoiceCountByClientKey = new Map<string, number>();
  referenceInvoices.forEach((inv) => {
    if (!inv || inv.status === "void" || (inv.status as string) === "cancelled") return;
    const key = inv.customer_id
      ? `id:${inv.customer_id}`
      : (() => {
          const p = normalizePhoneNumber(inv.customer_phone);
          return p && p.length >= 7 ? `phone:${p}` : null;
        })();
    if (key) {
      invoiceCountByClientKey.set(key, (invoiceCountByClientKey.get(key) || 0) + 1);
    }
  });

  return { customerById, customerByPhone, invoiceCountByClientKey };
}

export function resolveInvoiceClientMeta(
  inv: Partial<Invoice>,
  lookup: CustomerClientLookup
): InvoiceClientMeta {
  const phoneKey = normalizePhoneNumber(inv.customer_phone);
  const matchedCustomer =
    (inv.customer_id ? lookup.customerById.get(inv.customer_id) : undefined) ||
    (phoneKey.length >= 7 ? lookup.customerByPhone.get(phoneKey) : undefined);

  const directGender = normalizeGenderBucket(inv.customer_gender);
  const customerGender = normalizeGenderBucket(matchedCustomer?.gender);
  const gender: GenderBucket = directGender !== "unspecified" ? directGender : customerGender;

  const byIdCount = inv.customer_id ? lookup.invoiceCountByClientKey.get(`id:${inv.customer_id}`) || 0 : 0;
  const byPhoneCount = phoneKey.length >= 7 ? lookup.invoiceCountByClientKey.get(`phone:${phoneKey}`) || 0 : 0;
  const totalVisits = Math.max(Number(matchedCustomer?.total_visits) || 0, byIdCount, byPhoneCount, 1);

  return {
    gender,
    totalVisits,
    clientKey: getInvoiceClientKey(inv),
  };
}

export function matchesInvoiceClientSegment(
  inv: Partial<Invoice>,
  lookup: CustomerClientLookup,
  filters: {
    genderFilter: "all" | GenderBucket;
    visitFilter: CustomerVisitFilter;
    customMinVisits?: number;
  }
): boolean {
  const meta = resolveInvoiceClientMeta(inv, lookup);
  if (filters.genderFilter !== "all" && meta.gender !== filters.genderFilter) {
    return false;
  }
  if (!matchesCustomerVisitFilter({ total_visits: meta.totalVisits }, filters.visitFilter, filters.customMinVisits)) {
    return false;
  }
  return true;
}

export type VisitTierKey = "0" | "1" | "2" | "3-4" | "5+";

export interface VisitTierBreakdown {
  tier: VisitTierKey;
  label: string;
  crmClientCount: number;
  periodClientCount: number;
  periodInvoiceCount: number;
  periodRevenue: number;
  periodRevenueShare: number;
}

export interface VisitRetentionAnalytics {
  crmTotalCustomers: number;
  crmVisitedCustomers: number;
  crmRepeatCustomers: number;
  crmRetentionRate: number;
  crmRepeatFemale: number;
  crmRepeatMale: number;
  crmRepeatOtherOrUnspecified: number;
  crmFemaleTotal: number;
  crmMaleTotal: number;
  periodClientsServed: number;
  periodRepeatClients: number;
  periodRepeatRevenue: number;
  periodRepeatRevenueShare: number;
  tiers: VisitTierBreakdown[];
}

function getVisitTierKey(visits: number): VisitTierKey {
  if (visits <= 0) return "0";
  if (visits === 1) return "1";
  if (visits === 2) return "2";
  if (visits <= 4) return "3-4";
  return "5+";
}

/**
 * Computes CRM repeat/retention metrics (total, male/female repeat, visit brackets)
 * alongside selected-timeframe client and revenue distribution by visit frequency.
 */
export function calculateVisitRetentionAnalytics(
  timeframeInvoices: Invoice[],
  unifiedCustomers: Customer[],
  referenceInvoices?: Invoice[]
): VisitRetentionAnalytics {
  const lookup = buildCustomerClientLookup(unifiedCustomers, referenceInvoices || timeframeInvoices);

  const crmCountByTier: Record<VisitTierKey, number> = { "0": 0, "1": 0, "2": 0, "3-4": 0, "5+": 0 };
  let crmVisitedCustomers = 0;
  let crmRepeatCustomers = 0;
  let crmRepeatFemale = 0;
  let crmRepeatMale = 0;
  let crmRepeatOtherOrUnspecified = 0;
  let crmFemaleTotal = 0;
  let crmMaleTotal = 0;

  unifiedCustomers.forEach((c) => {
    const visits = Number(c.total_visits) || 0;
    const g = normalizeGenderBucket(c.gender);
    if (g === "female") crmFemaleTotal += 1;
    else if (g === "male") crmMaleTotal += 1;

    const tier = getVisitTierKey(visits);
    crmCountByTier[tier] += 1;

    if (visits >= 1) crmVisitedCustomers += 1;
    if (visits > 1) {
      crmRepeatCustomers += 1;
      if (g === "female") crmRepeatFemale += 1;
      else if (g === "male") crmRepeatMale += 1;
      else crmRepeatOtherOrUnspecified += 1;
    }
  });

  const periodStats: Record<
    VisitTierKey,
    { clients: Set<string>; invoices: number; revenue: number }
  > = {
    "0": { clients: new Set(), invoices: 0, revenue: 0 },
    "1": { clients: new Set(), invoices: 0, revenue: 0 },
    "2": { clients: new Set(), invoices: 0, revenue: 0 },
    "3-4": { clients: new Set(), invoices: 0, revenue: 0 },
    "5+": { clients: new Set(), invoices: 0, revenue: 0 },
  };

  const allPeriodClients = new Set<string>();
  const repeatPeriodClients = new Set<string>();
  let totalPeriodRevenue = 0;
  let periodRepeatRevenue = 0;

  timeframeInvoices.forEach((inv, idx) => {
    if (!inv || inv.status === "void" || (inv.status as string) === "cancelled") return;
    const meta = resolveInvoiceClientMeta(inv, lookup);
    const tier = getVisitTierKey(meta.totalVisits);
    const rev = Number(inv.grand_total) || 0;
    const clientId = meta.clientKey || `inv_${inv.id || inv.invoice_number || idx}`;

    periodStats[tier].invoices += 1;
    periodStats[tier].revenue += rev;
    periodStats[tier].clients.add(clientId);

    allPeriodClients.add(clientId);
    totalPeriodRevenue += rev;

    if (meta.totalVisits > 1) {
      repeatPeriodClients.add(clientId);
      periodRepeatRevenue += rev;
    }
  });

  const tierMeta: Array<{ tier: VisitTierKey; label: string }> = [
    { tier: "1", label: "1 Visit (First-Time)" },
    { tier: "2", label: "2 Visits (Returning)" },
    { tier: "3-4", label: "3–4 Visits (Regular)" },
    { tier: "5+", label: "5+ Visits (VIP)" },
    { tier: "0", label: "0 Visits (CRM Only)" },
  ];

  const tiers: VisitTierBreakdown[] = tierMeta.map(({ tier, label }) => {
    const p = periodStats[tier];
    return {
      tier,
      label,
      crmClientCount: crmCountByTier[tier],
      periodClientCount: p.clients.size,
      periodInvoiceCount: p.invoices,
      periodRevenue: p.revenue,
      periodRevenueShare: totalPeriodRevenue > 0 ? (p.revenue / totalPeriodRevenue) * 100 : 0,
    };
  });

  return {
    crmTotalCustomers: unifiedCustomers.length,
    crmVisitedCustomers,
    crmRepeatCustomers,
    crmRetentionRate: crmVisitedCustomers > 0 ? (crmRepeatCustomers / crmVisitedCustomers) * 100 : 0,
    crmRepeatFemale,
    crmRepeatMale,
    crmRepeatOtherOrUnspecified,
    crmFemaleTotal,
    crmMaleTotal,
    periodClientsServed: allPeriodClients.size,
    periodRepeatClients: repeatPeriodClients.size,
    periodRepeatRevenue,
    periodRepeatRevenueShare: totalPeriodRevenue > 0 ? (periodRepeatRevenue / totalPeriodRevenue) * 100 : 0,
    tiers,
  };
}
