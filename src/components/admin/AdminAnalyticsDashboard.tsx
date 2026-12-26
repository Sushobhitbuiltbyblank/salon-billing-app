"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useApp } from "@/context/AppContext";
import { Expense, Invoice } from "@/types";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";
import { CustomerVisitFilter, normalizePhoneNumber, unifyCustomerList } from "@/lib/customerUtils";
import {
  formatMonthKey,
  getAvailableAnalyticsYears,
  getMonthKeyBounds,
  MONTH_OPTIONS,
  parseMonthKey,
} from "@/lib/salesAnalytics";
import {
  buildCustomerClientLookup,
  calculateGenderSalesDistribution,
  calculateInvoiceSalesBreakdown,
  calculateVisitRetentionAnalytics,
  GenderBucket,
  getInvoiceRealizationFactor,
  matchesInvoiceClientSegment,
} from "@/lib/calculations";
import {
  BarChart3,
  TrendingUp,
  DollarSign,
  Receipt,
  Users,
  Wallet,
  Percent,
  Download,
  Printer,
  Calendar,
  Sparkles,
  ShoppingBag,
  Scissors,
  Layers,
  ArrowUpRight,
  CreditCard,
  QrCode,
  Banknote,
  Award,
  Filter,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Database,
} from "lucide-react";

type AnalyticsTimeframe =
  | "quarter"
  | "month"
  | "last_month"
  | "select_month"
  | "30days"
  | "7days"
  | "today"
  | "year"
  | "custom"
  | "all";

function parseLocalDateStartMs(dateStr: string): number {
  if (!dateStr) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr}T00:00:00`).getTime();
  }
  return new Date(dateStr).getTime();
}

function parseLocalDateEndMs(dateStr: string): number {
  if (!dateStr) return Infinity;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr}T23:59:59.999`).getTime();
  }
  return new Date(dateStr).getTime();
}

export function AdminAnalyticsDashboard() {
  const {
    invoices,
    expenses,
    customers,
    catalog,
    staff,
    categories,
    settings,
    fetchAnalyticsData,
    quarterWindowStartIso,
  } = useApp();

  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>("quarter");

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => {
    const now = new Date();
    return formatMonthKey(now.getFullYear(), now.getMonth());
  });
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");
  const [genderFilter, setGenderFilter] = useState<"all" | GenderBucket>("all");
  const [visitFilter, setVisitFilter] = useState<CustomerVisitFilter>("all");
  const [customMinVisits, setCustomMinVisits] = useState<number>(2);

  // ON-DEMAND HISTORICAL DATA CACHE (LOADED ONLY WHEN USER REQUESTS > 1 QUARTER)
  const [remoteDataset, setRemoteDataset] = useState<{
    key: string;
    invoices: Invoice[];
    expenses: Expense[];
  } | null>(null);
  const [isLoadingRemote, setIsLoadingRemote] = useState<boolean>(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const remoteCacheRef = useRef<Map<string, { invoices: Invoice[]; expenses: Expense[] }>>(new Map());
  const requestSeqRef = useRef<number>(0);

  const quarterWindowStartMs = useMemo(
    () => new Date(quarterWindowStartIso).getTime(),
    [quarterWindowStartIso]
  );

  const availableYears = useMemo(() => getAvailableAnalyticsYears(), []);
  const { year: selectedYear, month: selectedMonthIndex } = useMemo(
    () => parseMonthKey(selectedMonthKey),
    [selectedMonthKey]
  );
  const selectedMonthBounds = useMemo(() => getMonthKeyBounds(selectedMonthKey), [selectedMonthKey]);

  // Determine whether the active timeframe requires fetching older records beyond the cached 1-quarter window
  const remoteRequestSpec = useMemo<{
    needsRemote: boolean;
    cacheKey: string;
    startDate?: string;
    endDate?: string;
  }>(() => {
    const now = new Date();
    if (timeframe === "all") {
      return { needsRemote: true, cacheKey: "all" };
    }
    if (timeframe === "select_month") {
      if (selectedMonthBounds.startMs < quarterWindowStartMs) {
        return {
          needsRemote: true,
          cacheKey: `month:${selectedMonthKey}`,
          startDate: selectedMonthBounds.startIso,
          endDate: selectedMonthBounds.endIso,
        };
      }
      return { needsRemote: false, cacheKey: "quarter" };
    }
    if (timeframe === "year") {
      const startOfYear = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      if (startOfYear.getTime() < quarterWindowStartMs) {
        return {
          needsRemote: true,
          cacheKey: `year:${now.getFullYear()}`,
          startDate: startOfYear.toISOString(),
          endDate: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString(),
        };
      }
      return { needsRemote: false, cacheKey: "quarter" };
    }
    if (timeframe === "custom" && customStartDate) {
      const customStartMs = parseLocalDateStartMs(customStartDate);
      if (customStartMs < quarterWindowStartMs) {
        const endIso = customEndDate
          ? new Date(`${customEndDate}T23:59:59.999`).toISOString()
          : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
        return {
          needsRemote: true,
          cacheKey: `custom:${customStartDate}:${customEndDate || "now"}`,
          startDate: new Date(`${customStartDate}T00:00:00`).toISOString(),
          endDate: endIso,
        };
      }
    }
    return { needsRemote: false, cacheKey: "quarter" };
  }, [
    timeframe,
    selectedMonthKey,
    selectedMonthBounds.startMs,
    selectedMonthBounds.startIso,
    selectedMonthBounds.endIso,
    customStartDate,
    customEndDate,
    quarterWindowStartMs,
  ]);

  const loadRemoteRange = useCallback(
    async (forceRefresh = false) => {
      if (!remoteRequestSpec.needsRemote) {
        setRemoteError(null);
        return;
      }

      const { cacheKey, startDate, endDate } = remoteRequestSpec;

      if (forceRefresh) {
        remoteCacheRef.current.delete("all");
        remoteCacheRef.current.delete(cacheKey);
      } else {
        const fullAllCache = remoteCacheRef.current.get("all");
        if (fullAllCache) {
          setRemoteDataset({ key: "all", ...fullAllCache });
          setRemoteError(null);
          return;
        }
        const cached = remoteCacheRef.current.get(cacheKey);
        if (cached) {
          setRemoteDataset({ key: cacheKey, ...cached });
          setRemoteError(null);
          return;
        }
      }

      const seq = ++requestSeqRef.current;
      setIsLoadingRemote(true);
      setRemoteError(null);

      try {
        const result = await fetchAnalyticsData(
          cacheKey === "all" ? undefined : { startDate, endDate }
        );
        if (seq !== requestSeqRef.current) return;

        remoteCacheRef.current.set(cacheKey, result);
        setRemoteDataset({ key: cacheKey, ...result });
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        console.error("Failed to load on-demand analytics history:", err);
        setRemoteError("Could not load full historical records from server. Showing cached 1-quarter data.");
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoadingRemote(false);
        }
      }
    },
    [remoteRequestSpec, fetchAnalyticsData]
  );

  useEffect(() => {
    if (remoteRequestSpec.needsRemote) {
      loadRemoteRange(false);
    } else {
      setRemoteError(null);
    }
  }, [remoteRequestSpec, loadRemoteRange]);

  // Combine pre-quarter on-demand historical records with live 1-quarter AppContext records
  const { activeInvoices, activeExpenses } = useMemo(() => {
    if (!remoteRequestSpec.needsRemote || !remoteDataset) {
      return { activeInvoices: invoices, activeExpenses: expenses };
    }

    const invMap = new Map<string, Invoice>();
    remoteDataset.invoices.forEach((inv) => {
      const invMs = inv.created_at ? new Date(inv.created_at).getTime() : 0;
      if (invMs < quarterWindowStartMs) {
        const key = inv.id || inv.invoice_number;
        if (key) invMap.set(key, inv);
      }
    });
    invoices.forEach((inv) => {
      const key = inv.id || inv.invoice_number;
      if (key) invMap.set(key, inv);
    });

    const expMap = new Map<string, Expense>();
    remoteDataset.expenses.forEach((exp) => {
      const expMs = parseLocalDateStartMs(exp.expense_date);
      if (expMs < quarterWindowStartMs) {
        expMap.set(exp.id, exp);
      }
    });
    expenses.forEach((exp) => {
      expMap.set(exp.id, exp);
    });

    return {
      activeInvoices: Array.from(invMap.values()),
      activeExpenses: Array.from(expMap.values()),
    };
  }, [remoteRequestSpec.needsRemote, remoteDataset, invoices, expenses, quarterWindowStartMs]);

  const unifiedCustomers = useMemo(
    () => unifyCustomerList(customers, activeInvoices),
    [customers, activeInvoices]
  );

  const clientLookup = useMemo(
    () => buildCustomerClientLookup(unifiedCustomers, activeInvoices),
    [unifiedCustomers, activeInvoices]
  );

  // FILTER INVOICES & EXPENSES BASED ON SELECTED TIMEFRAME + GENDER/VISIT SEGMENT
  const { filteredInvoices, filteredExpenses } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOf7Days = new Date(now.getTime() - 7 * 86400000).getTime();
    const startOf30Days = new Date(now.getTime() - 30 * 86400000).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
    const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime();
    const currentQuarter = Math.floor(now.getMonth() / 3);
    const startOfQuarter = new Date(now.getFullYear(), currentQuarter * 3, 1).getTime();
    const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();

    const matchesTimeframe = (timestampMs: number) => {
      if (timeframe === "today") return timestampMs >= startOfToday;
      if (timeframe === "7days") return timestampMs >= startOf7Days;
      if (timeframe === "30days") return timestampMs >= startOf30Days;
      if (timeframe === "month") return timestampMs >= startOfMonth;
      if (timeframe === "last_month") return timestampMs >= startOfLastMonth && timestampMs <= endOfLastMonth;
      if (timeframe === "select_month") {
        return timestampMs >= selectedMonthBounds.startMs && timestampMs <= selectedMonthBounds.endMs;
      }
      if (timeframe === "quarter") return timestampMs >= startOfQuarter;
      if (timeframe === "year") return timestampMs >= startOfYear;
      if (timeframe === "custom") {
        if (customStartDate && timestampMs < parseLocalDateStartMs(customStartDate)) return false;
        if (customEndDate && timestampMs > parseLocalDateEndMs(customEndDate)) return false;
        return true;
      }
      return true; // "all"
    };

    const hasSegmentFilter = genderFilter !== "all" || visitFilter !== "all";

    const fInvoices = activeInvoices.filter((inv) => {
      if (inv.status === "void") return false;
      const invTime = new Date(inv.created_at).getTime();
      if (!matchesTimeframe(invTime)) return false;
      if (hasSegmentFilter) {
        return matchesInvoiceClientSegment(inv, clientLookup, {
          genderFilter,
          visitFilter,
          customMinVisits,
        });
      }
      return true;
    });

    const fExpenses = activeExpenses.filter((exp) => {
      const expTime = parseLocalDateStartMs(exp.expense_date);
      return matchesTimeframe(expTime);
    });

    return { filteredInvoices: fInvoices, filteredExpenses: fExpenses };
  }, [
    activeInvoices,
    activeExpenses,
    timeframe,
    selectedMonthBounds.startMs,
    selectedMonthBounds.endMs,
    customStartDate,
    customEndDate,
    genderFilter,
    visitFilter,
    customMinVisits,
    clientLookup,
  ]);

  // COMPUTE SUMMARY KPIS
  const kpis = useMemo(() => {
    const grossSales = filteredInvoices.reduce((sum, inv) => sum + (inv.grand_total || 0), 0);
    const subtotal = filteredInvoices.reduce((sum, inv) => sum + (inv.subtotal || 0), 0);
    const totalDiscounts = filteredInvoices.reduce((sum, inv) => sum + (inv.discount_amount || 0), 0);
    const totalTaxes = filteredInvoices.reduce((sum, inv) => sum + (inv.tax_amount || 0), 0);
    const totalExpenses = filteredExpenses.reduce((sum, exp) => sum + (exp.amount || 0), 0);

    // COGS & Retail vs Services Breakdown
    // Note: MRP is not purchase price. Since actual purchase price is not tracked yet,
    // retail markup is 2x of purchase cost (i.e. COGS is 50% of the sale price).
    let totalCOGS = 0;
    let servicesRevenue = 0;
    let retailRevenue = 0;
    let membershipRevenue = 0;
    let membershipCount = 0;

    filteredInvoices.forEach((inv) => {
      const b = calculateInvoiceSalesBreakdown(inv);
      servicesRevenue += b.servicesCollection;
      retailRevenue += b.retailProductsCollection;
      membershipRevenue += b.membershipCollection;
      membershipCount += b.membershipCount;
      totalCOGS += b.retailProductsCollection / 2; // Sale price is 2x purchase cost -> COGS = 50% of retail only
    });

    const netProfit = grossSales - totalCOGS - totalExpenses;
    const profitMargin = grossSales > 0 ? ((netProfit / grossSales) * 100).toFixed(1) : "0";

    // Unique clients served: strictly identified by mobile number (or invoice id for separate walk-ins)
    const clientSet = new Set<string>();
    filteredInvoices.forEach((inv) => {
      const cleanPhone = normalizePhoneNumber(inv.customer_phone);
      if (cleanPhone && cleanPhone.length >= 7) {
        clientSet.add(cleanPhone);
      } else if (inv.customer_name && inv.customer_name.toLowerCase() !== "walk-in guest") {
        clientSet.add(`inv_${inv.id}`);
      }
    });

    const avgTicket = filteredInvoices.length > 0 ? Math.round(grossSales / filteredInvoices.length) : 0;

    return {
      grossSales,
      subtotal,
      totalDiscounts,
      totalTaxes,
      totalExpenses,
      totalCOGS,
      servicesRevenue,
      retailRevenue,
      membershipRevenue,
      membershipCount,
      netProfit,
      profitMargin,
      uniqueClients: clientSet.size,
      invoiceCount: filteredInvoices.length,
      avgTicket,
    };
  }, [filteredInvoices, filteredExpenses, catalog]);

  // PAYMENT MODE BREAKDOWN
  const paymentBreakdown = useMemo(() => {
    const counts = { upi: 0, cash: 0, card: 0, split: 0 };
    filteredInvoices.forEach((inv) => {
      if (counts[inv.payment_mode] !== undefined) {
        counts[inv.payment_mode] += inv.grand_total || 0;
      }
    });
    return counts;
  }, [filteredInvoices]);

  // GENDER-WISE SALES DISTRIBUTION
  const genderDistribution = useMemo(
    () => calculateGenderSalesDistribution(filteredInvoices, customers),
    [filteredInvoices, customers]
  );

  const visibleGenderBuckets = useMemo(
    () =>
      genderDistribution.filter(
        (g) => g.gender === "female" || g.gender === "male" || g.invoiceCount > 0 || g.revenue > 0
      ),
    [genderDistribution]
  );

  // CLIENT RETENTION & VISIT FREQUENCY ANALYTICS
  const visitRetention = useMemo(
    () => calculateVisitRetentionAnalytics(filteredInvoices, unifiedCustomers, activeInvoices),
    [filteredInvoices, unifiedCustomers, activeInvoices]
  );

  const crmGenderCounts = useMemo(() => {
    let female = 0;
    let male = 0;
    let other = 0;
    let unspecified = 0;
    unifiedCustomers.forEach((c) => {
      const g = c.gender || "unspecified";
      if (g === "female") female += 1;
      else if (g === "male") male += 1;
      else if (g === "other") other += 1;
      else unspecified += 1;
    });
    return { female, male, other, unspecified };
  }, [unifiedCustomers]);

  // TOP SERVICES & TOP PRODUCTS
  const { topServices, topProducts } = useMemo(() => {
    const sMap = new Map<string, { name: string; count: number; revenue: number }>();
    const pMap = new Map<string, { name: string; count: number; revenue: number }>();

    filteredInvoices.forEach((inv) => {
      inv.items?.forEach((it) => {
        const targetMap = it.item_type === "product" ? pMap : sMap;
        const key = it.item_name;
        const curr = targetMap.get(key) || { name: key, count: 0, revenue: 0 };
        curr.count += it.quantity || 1;
        const itemNet =
          it.total_price !== undefined
            ? it.total_price
            : (it.unit_price || 0) * (it.quantity || 1) - (it.discount || 0);
        curr.revenue += itemNet * getInvoiceRealizationFactor(inv, it);
        targetMap.set(key, curr);
      });
    });

    return {
      topServices: Array.from(sMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 8),
      topProducts: Array.from(pMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 8),
    };
  }, [filteredInvoices]);

  // STAFF REVENUE LEADERBOARD
  const staffLeaderboard = useMemo(() => {
    const staffMap = new Map<
      string,
      { name: string; role: string; color: string; serviceRev: number; productRev: number; totalRev: number; count: number }
    >();

    staff.forEach((st) => {
      staffMap.set(st.id, {
        name: st.name,
        role: st.role || "Stylist",
        color: st.color || "#8b5cf6",
        serviceRev: 0,
        productRev: 0,
        totalRev: 0,
        count: 0,
      });
    });

    filteredInvoices.forEach((inv) => {
      const invSubtotal =
        inv.subtotal !== undefined && inv.subtotal > 0
          ? inv.subtotal
          : (inv.items || []).reduce((sum, it) => sum + (it.total_price || 0), 0);

      const discountAmt =
        inv.discount_amount !== undefined
          ? inv.discount_amount
          : inv.discount_type === "percentage"
          ? (invSubtotal * (inv.discount_value || 0)) / 100
          : Math.min(invSubtotal, inv.discount_value || 0);

      const invoiceRealizationFactor =
        invSubtotal > 0
          ? Math.max(0, (invSubtotal - discountAmt) / invSubtotal)
          : invSubtotal === 0
          ? 0
          : 1;

      inv.items?.forEach((it) => {
        // PACKAGE COMBO: CREDIT INDIVIDUAL SERVICES PROPORTIONALLY
        if (it.item_type === "package" && it.package_services && it.package_services.length > 0) {
          const itemNetTotal = (it.total_price || 0) * invoiceRealizationFactor;
          const totalServicesCatalogPrice = it.package_services.reduce(
            (s, ps) => s + (Number(ps.price) || 0),
            0
          );

          it.package_services.forEach((pkgSvc) => {
            const svcWeight =
              totalServicesCatalogPrice > 0
                ? (Number(pkgSvc.price) || 0) / totalServicesCatalogPrice
                : 1 / it.package_services!.length;
            const svcNetSales = itemNetTotal * svcWeight;

            if (pkgSvc.staff_splits && pkgSvc.staff_splits.length > 0) {
              const totalSplitAmount = pkgSvc.staff_splits.reduce((s, x) => s + (Number(x.amount) || 0), 0);
              pkgSvc.staff_splits.forEach((split) => {
                if (split.staff_id && staffMap.has(split.staff_id)) {
                  const entry = staffMap.get(split.staff_id)!;
                  const rawAmount = Number(split.amount) || 0;
                  const ratio =
                    split.ratio !== undefined && !isNaN(split.ratio)
                      ? split.ratio
                      : totalSplitAmount > 0
                      ? (rawAmount / totalSplitAmount) * 100
                      : 100;
                  const itemRev = (svcNetSales * ratio) / 100;
                  entry.serviceRev += itemRev;
                  entry.totalRev += itemRev;
                  entry.count += 1;
                }
              });
            } else if (pkgSvc.primary_staff_id && staffMap.has(pkgSvc.primary_staff_id)) {
              const entry = staffMap.get(pkgSvc.primary_staff_id)!;
              const itemRev = svcNetSales;
              entry.serviceRev += itemRev;
              entry.totalRev += itemRev;
              entry.count += 1;
            }
          });
          return;
        }

        // REGULAR ITEMS (SERVICE OR PRODUCT)
        const realizedItemTotal = (it.total_price || 0) * invoiceRealizationFactor;
        if (it.staff_splits && it.staff_splits.length > 0) {
          const totalSplitAmount = it.staff_splits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
          it.staff_splits.forEach((split) => {
            if (split.staff_id && staffMap.has(split.staff_id)) {
              const entry = staffMap.get(split.staff_id)!;
              const rawAmount = Number(split.amount) || 0;
              const ratio =
                split.ratio !== undefined && !isNaN(split.ratio)
                  ? split.ratio
                  : totalSplitAmount > 0
                  ? (rawAmount / totalSplitAmount) * 100
                  : 100;
              const itemRev = (realizedItemTotal * ratio) / 100;

              if (it.item_type === "product") {
                entry.productRev += itemRev;
              } else {
                entry.serviceRev += itemRev;
              }
              entry.totalRev += itemRev;
              entry.count += 1;
            }
          });
        } else {
          if (it.primary_staff_id && staffMap.has(it.primary_staff_id)) {
            const entry = staffMap.get(it.primary_staff_id)!;
            const ratio = (it.primary_split_ratio || 100) / 100;
            const itemRev = realizedItemTotal * ratio;

            if (it.item_type === "product") {
              entry.productRev += itemRev;
            } else {
              entry.serviceRev += itemRev;
            }
            entry.totalRev += itemRev;
            entry.count += 1;
          }

          if (it.secondary_staff_id && staffMap.has(it.secondary_staff_id)) {
            const entry = staffMap.get(it.secondary_staff_id)!;
            const ratio = (it.secondary_split_ratio || 0) / 100;
            const itemRev = realizedItemTotal * ratio;

            if (it.item_type === "product") {
              entry.productRev += itemRev;
            } else {
              entry.serviceRev += itemRev;
            }
            entry.totalRev += itemRev;
            entry.count += 1;
          }
        }
      });
    });

    return Array.from(staffMap.values()).sort((a, b) => b.totalRev - a.totalRev);
  }, [filteredInvoices, staff]);

  const timeframeLabel =
    timeframe === "all"
      ? "All Time (On Demand)"
      : timeframe === "quarter"
      ? "This Quarter (1Q)"
      : timeframe === "select_month"
      ? selectedMonthBounds.label
      : timeframe.toUpperCase();

  // EXPORT MASTER ANALYTICS CSV
  const handleExportCSV = () => {
    const rows = [
      ["METRIC", "VALUE"],
      ["Timeframe", timeframeLabel],
      ["Gross Sales", kpis.grossSales],
      ["Total Invoices Settled", kpis.invoiceCount],
      ["Unique Clients Served", kpis.uniqueClients],
      ["Services Revenue", kpis.servicesRevenue],
      ["Retail Products Revenue", kpis.retailRevenue],
      ["Membership Revenue", kpis.membershipRevenue],
      ["Cost of Goods Sold (COGS)", kpis.totalCOGS],
      ["Total Operating Expenses", kpis.totalExpenses],
      ["Net Salon Profit", kpis.netProfit],
      ["Profit Margin (%)", `${kpis.profitMargin}%`],
      ["Total Discounts Given", kpis.totalDiscounts],
      ["Total GST/Tax Collected", kpis.totalTaxes],
      ["UPI Collections", paymentBreakdown.upi],
      ["Cash Collections", paymentBreakdown.cash],
      ["Card Collections", paymentBreakdown.card],
      ["Split Collections", paymentBreakdown.split],
      [],
      ["GENDER SALES DISTRIBUTION", "REVENUE", "SHARE (%)", "INVOICES", "CLIENTS", "AVG TICKET", "SERVICES REV", "RETAIL REV"],
      ...genderDistribution.map((g) => [
        g.label,
        Math.round(g.revenue),
        `${g.percentage.toFixed(1)}%`,
        g.invoiceCount,
        g.clientCount,
        g.avgTicket,
        Math.round(g.serviceRev),
        Math.round(g.productRev),
      ]),
      [],
      ["CLIENT RETENTION & VISIT FREQUENCY", "CRM CLIENTS", "PERIOD CLIENTS", "PERIOD INVOICES", "PERIOD REVENUE", "REVENUE SHARE (%)"],
      ["Total CRM Customers", visitRetention.crmTotalCustomers, visitRetention.periodClientsServed, kpis.invoiceCount, Math.round(kpis.grossSales), "100.0%"],
      ["Repeat Customers (2+ Visits)", visitRetention.crmRepeatCustomers, visitRetention.periodRepeatClients, "", Math.round(visitRetention.periodRepeatRevenue), `${visitRetention.periodRepeatRevenueShare.toFixed(1)}%`],
      ["Repeat Female / Male", `${visitRetention.crmRepeatFemale} F / ${visitRetention.crmRepeatMale} M`, "", "", "", ""],
      ...visitRetention.tiers.map((t) => [
        t.label,
        t.crmClientCount,
        t.periodClientCount,
        t.periodInvoiceCount,
        Math.round(t.periodRevenue),
        `${t.periodRevenueShare.toFixed(1)}%`,
      ]),
      [],
      ["STAFF PERFORMANCE", "TOTAL REVENUE PRODUCED", "SERVICES", "PRODUCTS", "SERVICES COUNT"],
      ...staffLeaderboard.map((s) => [s.name, s.totalRev, s.serviceRev, s.productRev, s.count]),
      [],
      ["TOP SERVICES", "BOOKING COUNT", "REVENUE"],
      ...topServices.map((s) => [s.name, s.count, s.revenue]),
      [],
      ["TOP RETAIL PRODUCTS", "UNITS SOLD", "REVENUE"],
      ...topProducts.map((p) => [p.name, p.count, p.revenue]),
    ];

    const csvContent = "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `Belezia_Master_Analytics_${timeframe === "select_month" ? selectedMonthKey : timeframe}_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* HEADER WITH TIMEFRAME & EXPORT ACTIONS */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-zinc-950/80 p-4 rounded-2xl border border-zinc-800 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-gradient-to-tr from-purple-600 via-pink-500 to-indigo-600 p-0.5 shadow-lg shadow-purple-600/30 shrink-0">
            <div className="h-full w-full bg-zinc-950 rounded-[14px] flex items-center justify-center text-purple-400">
              <BarChart3 className="h-5 w-5" />
            </div>
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2 flex-wrap">
              <span>Executive Business Analytics</span>
              <Badge variant="purple" className="text-[10px] font-mono py-0 px-2 font-bold">
                {timeframeLabel}
              </Badge>
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-400 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded-full">
                <Database className="h-3 w-3 text-emerald-400" />
                {remoteRequestSpec.needsRemote
                  ? isLoadingRemote
                    ? "Loading Historical Data..."
                    : remoteDataset?.key === "all"
                    ? "Full History Loaded"
                    : "Extended Range Loaded"
                  : "1 Quarter Cached (Efficient Mode)"}
              </span>
            </h2>
            <p className="text-xs text-zinc-400">
              Loads 1 quarter by default for fast performance. Select All Time, This Year, or older custom dates to fetch full history on demand.
            </p>
          </div>
        </div>

        {/* ACTIONS */}
        <div className="flex items-center gap-2 flex-wrap">
          {remoteRequestSpec.needsRemote && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadRemoteRange(true)}
              disabled={isLoadingRemote}
              className="gap-1.5 text-xs text-zinc-300 hover:text-white border-zinc-700 hover:bg-zinc-800 h-9 px-3 cursor-pointer"
            >
              {isLoadingRemote ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
              <span>{isLoadingRemote ? "Loading..." : "Refresh History"}</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            disabled={isLoadingRemote}
            className="gap-1.5 text-xs text-purple-300 hover:text-white border-purple-800/80 hover:bg-purple-950/60 h-9 px-3 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </Button>

          <Button
            variant="glow"
            size="sm"
            onClick={() => window.print()}
            className="gap-1.5 text-xs font-bold h-9 px-3 cursor-pointer shadow-md shadow-purple-600/20"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print Report</span>
          </Button>
        </div>
      </div>

      {/* TIMEFRAME SELECTOR BAR */}
      <div className="p-2.5 bg-zinc-900/90 border border-zinc-800 rounded-2xl flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
          {[
            { id: "quarter", label: "This Quarter (1Q)" },
            { id: "month", label: "This Month" },
            { id: "last_month", label: "Last Month" },
            { id: "select_month", label: "Select Month" },
            { id: "30days", label: "Past 30 Days" },
            { id: "7days", label: "Past 7 Days" },
            { id: "today", label: "Today Only" },
            { id: "year", label: "This Year (On Demand)" },
            { id: "custom", label: "Custom Range" },
            { id: "all", label: "All Time (On Demand)" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTimeframe(t.id as AnalyticsTimeframe)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                timeframe === t.id
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-800/60"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* MONTH PICKER */}
        {timeframe === "select_month" && (
          <div className="flex items-center gap-1.5 pt-2 md:pt-0 border-t md:border-t-0 border-zinc-800 animate-in fade-in">
            <Calendar className="h-3.5 w-3.5 text-purple-400" />
            <select
              aria-label="Analytics month"
              value={selectedMonthIndex}
              onChange={(e) => setSelectedMonthKey(formatMonthKey(selectedYear, Number(e.target.value)))}
              className="h-8 px-2 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-white font-bold focus:outline-none cursor-pointer"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value} className="bg-zinc-950">
                  {m.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Analytics year"
              value={selectedYear}
              onChange={(e) => setSelectedMonthKey(formatMonthKey(Number(e.target.value), selectedMonthIndex))}
              className="h-8 px-2 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-purple-300 font-bold font-mono focus:outline-none cursor-pointer"
            >
              {availableYears.map((y) => (
                <option key={y} value={y} className="bg-zinc-950">
                  {y}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* CUSTOM DATE RANGE PICKER */}
        {timeframe === "custom" && (
          <div className="flex items-center gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-zinc-800 animate-in fade-in">
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="h-8 px-2 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-white"
            />
            <span className="text-zinc-500 text-xs">to</span>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="h-8 px-2 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-white"
            />
          </div>
        )}
      </div>

      {/* CLIENT SEGMENT FILTERS (GENDER & NUMBER OF VISITS) */}
      <div className="p-2.5 bg-zinc-900/70 border border-zinc-800/90 rounded-2xl flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-400 uppercase tracking-wider px-1">
            <Filter className="h-3.5 w-3.5 text-purple-400" />
            <span>Client Filters:</span>
          </div>

          {/* GENDER FILTER */}
          <div className="flex items-center bg-zinc-950 p-0.5 rounded-xl border border-zinc-800 overflow-x-auto">
            {[
              { id: "all", label: "All Genders" },
              { id: "female", label: `👩 Female (${crmGenderCounts.female})` },
              { id: "male", label: `👨 Male (${crmGenderCounts.male})` },
              ...(crmGenderCounts.other > 0 ? [{ id: "other", label: `⚧ Other (${crmGenderCounts.other})` }] : []),
              ...(crmGenderCounts.unspecified > 0
                ? [{ id: "unspecified", label: `👤 Unspecified (${crmGenderCounts.unspecified})` }]
                : []),
            ].map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGenderFilter(g.id as "all" | GenderBucket)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  genderFilter === g.id
                    ? "bg-purple-600 text-white shadow-sm font-black"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          {/* NO. OF VISITS FILTER */}
          <div className="flex items-center gap-1.5 bg-zinc-950 px-2.5 py-1 rounded-xl border border-zinc-800 h-8">
            <span className="text-[11px] text-zinc-400 font-bold whitespace-nowrap">Visits:</span>
            <select
              aria-label="Filter analytics by customer visit count"
              value={visitFilter}
              onChange={(e) => setVisitFilter(e.target.value as CustomerVisitFilter)}
              className="bg-transparent text-xs text-zinc-200 font-bold focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-zinc-950">All Visits</option>
              <option value="2+" className="bg-zinc-950">2+ Visits (Repeat · {visitRetention.crmRepeatCustomers})</option>
              <option value="1" className="bg-zinc-950">1 Visit (First-Time)</option>
              <option value="3+" className="bg-zinc-950">3+ Visits</option>
              <option value="5+" className="bg-zinc-950">5+ Visits (VIP)</option>
              <option value="0" className="bg-zinc-950">0 Visits</option>
              <option value="custom" className="bg-zinc-950">Custom (Min N+)</option>
            </select>
            {visitFilter === "custom" && (
              <input
                type="number"
                min={0}
                value={customMinVisits}
                onChange={(e) => setCustomMinVisits(Math.max(0, Number(e.target.value) || 0))}
                aria-label="Minimum number of visits"
                className="w-12 h-6 px-1.5 text-xs bg-zinc-900 border border-zinc-700 rounded-md text-white font-mono text-center focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
            )}
          </div>
        </div>

        {(genderFilter !== "all" || visitFilter !== "all") && (
          <div className="flex items-center gap-2">
            <Badge variant="purple" className="text-[10px] font-mono">
              Filtered: {kpis.invoiceCount} bills · {kpis.uniqueClients} clients
            </Badge>
            <button
              type="button"
              onClick={() => {
                setGenderFilter("all");
                setVisitFilter("all");
              }}
              className="text-[11px] text-zinc-300 hover:text-white px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 transition-colors cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        )}
      </div>

      {/* ON-DEMAND HISTORICAL FETCH STATUS BANNER */}
      {(isLoadingRemote || remoteError) && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            remoteError
              ? "bg-amber-950/30 border-amber-700/50 text-amber-200"
              : "bg-purple-950/30 border-purple-700/50 text-purple-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {isLoadingRemote && <Loader2 className="h-4 w-4 animate-spin text-purple-400 shrink-0" />}
            <span>
              {isLoadingRemote
                ? "Fetching historical invoices and expenses on demand from database..."
                : remoteError}
            </span>
          </div>
          {remoteError && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadRemoteRange(true)}
              className="h-7 px-2.5 text-[11px] border-amber-600/60 text-amber-200 hover:bg-amber-900/40 cursor-pointer"
            >
              Retry
            </Button>
          )}
        </div>
      )}

      {/* MASTER KPI SUMMARY CARDS (7 GRID WITH SERVICES, RETAIL PRODUCTS & MEMBERSHIP) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
        {/* GROSS REVENUE */}
        <Card className="p-3.5 bg-gradient-to-br from-purple-950/40 via-zinc-950 to-zinc-900/90 border-purple-500/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-purple-300 uppercase tracking-wider">Gross Revenue</span>
            <div className="h-7 w-7 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center">
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-white font-mono">
            {formatCurrency(kpis.grossSales, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            <span className="text-purple-400 font-bold">{kpis.invoiceCount}</span> invoices settled
          </div>
        </Card>

        {/* NET SALON PROFIT */}
        <Card className="p-3.5 bg-gradient-to-br from-emerald-950/40 via-zinc-950 to-zinc-900/90 border-emerald-500/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider">Net Profit</span>
            <div className="h-7 w-7 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-emerald-400 font-mono">
            {formatCurrency(kpis.netProfit, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-emerald-300/80 mt-1 font-semibold">
            {kpis.profitMargin}% net profit margin
          </div>
        </Card>

        {/* SERVICES REVENUE */}
        <Card className="p-3.5 bg-zinc-950/80 border-zinc-800">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Services Rev</span>
            <div className="h-7 w-7 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
              <Scissors className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-indigo-300 font-mono">
            {formatCurrency(kpis.servicesRevenue, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            {kpis.grossSales > 0 ? ((kpis.servicesRevenue / kpis.grossSales) * 100).toFixed(0) : 0}% of sales
          </div>
        </Card>

        {/* RETAIL SALES */}
        <Card className="p-3.5 bg-zinc-950/80 border-zinc-800">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Retail Products</span>
            <div className="h-7 w-7 rounded-xl bg-pink-500/20 text-pink-400 flex items-center justify-center">
              <ShoppingBag className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-pink-300 font-mono">
            {formatCurrency(kpis.retailRevenue, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            COGS: {formatCurrency(kpis.totalCOGS, settings.currency_symbol)}
          </div>
        </Card>

        {/* MEMBERSHIP REVENUE */}
        <Card className="p-3.5 bg-zinc-950/80 border-zinc-800">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Memberships</span>
            <div className="h-7 w-7 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <CreditCard className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-amber-300 font-mono">
            {formatCurrency(kpis.membershipRevenue, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            {kpis.membershipCount} membership{kpis.membershipCount === 1 ? "" : "s"}
          </div>
        </Card>

        {/* TOTAL EXPENSES */}
        <Card className="p-3.5 bg-gradient-to-br from-amber-950/40 via-zinc-950 to-zinc-900/90 border-amber-500/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">Expenses</span>
            <div className="h-7 w-7 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-amber-300 font-mono">
            {formatCurrency(kpis.totalExpenses, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            {filteredExpenses.length} transactions
          </div>
        </Card>

        {/* UNIQUE CLIENTS */}
        <Card className="p-3.5 bg-zinc-950/80 border-zinc-800">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Clients Served</span>
            <div className="h-7 w-7 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-blue-300">
            {kpis.uniqueClients}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            Avg ticket: {formatCurrency(kpis.avgTicket, settings.currency_symbol)}
          </div>
        </Card>
      </div>

      {/* COLLECTIONS & PAYMENT MODE BREAKDOWN */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider block">UPI / QR Digital</span>
            <span className="text-base font-black text-white font-mono">
              {formatCurrency(paymentBreakdown.upi, settings.currency_symbol)}
            </span>
          </div>
        </div>

        <div className="p-3 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <Banknote className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider block">Cash Collected</span>
            <span className="text-base font-black text-emerald-400 font-mono">
              {formatCurrency(paymentBreakdown.cash, settings.currency_symbol)}
            </span>
          </div>
        </div>

        <div className="p-3 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider block">Card / POS</span>
            <span className="text-base font-black text-blue-300 font-mono">
              {formatCurrency(paymentBreakdown.card, settings.currency_symbol)}
            </span>
          </div>
        </div>

        <div className="p-3 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider block">Split Payments</span>
            <span className="text-base font-black text-amber-300 font-mono">
              {formatCurrency(paymentBreakdown.split, settings.currency_symbol)}
            </span>
          </div>
        </div>
      </div>

      {/* SALES DISTRIBUTION BY GENDER */}
      <Card className="p-4 bg-zinc-950/80 border-zinc-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-pink-400" />
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Sales Distribution by Gender ({timeframe.toUpperCase()})
              </h3>
              <p className="text-[11px] text-zinc-400">
                Revenue split resolved from client profiles and item-level guest tags.
              </p>
            </div>
          </div>
          <Badge variant="purple" className="text-[10px] font-mono self-start sm:self-center">
            Total: {formatCurrency(kpis.grossSales, settings.currency_symbol)}
          </Badge>
        </div>

        {/* STACKED SHARE BAR */}
        <div className="mt-3">
          <div className="h-3 w-full rounded-full bg-zinc-900 overflow-hidden flex border border-zinc-800">
            {visibleGenderBuckets.map((g) => {
              if (g.percentage <= 0) return null;
              const barColor: Record<GenderBucket, string> = {
                female: "bg-pink-500",
                male: "bg-blue-500",
                other: "bg-purple-500",
                unspecified: "bg-zinc-500",
              };
              return (
                <div
                  key={g.gender}
                  style={{ width: `${g.percentage}%` }}
                  className={`${barColor[g.gender]} transition-all duration-500`}
                  title={`${g.label}: ${g.percentage.toFixed(1)}% (${formatCurrency(Math.round(g.revenue), settings.currency_symbol)})`}
                />
              );
            })}
          </div>
        </div>

        {/* GENDER BREAKDOWN CARDS */}
        <div
          className={`mt-4 grid grid-cols-1 sm:grid-cols-2 ${
            visibleGenderBuckets.length >= 4
              ? "lg:grid-cols-4"
              : visibleGenderBuckets.length === 3
              ? "lg:grid-cols-3"
              : "lg:grid-cols-2"
          } gap-3`}
        >
          {visibleGenderBuckets.map((g) => {
            const styles: Record<
              GenderBucket,
              {
                card: string;
                badge: string;
                value: string;
                bar: string;
                emoji: string;
              }
            > = {
              female: {
                card: "bg-gradient-to-br from-pink-950/30 via-zinc-950 to-zinc-900/80 border-pink-500/30",
                badge: "bg-pink-500/20 text-pink-300",
                value: "text-pink-300",
                bar: "bg-pink-500",
                emoji: "👩",
              },
              male: {
                card: "bg-gradient-to-br from-blue-950/30 via-zinc-950 to-zinc-900/80 border-blue-500/30",
                badge: "bg-blue-500/20 text-blue-300",
                value: "text-blue-300",
                bar: "bg-blue-500",
                emoji: "👨",
              },
              other: {
                card: "bg-gradient-to-br from-purple-950/30 via-zinc-950 to-zinc-900/80 border-purple-500/30",
                badge: "bg-purple-500/20 text-purple-300",
                value: "text-purple-300",
                bar: "bg-purple-500",
                emoji: "⚧",
              },
              unspecified: {
                card: "bg-zinc-900/60 border-zinc-700/70",
                badge: "bg-zinc-800 text-zinc-300",
                value: "text-zinc-200",
                bar: "bg-zinc-500",
                emoji: "👤",
              },
            };
            const st = styles[g.gender];

            return (
              <div key={g.gender} className={`p-3.5 rounded-2xl border ${st.card}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-base leading-none">{st.emoji}</span>
                    <span className="text-xs font-bold text-white uppercase tracking-wider">{g.label}</span>
                  </div>
                  <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full ${st.badge}`}>
                    {g.percentage.toFixed(1)}%
                  </span>
                </div>

                <div className={`mt-2 text-xl font-black font-mono ${st.value}`}>
                  {formatCurrency(Math.round(g.revenue), settings.currency_symbol)}
                </div>

                <div className="mt-2 h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${st.bar} transition-all duration-500`}
                    style={{ width: `${Math.min(100, g.percentage)}%` }}
                  />
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[10px] text-zinc-400">
                  <div>
                    <span className="block text-zinc-500">Invoices</span>
                    <span className="font-bold text-zinc-200">{g.invoiceCount}</span>
                  </div>
                  <div>
                    <span className="block text-zinc-500">Clients</span>
                    <span className="font-bold text-zinc-200">{g.clientCount}</span>
                  </div>
                  <div>
                    <span className="block text-zinc-500">Avg Bill</span>
                    <span className="font-mono font-bold text-zinc-200">
                      {formatCurrency(g.avgTicket, settings.currency_symbol)}
                    </span>
                  </div>
                </div>

                <div className="mt-2 pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[10px] text-zinc-400">
                  <span>
                    Svc:{" "}
                    <span className="font-mono text-zinc-200">
                      {formatCurrency(Math.round(g.serviceRev), settings.currency_symbol)}
                    </span>
                  </span>
                  <span>
                    Retail:{" "}
                    <span className="font-mono text-zinc-200">
                      {formatCurrency(Math.round(g.productRev), settings.currency_symbol)}
                    </span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* CLIENT RETENTION & VISIT FREQUENCY */}
      <Card className="p-4 bg-zinc-950/80 border-zinc-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Client Retention & Visit Frequency ({timeframe.toUpperCase()})
              </h3>
              <p className="text-[11px] text-zinc-400">
                Repeat client loyalty across your CRM ({visitRetention.crmTotalCustomers} profiles) and revenue by visit tier in this period.
              </p>
            </div>
          </div>
          <Badge variant="purple" className="text-[10px] font-mono self-start sm:self-center">
            Retention Rate: {visitRetention.crmRetentionRate.toFixed(1)}%
          </Badge>
        </div>

        {/* RETENTION HIGHLIGHT METRICS */}
        <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div
            onClick={() => setVisitFilter((prev) => (prev === "2+" ? "all" : "2+"))}
            className={`p-3 rounded-2xl border cursor-pointer transition-all ${
              visitFilter === "2+"
                ? "bg-emerald-950/40 border-emerald-500 ring-1 ring-emerald-500/60"
                : "bg-zinc-900/60 border-zinc-800 hover:border-emerald-500/50"
            }`}
            title="Click to filter analytics to repeat (2+ visits) customers"
          >
            <span className="text-[10px] text-emerald-300 uppercase font-bold tracking-wider block">
              Repeat Clients (2+ Visits)
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-black text-emerald-300 font-mono">
                {visitRetention.crmRepeatCustomers}
              </span>
              <span className="text-[11px] text-zinc-400">
                / {visitRetention.crmVisitedCustomers} visited
              </span>
            </div>
            <span className="text-[10px] text-zinc-500 block mt-0.5">
              {visitRetention.crmRetentionRate.toFixed(1)}% repeat rate · click to filter
            </span>
          </div>

          <div className="p-3 rounded-2xl border bg-zinc-900/60 border-zinc-800">
            <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider block">
              Repeat Split by Gender
            </span>
            <div className="mt-1 flex items-center gap-3 text-sm font-black font-mono">
              <span className="text-pink-300">👩 {visitRetention.crmRepeatFemale}</span>
              <span className="text-zinc-600">/</span>
              <span className="text-blue-300">👨 {visitRetention.crmRepeatMale}</span>
            </div>
            <span className="text-[10px] text-zinc-500 block mt-1">
              Out of {visitRetention.crmFemaleTotal} F & {visitRetention.crmMaleTotal} M clients
            </span>
          </div>

          <div className="p-3 rounded-2xl border bg-zinc-900/60 border-zinc-800">
            <span className="text-[10px] text-purple-300 uppercase font-bold tracking-wider block">
              Period Repeat Clients Served
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-black text-white font-mono">
                {visitRetention.periodRepeatClients}
              </span>
              <span className="text-[11px] text-zinc-400">
                / {visitRetention.periodClientsServed} served
              </span>
            </div>
            <span className="text-[10px] text-zinc-500 block mt-0.5">
              {visitRetention.periodClientsServed > 0
                ? `${((visitRetention.periodRepeatClients / visitRetention.periodClientsServed) * 100).toFixed(1)}% of clients in period`
                : "No clients in period"}
            </span>
          </div>

          <div className="p-3 rounded-2xl border bg-gradient-to-br from-purple-950/30 via-zinc-950 to-zinc-900/80 border-purple-500/30">
            <span className="text-[10px] text-purple-300 uppercase font-bold tracking-wider block">
              Period Repeat Revenue
            </span>
            <div className="mt-1 text-xl font-black text-purple-300 font-mono">
              {formatCurrency(Math.round(visitRetention.periodRepeatRevenue), settings.currency_symbol)}
            </div>
            <span className="text-[10px] text-zinc-400 block mt-0.5">
              {visitRetention.periodRepeatRevenueShare.toFixed(1)}% of period sales
            </span>
          </div>
        </div>

        {/* VISIT FREQUENCY TIERS */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {visitRetention.tiers.map((tier) => {
            const filterMap: Record<typeof tier.tier, CustomerVisitFilter> = {
              "0": "0",
              "1": "1",
              "2": "2+",
              "3-4": "3+",
              "5+": "5+",
            };
            const targetFilter = filterMap[tier.tier];
            const isActive = visitFilter === targetFilter;

            return (
              <button
                key={tier.tier}
                type="button"
                onClick={() => setVisitFilter((prev) => (prev === targetFilter ? "all" : targetFilter))}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  isActive
                    ? "bg-purple-950/40 border-purple-500 ring-1 ring-purple-500/50"
                    : "bg-zinc-900/50 border-zinc-800/90 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-zinc-200">{tier.label}</span>
                  <span className="text-[10px] font-mono text-purple-300 font-bold">
                    {tier.periodRevenueShare.toFixed(1)}%
                  </span>
                </div>
                <div className="mt-1.5 text-base font-black text-white font-mono">
                  {formatCurrency(Math.round(tier.periodRevenue), settings.currency_symbol)}
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-zinc-400">
                  <span>CRM: <strong className="text-zinc-200">{tier.crmClientCount}</strong></span>
                  <span>Period: <strong className="text-zinc-200">{tier.periodClientCount}</strong> ({tier.periodInvoiceCount} bills)</span>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* STAFF PERFORMANCE LEADERBOARD */}
      <Card className="p-4 bg-zinc-950/80 border-zinc-800">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-amber-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              Stylist & Staff Production Leaderboard ({timeframe.toUpperCase()})
            </h3>
          </div>
          <Badge variant="purple" className="text-[10px]">
            {staffLeaderboard.length} Stylists
          </Badge>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-zinc-500 border-b border-zinc-800 text-[10px] uppercase font-bold tracking-wider">
                <th className="py-2 px-3">Rank & Stylist</th>
                <th className="py-2 px-3">Role</th>
                <th className="py-2 px-3 text-center">Services Done</th>
                <th className="py-2 px-3 text-right">Service Production</th>
                <th className="py-2 px-3 text-right">Retail Production</th>
                <th className="py-2 px-3 text-right">Total Production</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {staffLeaderboard.map((st, idx) => (
                <tr key={idx} className="hover:bg-zinc-900/60 transition-colors">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-zinc-500 w-4">#{idx + 1}</span>
                      <div
                        className="h-6 w-6 rounded-full flex items-center justify-center font-bold text-[10px] text-white"
                        style={{ backgroundColor: st.color }}
                      >
                        {st.name.charAt(0)}
                      </div>
                      <span className="font-bold text-white">{st.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-zinc-400 capitalize">{st.role}</td>
                  <td className="py-2.5 px-3 text-center font-bold text-zinc-300">{st.count}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                    {formatCurrency(st.serviceRev, settings.currency_symbol)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-pink-300">
                    {formatCurrency(st.productRev, settings.currency_symbol)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400 text-sm">
                    {formatCurrency(st.totalRev, settings.currency_symbol)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* TOP SERVICES & TOP RETAIL PRODUCTS GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* TOP SERVICES */}
        <Card className="p-4 bg-zinc-950/80 border-zinc-800">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
            <div className="flex items-center gap-2 text-indigo-400">
              <Scissors className="h-4 w-4" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">Top Performing Services</h3>
            </div>
            <span className="text-xs text-zinc-500 font-mono">By Revenue</span>
          </div>

          <div className="mt-3 space-y-2">
            {topServices.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-6">No service sales recorded for this period.</p>
            ) : (
              topServices.map((s, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-purple-400">#{idx + 1}</span>
                    <span className="text-xs font-bold text-white">{s.name}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-zinc-400">{s.count} booked</span>
                    <span className="font-mono font-bold text-emerald-400 text-xs">
                      {formatCurrency(s.revenue, settings.currency_symbol)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* TOP PRODUCTS */}
        <Card className="p-4 bg-zinc-950/80 border-zinc-800">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
            <div className="flex items-center gap-2 text-pink-400">
              <ShoppingBag className="h-4 w-4" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">Top Selling Retail Products</h3>
            </div>
            <span className="text-xs text-zinc-500 font-mono">By Revenue</span>
          </div>

          <div className="mt-3 space-y-2">
            {topProducts.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-6">No retail product sales recorded for this period.</p>
            ) : (
              topProducts.map((p, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-pink-400">#{idx + 1}</span>
                    <span className="text-xs font-bold text-white">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-zinc-400">{p.count} sold</span>
                    <span className="font-mono font-bold text-pink-300 text-xs">
                      {formatCurrency(p.revenue, settings.currency_symbol)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* TAX & DISCOUNT TOTALS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-3.5 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider block">Total GST / Tax Collected</span>
            <span className="text-lg font-black text-white font-mono">
              {formatCurrency(kpis.totalTaxes, settings.currency_symbol)}
            </span>
          </div>
          <Percent className="h-6 w-6 text-zinc-600" />
        </div>

        <div className="p-3.5 bg-zinc-950/80 border border-zinc-800 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider block">Total Customer Discounts</span>
            <span className="text-lg font-black text-amber-300 font-mono">
              {formatCurrency(kpis.totalDiscounts, settings.currency_symbol)}
            </span>
          </div>
          <Sparkles className="h-6 w-6 text-amber-500/40" />
        </div>
      </div>
    </div>
  );
}
