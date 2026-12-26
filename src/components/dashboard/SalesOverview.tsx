"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { useApp } from "@/context/AppContext";
import { Expense, Invoice } from "@/types";
import {
  TrendingUp,
  Receipt,
  DollarSign,
  Wallet,
  Percent,
  Calendar,
  Sparkles,
  ArrowUpRight,
  CreditCard,
  Scissors,
  QrCode,
  Banknote,
  Layers,
  ShoppingBag,
  Package,
  Loader2,
  Gift,
  Coins,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import {
  buildDailyLoyaltySummary,
  computeActiveLoyaltyLiability,
} from "@/lib/loyaltyUtils";
import { getTodayDateString } from "@/lib/membershipUtils";
import {
  getInvoiceRealizationFactor,
  calculateInvoiceSalesBreakdown,
} from "@/lib/calculations";
import {
  SalesBreakdownScope,
  MONTH_OPTIONS,
  getAvailableAnalyticsYears,
  formatMonthKey,
  parseMonthKey,
  getMonthKeyBounds,
} from "@/lib/salesAnalytics";
import { Card } from "@/components/ui/card";
import { SalesBreakdownView } from "./SalesBreakdownView";

function parseLocalDateStartMs(dateStr: string): number {
  if (!dateStr) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr}T00:00:00`).getTime();
  }
  return new Date(dateStr).getTime();
}

export function SalesOverview({ onOpenAnalytics }: { onOpenAnalytics?: () => void } = {}) {
  const {
    invoices,
    expenses,
    settings,
    staff,
    catalog,
    setActiveTab,
    loadInvoicesForDateRange,
    fetchAnalyticsData,
    quarterWindowStartIso,
    loyaltyTransactions,
    customerLoyalty,
    loyaltySettings,
  } = useApp();
  const [timeframe, setTimeframe] = useState<"today" | "week" | "month" | "select_month" | "all">("today");
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => {
    const now = new Date();
    return formatMonthKey(now.getFullYear(), now.getMonth());
  });
  const [breakdownScope, setBreakdownScope] = useState<SalesBreakdownScope>("all");
  const [topItemsTab, setTopItemsTab] = useState<"services" | "products">("services");

  const [remoteDataset, setRemoteDataset] = useState<{
    key: string;
    invoices: Invoice[];
    expenses: Expense[];
  } | null>(null);
  const [isLoadingRemote, setIsLoadingRemote] = useState<boolean>(false);
  const remoteCacheRef = useRef<Map<string, { invoices: Invoice[]; expenses: Expense[] }>>(new Map());
  const requestSeqRef = useRef<number>(0);

  const availableYears = useMemo(() => getAvailableAnalyticsYears(), []);
  const { year: selectedYear, month: selectedMonthIndex } = useMemo(
    () => parseMonthKey(selectedMonthKey),
    [selectedMonthKey]
  );
  const selectedMonthBounds = useMemo(() => getMonthKeyBounds(selectedMonthKey), [selectedMonthKey]);
  const quarterWindowStartMs = useMemo(
    () => new Date(quarterWindowStartIso).getTime(),
    [quarterWindowStartIso]
  );

  // Fetch historical month or all-time data on demand when outside the cached 1-quarter window
  useEffect(() => {
    const needsAll = timeframe === "all";
    const needsMonth =
      timeframe === "select_month" && selectedMonthBounds.startMs < quarterWindowStartMs;

    if (!needsAll && !needsMonth) {
      if (timeframe === "month" && loadInvoicesForDateRange) {
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0).toISOString();
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).toISOString();
        loadInvoicesForDateRange(startOfMonth, endOfMonth);
      }
      return;
    }

    const cacheKey = needsAll ? "all" : `month:${selectedMonthKey}`;
    const cached = remoteCacheRef.current.get("all") || remoteCacheRef.current.get(cacheKey);
    if (cached) {
      setRemoteDataset({ key: cacheKey, ...cached });
      return;
    }

    const seq = ++requestSeqRef.current;
    setIsLoadingRemote(true);

    fetchAnalyticsData(
      needsAll
        ? undefined
        : { startDate: selectedMonthBounds.startIso, endDate: selectedMonthBounds.endIso }
    )
      .then((res) => {
        if (seq !== requestSeqRef.current) return;
        remoteCacheRef.current.set(cacheKey, res);
        setRemoteDataset({ key: cacheKey, ...res });
      })
      .catch((err) => {
        console.warn("SalesOverview on-demand fetch error:", err);
      })
      .finally(() => {
        if (seq === requestSeqRef.current) {
          setIsLoadingRemote(false);
        }
      });
  }, [
    timeframe,
    selectedMonthKey,
    selectedMonthBounds.startMs,
    selectedMonthBounds.startIso,
    selectedMonthBounds.endIso,
    quarterWindowStartMs,
    fetchAnalyticsData,
    loadInvoicesForDateRange,
  ]);

  // Combine pre-quarter on-demand records with live 1-quarter AppContext records
  const { activeInvoices, activeExpenses } = useMemo(() => {
    const usingRemote =
      (timeframe === "all" ||
        (timeframe === "select_month" && selectedMonthBounds.startMs < quarterWindowStartMs)) &&
      remoteDataset;

    if (!usingRemote || !remoteDataset) {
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
  }, [
    timeframe,
    selectedMonthBounds.startMs,
    quarterWindowStartMs,
    remoteDataset,
    invoices,
    expenses,
  ]);

  // Filter invoices and expenses by timeframe
  const { filteredInvoices, filteredExpenses } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfWeek = new Date(now.getTime() - 7 * 86400000).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const matchesRange = (timeMs: number) => {
      if (timeframe === "today") return timeMs >= startOfToday;
      if (timeframe === "week") return timeMs >= startOfWeek;
      if (timeframe === "month") return timeMs >= startOfMonth;
      if (timeframe === "select_month") {
        return timeMs >= selectedMonthBounds.startMs && timeMs <= selectedMonthBounds.endMs;
      }
      return true;
    };

    const fInvoices = activeInvoices.filter((inv) => {
      if (inv.status === "void") return false;
      const invTime = new Date(inv.created_at).getTime();
      return matchesRange(invTime);
    });

    const fExpenses = activeExpenses.filter((exp) => {
      const expTime = parseLocalDateStartMs(exp.expense_date);
      return matchesRange(expTime);
    });

    return { filteredInvoices: fInvoices, filteredExpenses: fExpenses };
  }, [activeInvoices, activeExpenses, timeframe, selectedMonthBounds.startMs, selectedMonthBounds.endMs]);

  // Compute KPIs
  const grossSales = filteredInvoices.reduce((sum, inv) => sum + inv.grand_total, 0);
  const totalSubtotal = filteredInvoices.reduce((sum, inv) => sum + inv.subtotal, 0);
  const totalDiscounts = filteredInvoices.reduce((sum, inv) => sum + inv.discount_amount, 0);
  const totalTaxes = filteredInvoices.reduce((sum, inv) => sum + inv.tax_amount, 0);
  const totalExpenses = filteredExpenses.reduce((sum, exp) => sum + exp.amount, 0);
  const netProfit = grossSales - totalExpenses;
  const profitMargin = grossSales > 0 ? ((netProfit / grossSales) * 100).toFixed(1) : "0";

  // Services Only vs Retail Products (excl. Membership) vs Membership Breakdown
  const {
    servicesCollectionTotal,
    retailProductSales,
    retailUnitsSold,
    retailInvoicesCount,
    membershipSalesTotal,
    membershipSoldCount,
  } = useMemo(() => {
    let services = 0;
    let retail = 0;
    let units = 0;
    let count = 0;
    let membership = 0;
    let mCount = 0;

    filteredInvoices.forEach((inv) => {
      const b = calculateInvoiceSalesBreakdown(inv);
      services += b.servicesCollection;
      retail += b.retailProductsCollection;
      units += b.retailUnitsSold;
      if (b.retailProductsCollection > 0 || b.retailUnitsSold > 0) {
        count += 1;
      }
      membership += b.membershipCollection;
      mCount += b.membershipCount;
    });

    return {
      servicesCollectionTotal: services,
      retailProductSales: retail,
      retailUnitsSold: units,
      retailInvoicesCount: count,
      membershipSalesTotal: membership,
      membershipSoldCount: mCount,
    };
  }, [filteredInvoices]);

  // Payment Mode Breakdown
  const paymentBreakdown = useMemo(() => {
    const counts = { upi: 0, cash: 0, card: 0, split: 0 };
    filteredInvoices.forEach((inv) => {
      if (counts[inv.payment_mode] !== undefined) {
        counts[inv.payment_mode] += inv.grand_total;
      }
    });
    return counts;
  }, [filteredInvoices]);

  // Compact Daily Loyalty Metrics for Dashboard
  const loyaltyDashboardMetrics = useMemo(() => {
    const today = getTodayDateString();
    const todaySummary = buildDailyLoyaltySummary(loyaltyTransactions, today, today);
    const liability = computeActiveLoyaltyLiability(customerLoyalty, loyaltySettings.point_value_inr);
    return { todaySummary, liability };
  }, [loyaltyTransactions, customerLoyalty, loyaltySettings.point_value_inr]);

  // Top Items Breakdown (Services vs Products)
  const { topServices, topProducts } = useMemo(() => {
    const serviceMap = new Map<string, { name: string; type: string; count: number; revenue: number }>();
    const productMap = new Map<string, { name: string; type: string; count: number; revenue: number }>();

    filteredInvoices.forEach((inv) => {
      inv.items.forEach((item) => {
        const itemNet =
          item.total_price !== undefined
            ? item.total_price
            : (item.unit_price || 0) * (item.quantity || 1) - (item.discount || 0);
        const realizedRevenue = itemNet * getInvoiceRealizationFactor(inv, item);

        if (item.item_type === "product") {
          const existing = productMap.get(item.item_name) || {
            name: item.item_name,
            type: "product",
            count: 0,
            revenue: 0,
          };
          existing.count += item.quantity || 1;
          existing.revenue += realizedRevenue;
          productMap.set(item.item_name, existing);
        } else {
          const existing = serviceMap.get(item.item_name) || {
            name: item.item_name,
            type: "service",
            count: 0,
            revenue: 0,
          };
          existing.count += item.quantity || 1;
          existing.revenue += realizedRevenue;
          serviceMap.set(item.item_name, existing);
        }
      });
    });

    return {
      topServices: Array.from(serviceMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5),
      topProducts: Array.from(productMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5),
    };
  }, [filteredInvoices]);

  return (
    <div className="space-y-6">
      {/* TIMEFRAME FILTER PILLS */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2 border-b border-zinc-800">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-purple-400" />
            <span>
              {timeframe === "select_month"
                ? `${selectedMonthBounds.label} Sales & Shift Dashboard`
                : "Today's Daily Register & Shift Dashboard"}
            </span>
            {isLoadingRemote && <Loader2 className="h-4 w-4 animate-spin text-purple-400" />}
          </h2>
          <p className="text-xs text-zinc-400">
            Real-time daily collections, retail products sold, settled tickets, and cash drawer.
          </p>
        </div>

        {/* TIMEFRAME SELECTOR */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-zinc-900/90 p-1 rounded-xl border border-zinc-800 flex-wrap">
            {[
              { id: "today", label: "Today" },
              { id: "week", label: "This Week" },
              { id: "month", label: "This Month" },
              { id: "select_month", label: "Select Month" },
              { id: "all", label: "All Time" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTimeframe(tab.id as any)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  timeframe === tab.id
                    ? "bg-purple-600 text-white shadow-sm font-bold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {timeframe === "select_month" && (
            <div className="flex items-center gap-1.5 bg-zinc-900 px-2.5 py-1 rounded-xl border border-purple-500/40 h-9">
              <Calendar className="h-3.5 w-3.5 text-purple-400" />
              <select
                aria-label="Select month"
                value={selectedMonthIndex}
                onChange={(e) => setSelectedMonthKey(formatMonthKey(selectedYear, Number(e.target.value)))}
                className="bg-transparent text-xs text-white font-bold focus:outline-none cursor-pointer"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value} className="bg-zinc-950">
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select year"
                value={selectedYear}
                onChange={(e) => setSelectedMonthKey(formatMonthKey(Number(e.target.value), selectedMonthIndex))}
                className="bg-transparent text-xs text-purple-300 font-bold font-mono focus:outline-none cursor-pointer"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y} className="bg-zinc-950">
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => (onOpenAnalytics ? onOpenAnalytics() : setActiveTab("admin"))}
            className="flex items-center gap-1 text-xs font-semibold text-purple-300 hover:text-white bg-purple-950/60 hover:bg-purple-900/80 border border-purple-800/80 px-3 py-2 rounded-xl transition-colors cursor-pointer"
            title="Open Master All-Time Business Analytics in Admin Portal"
          >
            <span>All Data Analytics</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* KPI METRIC CARDS (4-COLUMN LAYOUT WITH RETAIL PRODUCTS SALE) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* GROSS REVENUE */}
        <Card
          onClick={() => setBreakdownScope("all")}
          className={`cursor-pointer transition-all duration-200 hover:border-purple-500/50 ${
            breakdownScope === "all"
              ? "border-purple-500 ring-1 ring-purple-500/30 bg-gradient-to-br from-purple-950/40 via-purple-900/20 to-zinc-900/90"
              : "border-purple-500/20 bg-gradient-to-br from-purple-950/30 to-zinc-900/90"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-purple-300">Gross Sales</span>
            <div className="h-8 w-8 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center">
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-white font-mono">
            {formatCurrency(grossSales, settings.currency_symbol)}
          </div>
          <div className="text-[11px] text-zinc-400 mt-1 flex items-center justify-between">
            <span>
              <span className="text-purple-400 font-bold">{filteredInvoices.length}</span> invoices
            </span>
            <span className="text-[10px] text-purple-400 hover:underline">View All →</span>
          </div>
        </Card>

        {/* RETAIL PRODUCTS SALE */}
        <Card
          onClick={() => setBreakdownScope("product")}
          className={`cursor-pointer transition-all duration-200 hover:border-pink-500/50 ${
            breakdownScope === "product"
              ? "border-pink-500 ring-1 ring-pink-500/30 bg-gradient-to-br from-pink-950/40 via-rose-900/20 to-zinc-900/90"
              : "border-pink-500/20 bg-gradient-to-br from-pink-950/30 to-zinc-900/90"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-pink-300">Retail Products Sale</span>
            <div className="h-8 w-8 rounded-xl bg-pink-500/20 text-pink-400 flex items-center justify-center shadow-inner">
              <ShoppingBag className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-pink-300 font-mono">
            {formatCurrency(retailProductSales, settings.currency_symbol)}
          </div>
          <div className="text-[11px] text-zinc-400 mt-1 flex items-center justify-between">
            <span>
              <span className="text-pink-400 font-bold">{retailUnitsSold}</span> units sold ({retailInvoicesCount} bills)
            </span>
            <span className="text-[10px] text-pink-400 hover:underline">Breakdown →</span>
          </div>
        </Card>

        {/* EXPENSES */}
        <Card className="border-amber-500/20 bg-gradient-to-br from-amber-950/30 to-zinc-900/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-300">Total Expenses</span>
            <div className="h-8 w-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-amber-300 font-mono">
            {formatCurrency(totalExpenses, settings.currency_symbol)}
          </div>
          <div className="text-[11px] text-zinc-400 mt-1">
            {filteredExpenses.length} expense transactions
          </div>
        </Card>

        {/* NET PROFIT */}
        <Card className="border-emerald-500/20 bg-gradient-to-br from-emerald-950/30 to-zinc-900/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-300">Net Salon Profit</span>
            <div className="h-8 w-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className={`mt-2 text-2xl font-black font-mono ${netProfit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {formatCurrency(netProfit, settings.currency_symbol)}
          </div>
          <div className="text-[11px] text-emerald-400 mt-1 font-semibold flex items-center gap-1">
            <span>{profitMargin}% net margin</span>
          </div>
        </Card>
      </div>

      {/* COLLECTION SPLIT STRIP: SERVICES ONLY • TOTAL PRODUCTS • TOTAL MEMBERSHIP */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-2xl border border-indigo-500/20 bg-zinc-900/75 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-indigo-300 block">Services Only Collection</span>
            <div className="text-lg font-black text-white font-mono mt-0.5">
              {formatCurrency(servicesCollectionTotal, settings.currency_symbol)}
            </div>
            <span className="text-[10px] text-zinc-500">Excludes retail products &amp; memberships</span>
          </div>
          <div className="h-8 w-8 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
            <Scissors className="h-4 w-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-2xl border border-pink-500/20 bg-zinc-900/75 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-pink-300 block">Total Products (Retail Only)</span>
            <div className="text-lg font-black text-pink-300 font-mono mt-0.5">
              {formatCurrency(retailProductSales, settings.currency_symbol)}
            </div>
            <span className="text-[10px] text-zinc-500 font-mono">
              {retailUnitsSold} unit{retailUnitsSold === 1 ? "" : "s"} ({retailInvoicesCount} bills)
            </span>
          </div>
          <div className="h-8 w-8 rounded-xl bg-pink-500/15 text-pink-400 flex items-center justify-center shrink-0">
            <ShoppingBag className="h-4 w-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-2xl border border-amber-500/20 bg-zinc-900/75 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-amber-300 block">Total Membership</span>
            <div className="text-lg font-black text-amber-300 font-mono mt-0.5">
              {formatCurrency(membershipSalesTotal, settings.currency_symbol)}
            </div>
            <span className="text-[10px] text-zinc-500 font-mono">
              {membershipSoldCount} membership{membershipSoldCount === 1 ? "" : "s"} issued
            </span>
          </div>
          <div className="h-8 w-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <CreditCard className="h-4 w-4" />
          </div>
        </div>
      </div>

      {/* COMPACT DAILY LOYALTY SUMMARY STRIP */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-2xl border border-emerald-500/20 bg-zinc-900/75 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-zinc-400 block">Today&apos;s Points Provided</span>
            <div className="text-lg font-black text-emerald-400 font-mono mt-0.5">
              +{loyaltyDashboardMetrics.todaySummary.totalEarned.toLocaleString("en-IN")} pts
            </div>
            <span className="text-[10px] text-zinc-500 font-mono">
              Value: {formatCurrency(loyaltyDashboardMetrics.todaySummary.totalEarnValue, settings.currency_symbol)}
            </span>
          </div>
          <div className="h-8 w-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
            <Gift className="h-4 w-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-2xl border border-amber-500/20 bg-zinc-900/75 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-zinc-400 block">Today&apos;s Points Utilized</span>
            <div className="text-lg font-black text-amber-300 font-mono mt-0.5">
              {loyaltyDashboardMetrics.todaySummary.totalUsed.toLocaleString("en-IN")} pts
            </div>
            <span className="text-[10px] text-zinc-500 font-mono">
              Saved: {formatCurrency(loyaltyDashboardMetrics.todaySummary.totalRedeemValue, settings.currency_symbol)}
            </span>
          </div>
          <div className="h-8 w-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <Coins className="h-4 w-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-2xl border border-purple-500/20 bg-zinc-900/75 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-zinc-400 block">Active Points Liability</span>
            <div className="text-lg font-black text-purple-300 font-mono mt-0.5">
              {loyaltyDashboardMetrics.liability.totalActivePoints.toLocaleString("en-IN")} pts
            </div>
            <span className="text-[10px] text-zinc-500 font-mono">
              {formatCurrency(loyaltyDashboardMetrics.liability.totalLiabilityInr, settings.currency_symbol)} (
              {loyaltyDashboardMetrics.liability.activeCustomersCount} active)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("loyalty")}
            className="text-[11px] font-bold text-purple-300 hover:text-white bg-purple-950/60 hover:bg-purple-900/70 border border-purple-700/60 px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            Loyalty Hub →
          </button>
        </div>
      </div>

      {/* SECOND ROW: PAYMENT BREAKDOWN & TOP ITEMS (TREATMENTS vs RETAIL PRODUCTS) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* PAYMENT CHANNELS DISTRIBUTION */}
        <Card>
          <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-purple-400" />
            Payment Channel Breakdown
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-purple-950/30 border border-purple-800/30 text-center">
              <QrCode className="h-5 w-5 text-purple-400 mx-auto mb-1" />
              <span className="text-[10px] text-zinc-400 uppercase font-bold">UPI / QR</span>
              <div className="text-xs font-bold text-purple-300 font-mono mt-0.5">
                {formatCurrency(paymentBreakdown.upi, settings.currency_symbol)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-800/30 text-center">
              <Banknote className="h-5 w-5 text-emerald-400 mx-auto mb-1" />
              <span className="text-[10px] text-zinc-400 uppercase font-bold">Cash</span>
              <div className="text-xs font-bold text-emerald-300 font-mono mt-0.5">
                {formatCurrency(paymentBreakdown.cash, settings.currency_symbol)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-blue-950/30 border border-blue-800/30 text-center">
              <CreditCard className="h-5 w-5 text-blue-400 mx-auto mb-1" />
              <span className="text-[10px] text-zinc-400 uppercase font-bold">Card POS</span>
              <div className="text-xs font-bold text-blue-300 font-mono mt-0.5">
                {formatCurrency(paymentBreakdown.card, settings.currency_symbol)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/30 text-center">
              <Layers className="h-5 w-5 text-amber-400 mx-auto mb-1" />
              <span className="text-[10px] text-zinc-400 uppercase font-bold">Split Pay</span>
              <div className="text-xs font-bold text-amber-300 font-mono mt-0.5">
                {formatCurrency(paymentBreakdown.split, settings.currency_symbol)}
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-zinc-800 text-xs text-zinc-400 flex justify-between">
            <span>Total Discounts Given:</span>
            <span className="text-rose-400 font-mono font-bold">
              -{formatCurrency(totalDiscounts, settings.currency_symbol)}
            </span>
          </div>
        </Card>

        {/* TOP PERFORMING SERVICES & RETAIL PRODUCTS TABBED CARD */}
        <Card>
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              {topItemsTab === "services" ? (
                <>
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  Top Revenue Treatments
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4 text-pink-400" />
                  Top Selling Retail Products
                </>
              )}
            </h3>

            {/* TAB SWITCHER */}
            <div className="flex items-center bg-zinc-900 p-0.5 rounded-lg border border-zinc-800 text-[11px]">
              <button
                type="button"
                onClick={() => setTopItemsTab("services")}
                className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                  topItemsTab === "services"
                    ? "bg-purple-600 text-white font-bold shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Treatments
              </button>
              <button
                type="button"
                onClick={() => setTopItemsTab("products")}
                className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                  topItemsTab === "products"
                    ? "bg-pink-600 text-white font-bold shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Retail Products
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {topItemsTab === "services" ? (
              topServices.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-6">No treatment sales in this period.</p>
              ) : (
                topServices.map((item, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-purple-600/30 text-purple-300 text-[10px] font-bold font-mono">
                        {index + 1}
                      </span>
                      <div>
                        <div className="text-xs font-bold text-white leading-tight">
                          {item.name}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {item.count} orders booked
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xs font-extrabold text-emerald-400 font-mono">
                        {formatCurrency(item.revenue, settings.currency_symbol)}
                      </div>
                    </div>
                  </div>
                ))
              )
            ) : topProducts.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-6">No retail product sales in this period.</p>
            ) : (
              topProducts.map((item, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-pink-600/30 text-pink-300 text-[10px] font-bold font-mono">
                      {index + 1}
                    </span>
                    <div>
                      <div className="text-xs font-bold text-white leading-tight">
                        {item.name}
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        {item.count} units sold
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-extrabold text-pink-400 font-mono">
                      {formatCurrency(item.revenue, settings.currency_symbol)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* PERIODIC SALES INTELLIGENCE: DAY-WISE (WEEK & MONTH) AND MONTH-WISE (YEAR) BREAKDOWN */}
      <SalesBreakdownView
        activeScope={breakdownScope}
        onScopeChange={setBreakdownScope}
        selectedMonthKey={timeframe === "select_month" ? selectedMonthKey : undefined}
        onSelectedMonthKeyChange={(key) => {
          setSelectedMonthKey(key);
          setTimeframe("select_month");
        }}
        externalInvoices={activeInvoices}
      />
    </div>
  );
}
