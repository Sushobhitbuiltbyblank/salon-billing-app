"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { useApp } from "@/context/AppContext";
import { Invoice } from "@/types";
import { formatCurrency, formatDate, generateWhatsAppReceiptUrl } from "@/lib/utils";
import { calculateInvoiceProductSaleTotal, calculateInvoiceSalesBreakdown } from "@/lib/calculations";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  Receipt,
  Search,
  Printer,
  MessageCircle,
  Trash2,
  AlertTriangle,
  FileEdit,
  Shield,
  Filter,
  CheckCircle2,
  Calendar,
  Layers,
  Download,
  RotateCcw,
  X,
  Cloud,
  CloudOff,
  ShoppingBag,
  Loader2,
  Scissors,
  CreditCard,
} from "lucide-react";

export function AdminInvoiceManagement() {
  const {
    invoices,
    deleteInvoice,
    setPrintInvoice,
    setEditingInvoice,
    setWhatsAppInvoice,
    settings,
    currentUser,
    catalog,
    staff,
    isInvoicePendingSync,
    syncPendingInvoices,
    fetchHistoricalInvoices,
  } = useApp();

  const isAdmin = currentUser?.role === "admin";

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedMode, setSelectedMode] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedSaleType, setSelectedSaleType] = useState<string>("all");
  const [datePreset, setDatePreset] = useState<"all" | "today" | "yesterday" | "week" | "month" | "custom">("all");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");

  // ON-DEMAND HISTORICAL INVOICES STATE
  const [historicalInvoices, setHistoricalInvoices] = useState<Invoice[]>([]);
  const [isLoadingHistorical, setIsLoadingHistorical] = useState(false);
  const [historicalSearched, setHistoricalSearched] = useState(false);
  const [historicalTotalCount, setHistoricalTotalCount] = useState<number | null>(null);

  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // COMBINE LOCAL ACTIVE INVOICES WITH ANY ON-DEMAND FETCHED HISTORICAL INVOICES
  const allAvailableInvoices = useMemo(() => {
    if (historicalInvoices.length === 0) return invoices;
    const invMap = new Map<string, Invoice>();
    invoices.forEach((inv) => {
      const key = inv.id || inv.invoice_number;
      invMap.set(key, inv);
    });
    historicalInvoices.forEach((inv) => {
      const key = inv.id || inv.invoice_number;
      if (!invMap.has(key)) {
        invMap.set(key, inv);
      }
    });
    return Array.from(invMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [invoices, historicalInvoices]);

  // FILTERED INVOICES BASED ON DATE, PAYMENT MODE, STATUS, SALE TYPE & SEARCH
  const filteredInvoices = useMemo(() => {
    const now = new Date();

    return allAvailableInvoices.filter((inv) => {
      try {
        const invDate = new Date(inv.created_at);

        // 1. DATE PRESET / RANGE FILTER
        if (datePreset === "today") {
          const isToday =
            invDate.getFullYear() === now.getFullYear() &&
            invDate.getMonth() === now.getMonth() &&
            invDate.getDate() === now.getDate();
          const todayPrefix = `BZ-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
          const hasTodayNumber = Boolean(inv.invoice_number?.includes(todayPrefix));
          if (!isToday && !hasTodayNumber) return false;
        } else if (datePreset === "yesterday") {
          const yesterday = new Date(now);
          yesterday.setDate(now.getDate() - 1);
          const isYesterday =
            invDate.getFullYear() === yesterday.getFullYear() &&
            invDate.getMonth() === yesterday.getMonth() &&
            invDate.getDate() === yesterday.getDate();
          if (!isYesterday) return false;
        } else if (datePreset === "week") {
          const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          if (invDate < sevenDaysAgo) return false;
        } else if (datePreset === "month") {
          const isThisMonth =
            invDate.getFullYear() === now.getFullYear() &&
            invDate.getMonth() === now.getMonth();
          if (!isThisMonth) return false;
        } else if (datePreset === "custom") {
          if (customStartDate) {
            const start = new Date(customStartDate);
            start.setHours(0, 0, 0, 0);
            if (invDate < start) return false;
          }
          if (customEndDate) {
            const end = new Date(customEndDate);
            end.setHours(23, 59, 59, 999);
            if (invDate > end) return false;
          }
        }

        // 2. SALE TYPE FILTER (Product Sale vs Service Sale)
        if (selectedSaleType !== "all") {
          const hasProduct = inv.items?.some((it) => it.item_type === "product");
          const hasService = inv.items?.some((it) => it.item_type !== "product");

          if (selectedSaleType === "product" && !hasProduct) return false;
          if (selectedSaleType === "service" && !hasService) return false;
          if (selectedSaleType === "product_only" && (!hasProduct || hasService)) return false;
          if (selectedSaleType === "service_only" && (!hasService || hasProduct)) return false;
        }

        // 3. PAYMENT MODE FILTER
        if (selectedMode !== "all" && inv.payment_mode !== selectedMode) {
          return false;
        }

        // 4. STATUS FILTER
        if (selectedStatus !== "all" && inv.status !== selectedStatus) {
          return false;
        }

        // 5. SEARCH QUERY
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchesInv = inv.invoice_number?.toLowerCase().includes(q);
          const matchesName = inv.customer_name?.toLowerCase().includes(q);
          const matchesPhone = (inv.customer_phone || "").includes(q);
          return matchesInv || matchesName || matchesPhone;
        }

        return true;
      } catch {
        return false;
      }
    });
  }, [allAvailableInvoices, datePreset, customStartDate, customEndDate, selectedSaleType, selectedMode, selectedStatus, searchQuery]);

  // INFINITE SCROLL / PAGINATION STATE (Smooth virtual rendering of 50 bills at a time)
  const PAGE_SIZE = 50;
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Reset pagination when any filter changes
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [datePreset, customStartDate, customEndDate, selectedSaleType, selectedMode, selectedStatus, searchQuery]);

  // Displayed slice of filtered invoices for fast rendering
  const displayedInvoices = useMemo(() => {
    return filteredInvoices.slice(0, visibleCount);
  }, [filteredInvoices, visibleCount]);

  const hasMoreLocal = visibleCount < filteredInvoices.length;
  const hasMoreCloud = historicalTotalCount !== null && filteredInvoices.length < historicalTotalCount;
  const canLoadMore = hasMoreLocal || hasMoreCloud;

  const handleLoadMore = () => {
    if (hasMoreLocal) {
      setVisibleCount((prev) => Math.min(prev + PAGE_SIZE, filteredInvoices.length));
    } else if (hasMoreCloud && !isLoadingHistorical) {
      handleFetchHistorical(true);
    }
  };

  // Auto-trigger load more when scrolling near bottom
  useEffect(() => {
    if (!sentinelRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isLoadingHistorical) {
          if (visibleCount < filteredInvoices.length) {
            setVisibleCount((prev) => Math.min(prev + PAGE_SIZE, filteredInvoices.length));
          }
        }
      },
      { rootMargin: "300px" }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [visibleCount, filteredInvoices.length, isLoadingHistorical]);

  // ON-DEMAND CLOUD FETCH HANDLER
  const handleFetchHistorical = async (loadMore = false) => {
    setIsLoadingHistorical(true);
    setHistoricalSearched(true);
    try {
      let startIso: string | undefined;
      let endIso: string | undefined;

      const now = new Date();
      if (datePreset === "today") {
        const s = new Date(now);
        s.setHours(0, 0, 0, 0);
        startIso = s.toISOString();
      } else if (datePreset === "yesterday") {
        const s = new Date(now);
        s.setDate(now.getDate() - 1);
        s.setHours(0, 0, 0, 0);
        startIso = s.toISOString();
        const e = new Date(s);
        e.setHours(23, 59, 59, 999);
        endIso = e.toISOString();
      } else if (datePreset === "week") {
        const s = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        startIso = s.toISOString();
      } else if (datePreset === "month") {
        const s = new Date(now.getFullYear(), now.getMonth(), 1);
        startIso = s.toISOString();
      } else if (datePreset === "custom") {
        if (customStartDate) startIso = new Date(customStartDate).toISOString();
        if (customEndDate) {
          const e = new Date(customEndDate);
          e.setHours(23, 59, 59, 999);
          endIso = e.toISOString();
        }
      }

      const offset = loadMore ? historicalInvoices.length : 0;
      const res = await fetchHistoricalInvoices({
        startDate: startIso,
        endDate: endIso,
        searchQuery: searchQuery.trim() || undefined,
        offset,
        limit: 50,
      });

      if (loadMore) {
        setHistoricalInvoices((prev) => [...prev, ...res.invoices]);
      } else {
        setHistoricalInvoices(res.invoices);
      }
      setHistoricalTotalCount(res.totalCount);
    } catch (err) {
      console.error("Failed to fetch historical invoices from cloud:", err);
    } finally {
      setIsLoadingHistorical(false);
    }
  };

  // DYNAMIC KPIS ACCORDING TO CURRENT FILTER
  const settledInvoices = filteredInvoices.filter((i) => i.status !== "void");
  const totalSettledCount = settledInvoices.length;
  const totalVoidCount = filteredInvoices.filter((i) => i.status === "void").length;
  const totalSettledAmount = settledInvoices.reduce((sum, i) => sum + (i.grand_total || 0), 0);

  // Actual realized breakdown: Services Only vs Retail Products vs Membership
  const {
    filteredServicesTotal,
    filteredRetailProductsTotal,
    filteredMembershipTotal,
    filteredMembershipCount,
  } = useMemo(() => {
    let services = 0;
    let retail = 0;
    let membership = 0;
    let mCount = 0;
    settledInvoices.forEach((inv) => {
      const b = calculateInvoiceSalesBreakdown(inv);
      services += b.servicesCollection;
      retail += b.retailProductsCollection;
      membership += b.membershipCollection;
      mCount += b.membershipCount;
    });
    return {
      filteredServicesTotal: services,
      filteredRetailProductsTotal: retail,
      filteredMembershipTotal: membership,
      filteredMembershipCount: mCount,
    };
  }, [settledInvoices]);

  // RESET ALL FILTERS
  const handleResetFilters = () => {
    setDatePreset("all");
    setCustomStartDate("");
    setCustomEndDate("");
    setSelectedMode("all");
    setSelectedStatus("all");
    setSelectedSaleType("all");
    setSearchQuery("");
    setHistoricalInvoices([]);
    setHistoricalSearched(false);
    setHistoricalTotalCount(null);
    setVisibleCount(PAGE_SIZE);
  };

  // HANDLE PERMANENT DELETE
  const handleConfirmDelete = async () => {
    if (!isAdmin) {
      alert("Permission Denied: Only Salon Administrator can permanently delete invoices.");
      return;
    }
    if (!invoiceToDelete) return;
    setIsDeleting(true);
    try {
      await deleteInvoice(invoiceToDelete.id);
      setInvoiceToDelete(null);
    } catch (err) {
      console.error("Failed to delete invoice:", err);
    } finally {
      setIsDeleting(false);
    }
  };

  // EXPORT INVOICE LIST CSV
  const handleExportCSV = () => {
    const rows = [
      ["INVOICE #", "DATE & TIME", "CUSTOMER", "PHONE", "PAYMENT MODE", "STATUS", "SUBTOTAL", "DISCOUNT", "TAX", "GRAND TOTAL"],
      ...filteredInvoices.map((inv) => [
        inv.invoice_number,
        new Date(inv.created_at).toLocaleString("en-IN"),
        inv.customer_name,
        inv.customer_phone || "N/A",
        inv.payment_mode.toUpperCase(),
        inv.status.toUpperCase(),
        inv.subtotal,
        inv.discount_amount,
        inv.tax_amount,
        inv.grand_total,
      ]),
    ];

    const csvContent = "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Belezia_Invoices_${datePreset}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* ADMIN HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-950/80 p-4 rounded-2xl border border-zinc-800 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 border border-rose-500/30">
            <Receipt className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <span>Invoice Master Audit & Historical Logs</span>
              <Badge variant={isAdmin ? "destructive" : "secondary"} className="text-[10px] py-0 px-2 font-mono font-bold">
                {isAdmin ? "👑 Admin Access" : "💼 Receptionist Audit"}
              </Badge>
            </h3>
            <p className="text-xs text-zinc-400">
              Audit all-time transactions across any date range, reprint receipts, edit invoices, or export CSV accounting logs.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            className="gap-1.5 text-xs text-purple-300 hover:text-white border-purple-800/80 hover:bg-purple-950/60 h-9 px-3 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {/* DATE FILTER PRESETS BAR */}
      <div className="p-3 rounded-2xl bg-zinc-900/90 border border-zinc-800 space-y-3 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mr-1 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-purple-400" />
              <span>Date Filter:</span>
            </span>

            <button
              onClick={() => setDatePreset("all")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                datePreset === "all"
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "bg-zinc-800/80 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              All Time ({invoices.length})
            </button>

            <button
              onClick={() => setDatePreset("today")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                datePreset === "today"
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "bg-zinc-800/80 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              Today
            </button>

            <button
              onClick={() => setDatePreset("yesterday")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                datePreset === "yesterday"
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "bg-zinc-800/80 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              Yesterday
            </button>

            <button
              onClick={() => setDatePreset("week")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                datePreset === "week"
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "bg-zinc-800/80 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              Last 7 Days
            </button>

            <button
              onClick={() => setDatePreset("month")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                datePreset === "month"
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "bg-zinc-800/80 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              This Month
            </button>

            <button
              onClick={() => setDatePreset("custom")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                datePreset === "custom"
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "bg-zinc-800/80 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              Custom Range
            </button>
          </div>

          {(datePreset !== "all" || selectedMode !== "all" || selectedStatus !== "all" || selectedSaleType !== "all" || searchQuery) && (
            <button
              onClick={handleResetFilters}
              className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-rose-400 transition-all cursor-pointer self-start lg:self-center"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>

        {/* CUSTOM DATE RANGE INPUTS */}
        {datePreset === "custom" && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80 animate-in fade-in duration-150">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-zinc-400">From:</span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="h-8 px-2.5 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-200 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-zinc-400">To:</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="h-8 px-2.5 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-200 focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
            </div>

            {(customStartDate || customEndDate) && (
              <button
                onClick={() => {
                  setCustomStartDate("");
                  setCustomEndDate("");
                }}
                className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-0.5 px-2 py-1 bg-zinc-800 rounded-lg"
              >
                <X className="h-3 w-3" />
                <span>Clear Dates</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* DYNAMIC KPI METRIC CARDS: SERVICES ONLY, PRODUCTS, MEMBERSHIP & TOTAL SETTLED */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <Card className="p-3.5 bg-zinc-950/80 border-zinc-800">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Filtered Invoices</span>
            <Receipt className="h-4 w-4 text-purple-400" />
          </div>
          <div className="mt-2 text-xl font-black text-white font-mono">{filteredInvoices.length}</div>
          <div className="text-[10px] text-zinc-500 mt-1">
            {totalSettledCount} active / {totalVoidCount} voided
          </div>
        </Card>

        <Card className="p-3.5 bg-zinc-950/80 border-indigo-500/25">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider">Services Only</span>
            <div className="h-6 w-6 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
              <Scissors className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-indigo-300 font-mono">
            {formatCurrency(filteredServicesTotal, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">Services &amp; packages</div>
        </Card>

        <Card className="p-3.5 bg-zinc-950/80 border-pink-500/25">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-pink-300 uppercase tracking-wider">Total Products</span>
            <div className="h-6 w-6 rounded-lg bg-pink-500/20 text-pink-400 flex items-center justify-center">
              <ShoppingBag className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-pink-400 font-mono">
            {formatCurrency(filteredRetailProductsTotal, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            Retail inventory only
          </div>
        </Card>

        <Card className="p-3.5 bg-zinc-950/80 border-amber-500/25">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">Total Membership</span>
            <div className="h-6 w-6 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <CreditCard className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-amber-300 font-mono">
            {formatCurrency(filteredMembershipTotal, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-zinc-400 mt-1">
            {filteredMembershipCount} membership{filteredMembershipCount === 1 ? "" : "s"}
          </div>
        </Card>

        <Card className="p-3.5 bg-gradient-to-br from-emerald-950/40 via-zinc-950 to-zinc-900/90 border-emerald-500/30">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider">Settled Revenue</span>
            <div className="h-6 w-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-emerald-400 font-mono">
            {formatCurrency(totalSettledAmount, settings.currency_symbol)}
          </div>
          <div className="text-[10px] text-emerald-400/80 mt-1 font-semibold">
            {datePreset === "all" ? "All time volume" : `${datePreset} volume`}
          </div>
        </Card>
      </div>

      {/* SEARCH AND FILTER CONTROLS */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Search by Invoice #, Client Name, or Mobile Number..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-3 text-xs bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedSaleType}
            onChange={(e) => setSelectedSaleType(e.target.value)}
            className="h-9 px-3 text-xs bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-300 focus:outline-none focus:ring-1 focus:ring-purple-500 font-medium"
          >
            <option value="all">All Sales (All Items)</option>
            <option value="product">Product Sale</option>
            <option value="product_only">Product Only</option>
          </select>

          <select
            value={selectedMode}
            onChange={(e) => setSelectedMode(e.target.value)}
            className="h-9 px-3 text-xs bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-300 focus:outline-none focus:ring-1 focus:ring-purple-500"
          >
            <option value="all">All Payment Modes</option>
            <option value="upi">UPI / Online</option>
            <option value="cash">Cash in Drawer</option>
            <option value="card">Card / POS</option>
            <option value="split">Split Payment</option>
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="h-9 px-3 text-xs bg-zinc-950 border border-zinc-800 rounded-xl text-zinc-300 focus:outline-none focus:ring-1 focus:ring-purple-500"
          >
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="void">Void</option>
          </select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleFetchHistorical(false)}
            disabled={isLoadingHistorical}
            className="h-9 px-3 text-xs gap-1.5 border-purple-800/80 bg-purple-950/30 hover:bg-purple-900/40 text-purple-200 cursor-pointer shrink-0"
            title="Search older historical records from Supabase Cloud"
          >
            {isLoadingHistorical ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Cloud className="h-3.5 w-3.5 text-purple-400" />
            )}
            <span>{isLoadingHistorical ? "Querying..." : "Search Cloud Archive"}</span>
          </Button>
        </div>
      </div>

      {/* INVOICE TABLE */}
      <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/80 overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-zinc-900/90 text-zinc-400 uppercase tracking-wider font-semibold text-[10px] border-b border-zinc-800">
                <th className="py-3 px-4 text-center w-40">Actions</th>
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Services / Products</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4 text-right">Grand Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-zinc-500">
                    <Receipt className="h-10 w-10 mx-auto mb-2 opacity-30 text-zinc-400" />
                    <p className="font-semibold text-sm">No invoices found matching criteria</p>
                    <p className="text-xs text-zinc-600 mt-0.5">
                      Try selecting a different date preset or clearing search filters.
                    </p>
                  </td>
                </tr>
              ) : (
                displayedInvoices.map((inv) => {
                  const isVoid = inv.status === "void";

                  return (
                    <tr
                      key={inv.id}
                      className={`hover:bg-zinc-900/60 transition-colors ${
                        isVoid ? "opacity-45 line-through bg-zinc-950/40" : ""
                      }`}
                    >
                      {/* ADMIN ACTIONS ON THE LEFT: PRINT, EDIT, WHATSAPP, DELETE */}
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {/* PRINT */}
                          <button
                            type="button"
                            onClick={() => setPrintInvoice(inv)}
                            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-purple-600 text-zinc-300 hover:text-white transition-all cursor-pointer shadow-sm"
                            title="Print / View Receipt"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>

                          {/* EDIT INVOICE */}
                          <button
                            type="button"
                            onClick={() => setEditingInvoice(inv)}
                            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-blue-600 text-zinc-300 hover:text-white transition-all cursor-pointer shadow-sm"
                            title="Edit Invoice"
                          >
                            <FileEdit className="h-3.5 w-3.5 text-blue-400 hover:text-white" />
                          </button>

                          {/* WHATSAPP SHARE & DIGITAL BILL MODAL */}
                          <button
                            type="button"
                            onClick={() => setWhatsAppInvoice(inv)}
                            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-emerald-600 text-zinc-300 hover:text-white transition-all cursor-pointer shadow-sm"
                            title="Send WhatsApp Bill / Share PDF & Image"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-emerald-400 hover:text-white" />
                          </button>

                          {/* PERMANENT DELETE (ADMIN ONLY) */}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setInvoiceToDelete(inv)}
                              className="p-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-600 border border-rose-800/40 hover:border-rose-600 text-rose-400 hover:text-white transition-all group cursor-pointer shadow-sm"
                              title="Permanently Delete Invoice (Admin Only)"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* INVOICE NUMBER */}
                      <td className="py-3 px-4 font-mono font-bold text-white">
                        <div className="flex items-center gap-2">
                          <span>#{inv.invoice_number}</span>
                          {isVoid && (
                            <Badge variant="destructive" className="text-[9px] py-0 px-1">
                              VOID
                            </Badge>
                          )}
                        </div>
                        {isInvoicePendingSync(inv.id) ? (
                          <button
                            type="button"
                            onClick={() => syncPendingInvoices()}
                            title="Saved in local offline queue. Click to sync to cloud now."
                            className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition-all cursor-pointer mt-1"
                          >
                            <CloudOff className="h-2.5 w-2.5" />
                            <span>Sync Pending</span>
                          </button>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-[9px] text-emerald-400/80 font-medium mt-1"
                            title="Synced to cloud database"
                          >
                            <Cloud className="h-2.5 w-2.5 text-emerald-400" />
                            <span>Synced</span>
                          </span>
                        )}
                      </td>

                      {/* DATE */}
                      <td className="py-3 px-4 text-zinc-400 whitespace-nowrap">
                        <div>{formatDate(inv.created_at)}</div>
                        <div className="text-[10px] text-zinc-500 font-mono">
                          {new Date(inv.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </div>
                      </td>

                      {/* CUSTOMER */}
                      <td className="py-3 px-4">
                        <div className="font-bold text-white flex items-center gap-1.5">
                          <span>{inv.customer_name}</span>
                        </div>
                        {inv.customer_phone && (
                          <div className="text-[10px] text-zinc-400 font-mono">{inv.customer_phone}</div>
                        )}
                      </td>

                      {/* ITEMS SUMMARY WITH SEPARATE SERVICES AND PRODUCTS LIST */}
                      <td className="py-3 px-4 max-w-sm">
                        {(() => {
                          const allItems = inv.items || [];
                          const serviceItems = allItems.filter((it) => it.item_type !== "product");
                          const productItems = allItems.filter((it) => it.item_type === "product");

                          if (allItems.length === 0) {
                            return <span className="text-zinc-500 text-xs italic">No items</span>;
                          }

                          return (
                            <div className="space-y-2">
                              {/* 1. SERVICES LIST */}
                              {serviceItems.length > 0 && (
                                <div className="space-y-1">
                                  {productItems.length > 0 && (
                                    <div className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">
                                      Services
                                    </div>
                                  )}
                                  {serviceItems.map((item, iIdx) => {
                                    let services = item.package_services;
                                    if (
                                      (!services || services.length === 0) &&
                                      (item.item_type === "package" ||
                                        (item.package_service_ids && item.package_service_ids.length > 0))
                                    ) {
                                      const catItem = catalog.find(
                                        (c) =>
                                          c.id === item.item_id ||
                                          c.name.toLowerCase().trim() === item.item_name.toLowerCase().trim()
                                      );
                                      if (catItem && catItem.package_service_ids && catItem.package_service_ids.length > 0) {
                                        services = catItem.package_service_ids
                                          .map((sId) => catalog.find((c) => c.id === sId))
                                          .filter(Boolean)
                                          .map((s) => ({
                                            service_id: s!.id,
                                            service_name: s!.name,
                                            price: Math.round(item.unit_price / catItem.package_service_ids!.length),
                                            primary_staff_id: item.primary_staff_id,
                                          }));
                                      }
                                    }

                                    const isPkg = item.item_type === "package" || (services && services.length > 0);
                                    const primaryStaffName = staff.find((s) => s.id === item.primary_staff_id)?.name;

                                    return (
                                      <div key={item.id || `svc-${iIdx}`} className="text-xs">
                                        {isPkg ? (
                                          <div className="bg-purple-950/40 border border-purple-800/50 rounded-lg p-1.5 space-y-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="text-[9px] font-extrabold uppercase px-1 py-0.2 rounded bg-gradient-to-r from-purple-500 to-pink-500 text-white">
                                                Package Combo
                                              </span>
                                              <span className="font-bold text-pink-200">
                                                {item.item_name} {item.quantity > 1 ? `(x${item.quantity})` : ""}
                                              </span>
                                            </div>
                                            {services && services.length > 0 && (
                                              <div className="text-[10.5px] text-zinc-300 pl-2 border-l border-purple-700/60 space-y-0.5 mt-1">
                                                {services.map((ps, pIdx) => {
                                                  const sName =
                                                    staff.find((s) => s.id === ps.primary_staff_id)?.name ||
                                                    primaryStaffName;
                                                  return (
                                                    <div key={pIdx} className="flex items-center justify-between gap-1.5">
                                                      <span className="text-zinc-200">
                                                        • {ps.service_name}{" "}
                                                        {sName && (
                                                          <span className="text-purple-300 font-medium">({sName})</span>
                                                        )}
                                                      </span>
                                                      <span className="text-emerald-400 font-mono font-semibold">
                                                        ₹{ps.price}
                                                      </span>
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="flex items-center justify-between text-zinc-200">
                                            <span>
                                              • <span className="font-semibold text-white">{item.item_name}</span>{" "}
                                              {item.quantity > 1 ? `(x${item.quantity})` : ""}
                                              {item.staff_splits && item.staff_splits.length > 1 ? (
                                                <span className="text-purple-300 text-[10.5px] ml-1 font-medium">
                                                  ({item.staff_splits.map((sp) => `${sp.staff_name || staff.find((s) => s.id === sp.staff_id)?.name || "Staff"}: ₹${sp.amount}`).join(" • ")})
                                                </span>
                                              ) : primaryStaffName ? (
                                                <span className="text-purple-400 text-[10.5px] ml-1">
                                                  ({primaryStaffName})
                                                </span>
                                              ) : null}
                                            </span>
                                            {item.total_price !== undefined && (
                                              <span className="text-[11px] font-mono text-zinc-400 ml-2">
                                                ₹{item.total_price}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* 2. PRODUCT LIST (ONLY IF PURCHASED) */}
                              {productItems.length > 0 && (() => {
                                const prodSale = calculateInvoiceProductSaleTotal(inv);
                                const hasDiscount = (inv.discount_amount || 0) > 0;
                                return (
                                  <div className="space-y-1 pt-1.5 border-t border-zinc-800/80">
                                    <div className="flex items-center justify-between text-[10px] font-bold text-pink-400 uppercase tracking-wider">
                                      <span>Product</span>
                                      {hasDiscount && (
                                        <span className="font-mono text-pink-300 font-semibold normal-case text-[10px]">
                                          Net Sale: {formatCurrency(prodSale, settings.currency_symbol)}
                                        </span>
                                      )}
                                    </div>
                                    {productItems.map((item, pIdx) => {
                                      const primaryStaffName = staff.find((s) => s.id === item.primary_staff_id)?.name;
                                      return (
                                        <div key={item.id || `prod-${pIdx}`} className="flex items-center justify-between text-zinc-200 text-xs">
                                          <span>
                                            • <span className="font-semibold text-pink-200">{item.item_name}</span>{" "}
                                            {item.quantity > 1 ? (
                                              <span className="text-zinc-400 font-mono text-[11px]">(x{item.quantity})</span>
                                            ) : (
                                              ""
                                            )}
                                            {item.staff_splits && item.staff_splits.length > 1 ? (
                                              <span className="text-pink-300 text-[10.5px] ml-1 font-medium">
                                                ({item.staff_splits.map((sp) => `${sp.staff_name || staff.find((s) => s.id === sp.staff_id)?.name || "Staff"}: ₹${sp.amount}`).join(" • ")})
                                              </span>
                                            ) : primaryStaffName ? (
                                              <span className="text-purple-400 text-[10.5px] ml-1">
                                                ({primaryStaffName})
                                              </span>
                                            ) : null}
                                          </span>
                                          {item.total_price !== undefined && (
                                            <span className="text-[11px] font-mono text-pink-300 ml-2">
                                              ₹{item.total_price}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })()}
                      </td>

                      {/* PAYMENT MODE & STATUS */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant={
                              inv.payment_mode === "cash"
                                ? "success"
                                : inv.payment_mode === "upi"
                                ? "purple"
                                : "secondary"
                            }
                            className="text-[10px] uppercase font-bold"
                          >
                            {inv.payment_mode}
                          </Badge>
                        </div>
                      </td>

                      {/* GRAND TOTAL */}
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-emerald-400 text-sm">
                        {formatCurrency(inv.grand_total, settings.currency_symbol)}
                        {(inv.discount_amount || 0) > 0 && (
                          <div className="text-[10px] font-normal text-rose-400/90 font-sans mt-0.5">
                            Disc: -{formatCurrency(inv.discount_amount, settings.currency_symbol)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* INFINITE SCROLL SENTINEL & LOAD MORE BAR */}
        {filteredInvoices.length > displayedInvoices.length && (
          <div className="p-3 bg-zinc-900/40 border-t border-zinc-800/80 flex items-center justify-between text-xs text-zinc-400">
            <span className="font-mono text-[11px] text-zinc-400">
              Showing {displayedInvoices.length} of {filteredInvoices.length} bills (Scroll down to auto-load)
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleLoadMore}
              className="h-7 text-xs text-purple-400 hover:text-white hover:bg-purple-950/40 cursor-pointer"
            >
              Load Next 50 Bills ↓
            </Button>
          </div>
        )}
        <div ref={sentinelRef} className="h-4 w-full pointer-events-none" />

        {/* CLOUD HISTORICAL ARCHIVE FOOTER */}
        <div className="p-3 bg-zinc-900/60 border-t border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-zinc-400">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-400"></span>
            <span>Local Active Cache: up to 2,000 recent invoices (safeguards browser storage quota)</span>
            {displayedInvoices.length < filteredInvoices.length && (
              <Badge variant="secondary" className="text-[10px] font-mono py-0 px-2 font-bold">
                Showing {displayedInvoices.length} of {filteredInvoices.length}
              </Badge>
            )}
            {historicalInvoices.length > 0 && (
              <Badge variant="purple" className="text-[10px] font-mono py-0 px-2 font-bold">
                +{historicalInvoices.length} loaded from Cloud Archive
              </Badge>
            )}
            {historicalTotalCount !== null && (
              <span className="text-[11px] text-zinc-500 font-mono">
                ({filteredInvoices.length} of {historicalTotalCount} matching)
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleFetchHistorical(historicalInvoices.length > 0)}
              disabled={isLoadingHistorical}
              className="h-8 px-3 text-xs gap-1.5 border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
            >
              {isLoadingHistorical ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Cloud className="h-3 w-3 text-purple-400" />
              )}
              <span>
                {historicalInvoices.length > 0
                  ? "Load More Older Invoices from Supabase"
                  : "Load Older Historical Invoices from Supabase"}
              </span>
            </Button>
          </div>
        </div>
      </div>

      {/* DEDICATED DELETE CONFIRMATION DIALOG (ADMIN ONLY) */}
      <Dialog open={!!invoiceToDelete} onOpenChange={(open) => !open && setInvoiceToDelete(null)} maxWidth="md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-rose-400 text-base font-extrabold flex items-center gap-2">
                Permanently Delete Invoice #{invoiceToDelete?.invoice_number}
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-400">
                Action requires Administrator credentials
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {invoiceToDelete && (
          <div className="space-y-4 py-2 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-900/40 text-rose-300 text-xs flex items-start gap-2.5">
              <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-rose-200">Warning: Permanent Deletion</p>
                <p className="text-[11px] text-rose-300/90 mt-0.5 leading-relaxed">
                  This will permanently delete this invoice record from both local storage and Supabase Cloud. Sales revenue, tax records, and commissions tied to this invoice will be adjusted.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">Client:</span>
                <span className="font-bold text-white">{invoiceToDelete.customer_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Amount:</span>
                <span className="font-mono font-bold text-emerald-400">
                  {formatCurrency(invoiceToDelete.grand_total, settings.currency_symbol)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Date:</span>
                <span className="text-zinc-300">{formatDate(invoiceToDelete.created_at)}</span>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setInvoiceToDelete(null)}
            className="text-xs"
            disabled={isDeleting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirmDelete}
            disabled={isDeleting}
            className="gap-1.5 text-xs bg-rose-600 hover:bg-rose-700 font-bold cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            {isDeleting ? "Deleting from Cloud..." : "Confirm Permanent Delete"}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
