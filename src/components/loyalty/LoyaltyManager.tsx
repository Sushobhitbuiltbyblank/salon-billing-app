"use client";

import React, { useMemo, useState } from "react";
import { useApp } from "@/context/AppContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  buildDailyLoyaltySummary,
  computeActiveLoyaltyLiability,
  formatLoyaltyDate,
  getLoyaltyBalanceStatus,
  getReminderTypeForDaysLeft,
} from "@/lib/loyaltyUtils";
import { getTodayDateString, computeExpiryDate } from "@/lib/membershipUtils";
import { normalizePhoneNumber, unifyCustomerList } from "@/lib/customerUtils";
import { formatCurrency } from "@/lib/utils";
import { LoyaltySettings, WhatsAppReminderLog, WhatsAppReminderType } from "@/types";
import {
  Gift,
  Coins,
  TrendingUp,
  Clock,
  Settings,
  Users,
  BarChart3,
  Search,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Calendar,
  ShieldCheck,
  Loader2,
} from "lucide-react";

type LoyaltySubTab = "dashboard" | "customers" | "settings";
type DateRangePreset = "today" | "last_7_days" | "this_month" | "custom";
type ExpiryFilter = "all" | "15d" | "7d" | "1d";

export function LoyaltyManager() {
  const {
    customers,
    invoices,
    settings,
    loyaltySettings,
    customerLoyalty,
    loyaltyTransactions,
    whatsappReminderLogs,
    refreshLoyalty,
    updateLoyaltySettings,
    sendLoyaltyWhatsApp,
  } = useApp();

  const [subTab, setSubTab] = useState<LoyaltySubTab>("dashboard");
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Tab 1: Date range filter state
  const todayStr = getTodayDateString();
  const [rangePreset, setRangePreset] = useState<DateRangePreset>("last_7_days");
  const [customStart, setCustomStart] = useState(() => computeExpiryDate(todayStr, -29));
  const [customEnd, setCustomEnd] = useState(() => todayStr);

  // Tab 2: Customer Points & Expiry Reminders state
  const [searchQuery, setSearchQuery] = useState("");
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilter>("all");
  const [sendingCustomerId, setSendingCustomerId] = useState<string | null>(null);
  const [sweepBusy, setSweepBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Tab 3: Loyalty Settings draft state
  const [settingsForm, setSettingsForm] = useState<LoyaltySettings>(() => loyaltySettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedBanner, setSettingsSavedBanner] = useState(false);

  // Sync form when remote settings finish hydrating
  React.useEffect(() => {
    setSettingsForm(loyaltySettings);
  }, [loyaltySettings]);

  const currency = settings.currency_symbol || "₹";

  // Date bounds calculation
  const { startYmd, endYmd } = useMemo(() => {
    const today = getTodayDateString();
    if (rangePreset === "today") return { startYmd: today, endYmd: today };
    if (rangePreset === "last_7_days") {
      return { startYmd: computeExpiryDate(today, -6), endYmd: today };
    }
    if (rangePreset === "this_month") {
      return { startYmd: `${today.slice(0, 7)}-01`, endYmd: today };
    }
    return {
      startYmd: customStart || today,
      endYmd: customEnd || today,
    };
  }, [rangePreset, customStart, customEnd]);

  // Always compute Today KPIs + Total Active Liability
  const todayStats = useMemo(() => {
    const today = getTodayDateString();
    return buildDailyLoyaltySummary(loyaltyTransactions, today, today);
  }, [loyaltyTransactions]);

  const activeLiability = useMemo(
    () => computeActiveLoyaltyLiability(customerLoyalty, loyaltySettings.point_value_inr),
    [customerLoyalty, loyaltySettings.point_value_inr]
  );

  // Range summary table
  const rangeSummary = useMemo(
    () => buildDailyLoyaltySummary(loyaltyTransactions, startYmd, endYmd),
    [loyaltyTransactions, startYmd, endYmd]
  );

  // Unified customer lookup map for Tab 2
  const allCustomers = useMemo(() => unifyCustomerList(customers, invoices), [customers, invoices]);
  const customerById = useMemo(() => {
    const map = new Map<string, { name: string; phone: string }>();
    for (const c of allCustomers) {
      if (c.id) {
        map.set(c.id, {
          name: c.name || "Guest",
          phone: normalizePhoneNumber(c.phone) || c.phone || "",
        });
      }
    }
    return map;
  }, [allCustomers]);

  // Map latest WhatsApp reminder log per customer + expiry snapshot
  const latestReminderByCustomer = useMemo(() => {
    const map = new Map<string, WhatsAppReminderLog[]>();
    for (const log of whatsappReminderLogs || []) {
      if (log.reminder_type === "bill_summary") continue;
      const arr = map.get(log.customer_id) || [];
      arr.push(log);
      map.set(log.customer_id, arr);
    }
    return map;
  }, [whatsappReminderLogs]);

  // Build searchable loyalty table rows
  const customerRows = useMemo(() => {
    const minReminderPts = Math.max(0, Number(loyaltySettings.min_points_for_reminder) || 0);
    const q = searchQuery.trim().toLowerCase();

    return (customerLoyalty || [])
      .map((row) => {
        const custInfo = customerById.get(row.customer_id);
        const name = custInfo?.name || "Registered Client";
        const phone = custInfo?.phone || "";
        const status = getLoyaltyBalanceStatus(row);
        const rupeeValue = Math.round(row.points_balance * loyaltySettings.point_value_inr * 100) / 100;
        const logs = latestReminderByCustomer.get(row.customer_id) || [];

        // Match reminder log for the filter's milestone or the most recent expiry reminder for current expiry_date
        const expectedType: WhatsAppReminderType | null =
          expiryFilter === "15d"
            ? "expiry_15d"
            : expiryFilter === "7d"
            ? "expiry_7d"
            : expiryFilter === "1d"
            ? "expiry_1d"
            : status.daysUntilExpiry !== null
            ? getReminderTypeForDaysLeft(status.daysUntilExpiry)
            : null;

        const matchingLog =
          (expectedType
            ? logs.find(
                (l) =>
                  l.reminder_type === expectedType &&
                  (!row.expiry_date || l.expiry_date_snapshot === row.expiry_date)
              )
            : undefined) ||
          logs.find((l) => !row.expiry_date || l.expiry_date_snapshot === row.expiry_date) ||
          logs[0] ||
          null;

        return {
          ...row,
          name,
          phone,
          status,
          rupeeValue,
          matchingLog,
        };
      })
      .filter((item) => {
        if (q) {
          const matchesSearch =
            item.name.toLowerCase().includes(q) ||
            item.phone.toLowerCase().includes(q);
          if (!matchesSearch) return false;
        }

        if (expiryFilter !== "all") {
          if (item.points_balance < minReminderPts) return false;
          if (item.status.isExpired || item.status.daysUntilExpiry === null) return false;
          const days = item.status.daysUntilExpiry;
          if (expiryFilter === "15d" && !(days >= 0 && days <= 15)) return false;
          if (expiryFilter === "7d" && !(days >= 0 && days <= 7)) return false;
          if (expiryFilter === "1d" && !(days >= 0 && days <= 1)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (expiryFilter !== "all") {
          return (a.status.daysUntilExpiry ?? 9999) - (b.status.daysUntilExpiry ?? 9999);
        }
        return b.points_balance - a.points_balance;
      });
  }, [
    customerLoyalty,
    customerById,
    loyaltySettings.point_value_inr,
    loyaltySettings.min_points_for_reminder,
    searchQuery,
    expiryFilter,
    latestReminderByCustomer,
  ]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refreshLoyalty();
    setIsRefreshing(false);
  };

  const handleSendManualReminder = async (row: (typeof customerRows)[number]) => {
    if (!row.phone) {
      setActionFeedback({
        type: "error",
        text: `Cannot send WhatsApp to ${row.name}: mobile number is missing.`,
      });
      return;
    }

    setSendingCustomerId(row.customer_id);
    setActionFeedback(null);

    const daysLeft = Math.max(0, row.status.daysUntilExpiry ?? 0);
    const reminderType: WhatsAppReminderType =
      expiryFilter === "15d"
        ? "expiry_15d"
        : expiryFilter === "7d"
        ? "expiry_7d"
        : expiryFilter === "1d"
        ? "expiry_1d"
        : getReminderTypeForDaysLeft(daysLeft) ||
          (daysLeft <= 1 ? "expiry_1d" : daysLeft <= 7 ? "expiry_7d" : "expiry_15d");

    const res = await sendLoyaltyWhatsApp({
      mode: "expiry_manual",
      customer_id: row.customer_id,
      phone: row.phone,
      customer_name: row.name,
      points_balance: row.points_balance,
      rupee_value: row.rupeeValue,
      days_left: daysLeft,
      expiry_date: row.expiry_date,
      reminder_type: reminderType,
    });

    setSendingCustomerId(null);
    if (res.success) {
      setActionFeedback({
        type: "success",
        text: `WhatsApp expiry reminder sent to ${row.name} (${row.phone}).`,
      });
    } else {
      setActionFeedback({
        type: "error",
        text: `WhatsApp send failed for ${row.name}: ${res.error || "Check Meta API configuration."}`,
      });
    }
  };

  const handleTriggerExpirySweep = async () => {
    setSweepBusy(true);
    setActionFeedback(null);
    const res = await sendLoyaltyWhatsApp({ mode: "expiry_sweep" });
    setSweepBusy(false);
    if (res.success) {
      setActionFeedback({
        type: "success",
        text: "Expiry reminder sweep completed and logged.",
      });
    } else {
      setActionFeedback({
        type: "error",
        text: `Expiry sweep finished with errors: ${res.error || "Check Meta API configuration."}`,
      });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSavedBanner(false);
    await updateLoyaltySettings(settingsForm);
    setSavingSettings(false);
    setSettingsSavedBanner(true);
    setTimeout(() => setSettingsSavedBanner(false), 4000);
  };

  return (
    <div className="max-w-7xl mx-auto w-full space-y-5 py-2">
      {/* HEADER BAR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-800">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Gift className="h-5 w-5 text-amber-400" />
            <span>Loyalty Points &amp; Automated WhatsApp Reminders</span>
            {!loyaltySettings.is_active && (
              <Badge variant="outline" className="text-[10px] bg-rose-950/60 text-rose-300 border-rose-500/40">
                PAUSED
              </Badge>
            )}
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Ledger-backed service points ({loyaltySettings.points_per_rupee} pt / {currency}1 • 1 pt ={" "}
            {currency}
            {loyaltySettings.point_value_inr.toFixed(2)} • {loyaltySettings.expiry_days}-day rolling validity)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="text-xs h-8 gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            Sync Ledger
          </Button>
        </div>
      </div>

      {/* SUB-TAB SWITCHER */}
      <div className="flex flex-wrap items-center gap-2 bg-zinc-900/90 p-1.5 rounded-2xl border border-zinc-800 w-fit">
        {[
          { id: "dashboard", label: "Dashboard & Daily Stats", icon: BarChart3 },
          { id: "customers", label: "Customer Points & Expiry Reminders", icon: Users },
          { id: "settings", label: "Loyalty Settings", icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as LoyaltySubTab)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                active
                  ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-800"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* =========================================================================
          TAB 1: DASHBOARD & DAILY STATS
          ========================================================================= */}
      {subTab === "dashboard" && (
        <div className="space-y-5">
          {/* TOP 3 KPI CARDS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-zinc-900/80 border border-emerald-500/25 shadow-lg space-y-1">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Today&apos;s Points Provided</span>
                <TrendingUp className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-black text-emerald-400 font-mono">
                +{todayStats.totalEarned.toLocaleString("en-IN")} pts
              </div>
              <div className="text-[11px] text-zinc-400 font-mono">
                Equivalent: {formatCurrency(todayStats.totalEarnValue, currency)}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-zinc-900/80 border border-amber-500/25 shadow-lg space-y-1">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Today&apos;s Points Utilized</span>
                <Coins className="h-4 w-4 text-amber-400" />
              </div>
              <div className="text-2xl font-black text-amber-300 font-mono">
                {todayStats.totalUsed.toLocaleString("en-IN")} pts
              </div>
              <div className="text-[11px] text-zinc-400 font-mono">
                Redeemed discount: {formatCurrency(todayStats.totalRedeemValue, currency)}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-zinc-900/80 border border-purple-500/25 shadow-lg space-y-1">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Total Active Points Liability</span>
                <Sparkles className="h-4 w-4 text-purple-400" />
              </div>
              <div className="text-2xl font-black text-purple-300 font-mono">
                {activeLiability.totalActivePoints.toLocaleString("en-IN")} pts
              </div>
              <div className="text-[11px] text-zinc-400 font-mono">
                {formatCurrency(activeLiability.totalLiabilityInr, currency)} across{" "}
                {activeLiability.activeCustomersCount} active clients
              </div>
            </div>
          </div>

          {/* DATE RANGE FILTER + PERIOD SUMMARY */}
          <div className="p-4 rounded-2xl bg-zinc-900/70 border border-zinc-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Calendar className="h-4 w-4 text-purple-400" />
                <span>Daily Points Breakdown</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "today", label: "Today" },
                  { id: "last_7_days", label: "Last 7 Days" },
                  { id: "this_month", label: "This Month" },
                  { id: "custom", label: "Custom" },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setRangePreset(p.id as DateRangePreset)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      rangePreset === p.id
                        ? "bg-purple-600 text-white"
                        : "bg-zinc-950 text-zinc-400 border border-zinc-800 hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}

                {rangePreset === "custom" && (
                  <div className="flex items-center gap-1.5 ml-1">
                    <input
                      type="date"
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="h-8 px-2 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-200 font-mono"
                    />
                    <span className="text-xs text-zinc-500">to</span>
                    <input
                      type="date"
                      value={customEnd}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="h-8 px-2 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-200 font-mono"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* RANGE TOTALS STRIP */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 text-xs">
              <div>
                <span className="text-zinc-400 block">Period Provided</span>
                <strong className="text-emerald-400 font-mono text-sm">
                  +{rangeSummary.totalEarned.toLocaleString("en-IN")} pts
                </strong>
              </div>
              <div>
                <span className="text-zinc-400 block">Provided Value</span>
                <strong className="text-zinc-200 font-mono text-sm">
                  {formatCurrency(rangeSummary.totalEarnValue, currency)}
                </strong>
              </div>
              <div>
                <span className="text-zinc-400 block">Period Utilized</span>
                <strong className="text-amber-300 font-mono text-sm">
                  {rangeSummary.totalUsed.toLocaleString("en-IN")} pts
                </strong>
              </div>
              <div>
                <span className="text-zinc-400 block">Utilized Discount</span>
                <strong className="text-zinc-200 font-mono text-sm">
                  {formatCurrency(rangeSummary.totalRedeemValue, currency)}
                </strong>
              </div>
            </div>

            {/* DAILY TABLE */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 uppercase text-[10px]">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">Points Provided</th>
                    <th className="py-2.5 px-3 text-right">Provided Value</th>
                    <th className="py-2.5 px-3 text-right">Points Utilized</th>
                    <th className="py-2.5 px-3 text-right">Utilized Value</th>
                    <th className="py-2.5 px-3 text-right">Net Ledger Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {rangeSummary.rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-zinc-500">
                        No loyalty transactions recorded for this date range ({startYmd} to {endYmd}).
                      </td>
                    </tr>
                  ) : (
                    rangeSummary.rows.map((r) => (
                      <tr key={r.date} className="hover:bg-zinc-900/50">
                        <td className="py-2.5 px-3 font-medium text-white">
                          {formatLoyaltyDate(r.date)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                          +{r.pointsEarned.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                          {formatCurrency(r.earnRupeeValue, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-amber-300">
                          {r.pointsUsed.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                          {formatCurrency(r.redeemRupeeValue, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-zinc-200">
                          {r.netPoints >= 0 ? "+" : ""}
                          {r.netPoints.toLocaleString("en-IN")} pts
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: CUSTOMER POINTS & EXPIRY REMINDERS
          ========================================================================= */}
      {subTab === "customers" && (
        <div className="space-y-4">
          {actionFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                actionFeedback.type === "success"
                  ? "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
                  : "bg-rose-950/60 border-rose-500/40 text-rose-200"
              }`}
            >
              <span>{actionFeedback.text}</span>
              <button
                type="button"
                onClick={() => setActionFeedback(null)}
                className="text-zinc-400 hover:text-white text-[11px] font-bold"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="p-4 rounded-2xl bg-zinc-900/70 border border-zinc-800 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* SEARCH BAR */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  placeholder="Search client by name or 10-digit mobile..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 text-xs bg-zinc-950 border border-zinc-800 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
                />
              </div>

              {/* EXPIRY FILTER PILLS */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "all", label: "All Customers" },
                  { id: "15d", label: "Expiring in 15 Days" },
                  { id: "7d", label: "Expiring in 7 Days" },
                  { id: "1d", label: "Expiring in 1 Day" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setExpiryFilter(f.id as ExpiryFilter)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      expiryFilter === f.id
                        ? "bg-amber-500 text-zinc-950"
                        : "bg-zinc-950 text-zinc-400 border border-zinc-800 hover:text-white"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleTriggerExpirySweep}
                  disabled={sweepBusy}
                  className="h-8 text-xs gap-1.5 border-purple-500/40 text-purple-300 hover:bg-purple-950/40 ml-1"
                >
                  {sweepBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Run 15d/7d/1d Sweep
                </Button>
              </div>
            </div>

            {expiryFilter !== "all" && (
              <div className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  Strictly filtered to customers with balance &ge;{" "}
                  <strong>{loyaltySettings.min_points_for_reminder} pts</strong> (editable in Loyalty Settings).
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 uppercase text-[10px]">
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Phone</th>
                    <th className="py-2.5 px-3 text-right">Points Balance</th>
                    <th className="py-2.5 px-3 text-right">Total Earned</th>
                    <th className="py-2.5 px-3 text-right">Total Used</th>
                    <th className="py-2.5 px-3">Last Visit</th>
                    <th className="py-2.5 px-3">Expiry Date</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">WhatsApp Reminder</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {customerRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-zinc-500">
                        No customers match this filter yet. Points appear automatically as invoices are settled.
                      </td>
                    </tr>
                  ) : (
                    customerRows.map((row) => {
                      const isSending = sendingCustomerId === row.customer_id;
                      const logStatus = row.matchingLog?.status;
                      return (
                        <tr key={row.customer_id} className="hover:bg-zinc-900/50">
                          <td className="py-2.5 px-3 font-semibold text-white">{row.name}</td>
                          <td className="py-2.5 px-3 font-mono text-zinc-300">{row.phone || "—"}</td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            <span className="font-bold text-amber-300">
                              {row.points_balance.toLocaleString("en-IN")} pts
                            </span>
                            <span className="block text-[10px] text-zinc-400">
                              {formatCurrency(row.rupeeValue, currency)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                            {row.total_points_earned.toLocaleString("en-IN")}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                            {row.total_points_used.toLocaleString("en-IN")}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-300">
                            {row.last_visit_date ? formatLoyaltyDate(row.last_visit_date) : "—"}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-300">
                            {row.expiry_date ? (
                              <div>
                                <span>{formatLoyaltyDate(row.expiry_date)}</span>
                                {row.status.daysUntilExpiry !== null && !row.status.isExpired && (
                                  <span className="block text-[10px] text-zinc-400">
                                    {row.status.daysUntilExpiry === 0
                                      ? "Expires today"
                                      : `${row.status.daysUntilExpiry}d left`}
                                  </span>
                                )}
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {row.status.isExpired ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-rose-950/60 text-rose-300 border-rose-500/40"
                              >
                                Expired
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-emerald-950/60 text-emerald-300 border-emerald-500/40"
                              >
                                Active
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {logStatus === "sent" ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-emerald-950/60 text-emerald-300 border-emerald-500/40"
                              >
                                Sent ({row.matchingLog?.reminder_type.replace("expiry_", "")})
                              </Badge>
                            ) : logStatus === "failed" ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-rose-950/60 text-rose-300 border-rose-500/40"
                              >
                                Failed
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-zinc-800/80 text-zinc-400 border-zinc-700"
                              >
                                Pending
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isSending || !row.phone || row.points_balance <= 0}
                              onClick={() => handleSendManualReminder(row)}
                              className="h-7 px-2.5 text-[11px] gap-1 border-emerald-500/30 text-emerald-300 hover:bg-emerald-950/40"
                            >
                              {isSending ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Send className="h-3 w-3" />
                              )}
                              Resend via WhatsApp API
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 3: LOYALTY SETTINGS (ADMIN EDITABLE)
          ========================================================================= */}
      {subTab === "settings" && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-3xl p-5 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-5"
        >
          <div className="flex items-start justify-between gap-4 pb-3 border-b border-zinc-800">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-purple-400" />
                <span>Program Rules &amp; WhatsApp Thresholds</span>
              </h3>
              <p className="text-xs text-zinc-400 mt-1">
                Changes only apply to <strong>future</strong> bills and future expiry resets. Historical
                invoices, ledger entries, and existing expiry dates remain untouched.
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-zinc-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={settingsForm.is_active}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, is_active: e.target.checked })
                }
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-purple-500"
              />
              <span>Program Active</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1">
                Point Value ({currency} per 1 point)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={settingsForm.point_value_inr}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    point_value_inr: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full h-9 px-3 text-sm bg-zinc-950 border border-zinc-800 rounded-xl text-white font-mono"
              />
              <span className="text-[11px] text-zinc-500 mt-1 block">
                Default: 0.05 (1,000 pts = {currency}50.00)
              </span>
            </div>

            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1">
                Points Per Rupee Spent (Earn Rate)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={settingsForm.points_per_rupee}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    points_per_rupee: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full h-9 px-3 text-sm bg-zinc-950 border border-zinc-800 rounded-xl text-white font-mono"
              />
              <span className="text-[11px] text-zinc-500 mt-1 block">
                Default: 1 ({currency}1 paid on services = 1 point)
              </span>
            </div>

            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1">
                Rolling Expiry Validity (Days)
              </label>
              <input
                type="number"
                min="1"
                value={settingsForm.expiry_days}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    expiry_days: Math.max(1, Math.round(Number(e.target.value) || 60)),
                  })
                }
                className="w-full h-9 px-3 text-sm bg-zinc-950 border border-zinc-800 rounded-xl text-white font-mono"
              />
              <span className="text-[11px] text-zinc-500 mt-1 block">
                Default: 60 days from last completed visit
              </span>
            </div>

            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1">
                Max Redemption Cap (% of Eligible Services)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={settingsForm.max_redeem_percent}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    max_redeem_percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                  })
                }
                className="w-full h-9 px-3 text-sm bg-zinc-950 border border-zinc-800 rounded-xl text-white font-mono"
              />
              <span className="text-[11px] text-zinc-500 mt-1 block">
                Default: 50% of eligible service amount per bill
              </span>
            </div>

            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-1">
                Minimum Points for Expiry Reminders
              </label>
              <input
                type="number"
                min="0"
                value={settingsForm.min_points_for_reminder}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    min_points_for_reminder: Math.max(0, Math.round(Number(e.target.value) || 0)),
                  })
                }
                className="w-full h-9 px-3 text-sm bg-zinc-950 border border-zinc-800 rounded-xl text-white font-mono"
              />
              <span className="text-[11px] text-zinc-500 mt-1 block">
                Default: 100 pts (15-day / 7-day / 1-day automated WhatsApp filter)
              </span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-950 border border-zinc-800">
              <div>
                <div className="text-xs font-semibold text-zinc-200">
                  Exclude Membership Fees &amp; Retail Products
                </div>
                <div className="text-[11px] text-zinc-500">
                  Strictly calculate earn &amp; redeem on service items only
                </div>
              </div>
              <input
                type="checkbox"
                checked={settingsForm.exclude_memberships_and_products}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    exclude_memberships_and_products: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-purple-500"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-500/25 text-xs text-amber-200/90 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>Note:</strong> Updating rules never alters historical{" "}
              <code className="font-mono">invoices</code> snapshots or existing customer{" "}
              <code className="font-mono">expiry_date</code> values.
            </span>
          </div>

          <div className="flex items-center justify-between pt-2">
            {settingsSavedBanner ? (
              <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Loyalty settings saved successfully!
              </span>
            ) : (
              <span />
            )}

            <Button
              type="submit"
              variant="glow"
              disabled={savingSettings}
              className="text-xs font-bold px-5"
            >
              {savingSettings ? "Saving Settings..." : "Save Loyalty Settings"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
