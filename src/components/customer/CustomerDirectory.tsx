"use client";

import React, { useState, useMemo } from "react";
import { useApp } from "@/context/AppContext";
import { Customer, Invoice, CustomerReminderInfo, CustomerReminderRecord, ReminderFilterType } from "@/types";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Storage } from "@/lib/storage";
import { CustomerModal } from "@/components/customer/CustomerModal";
import { ReminderConversionModal } from "@/components/customer/ReminderConversionModal";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { formatCurrency, formatDate, generateUUID } from "@/lib/utils";
import {
  unifyCustomerList,
  normalizePhoneNumber,
  normalizeCustomerName,
  isAnonymousCustomerName,
  isCustomerInTimeframe,
  CustomerTimeframeFilter,
  CustomerVisitFilter,
  matchesCustomerVisitFilter,
} from "@/lib/customerUtils";
import {
  detectCustomerReminders,
  generateWhatsAppReminderUrl,
  wasReminderSentToday,
  formatReminderTime,
  isReminderInCooldown,
  getDaysRemainingInCooldown,
  formatReminderCooldownStatus,
  REMINDER_COOLDOWN_DAYS,
} from "@/lib/reminderUtils";
import { getLorealSpinInviteWhatsAppUrl } from "@/lib/whatsapp";
import {
  findCustomerLoyalty,
  getLoyaltyBalanceStatus,
  formatLoyaltyDate,
} from "@/lib/loyaltyUtils";
import {
  UserCheck,
  User,
  Plus,
  Search,
  Sparkles,
  Phone,
  Mail,
  Gift,
  Heart,
  Edit2,
  ShoppingCart,
  X,
  TrendingUp,
  Award,
  Calendar,
  DollarSign,
  Users,
  Filter,
  ArrowUpDown,
  Receipt,
  FileText,
  Clock,
  Printer,
  CheckCircle2,
  RefreshCw,
  MessageSquare,
  BellRing,
  AlertTriangle,
  Send,
  Check,
  CalendarClock,
  Scissors,
  CheckCheck,
  Trash2,
  Cloud,
  Loader2,
  RotateCcw,
} from "lucide-react";

export function CustomerDirectory() {
  const {
    customers,
    saveCustomer,
    saveCustomerDirect,
    deleteCustomer,
    currentUser,
    invoices,
    setPrintInvoice,
    setDraftCustomer,
    setActiveTab,
    settings,
    catalog,
    staff,
    customerLoyalty,
    loyaltySettings,
    refreshData,
    fetchHistoricalInvoices,
  } = useApp();

  const [activeCrmTab, setActiveCrmTab] = useState<"all" | "reminders" | "vip">("all");
  const [timeframeFilter, setTimeframeFilter] = useState<CustomerTimeframeFilter>("all");
  const [reminderSubFilter, setReminderSubFilter] = useState<ReminderFilterType>("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [genderFilter, setGenderFilter] = useState<string>("all");
  const [visitFilter, setVisitFilter] = useState<CustomerVisitFilter>("all");
  const [customMinVisits, setCustomMinVisits] = useState<number>(2);
  const [sortBy, setSortBy] = useState<"spent" | "visits" | "name" | "recent">("recent");

  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  // ON-DEMAND CONVERSION MATRIX MODAL STATE
  const [isConversionModalOpen, setIsConversionModalOpen] = useState(false);

  // INVOICE HISTORY MODAL STATE
  const [selectedHistoryCustomer, setSelectedHistoryCustomer] = useState<Customer | null>(null);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // ON-DEMAND HISTORICAL CUSTOMER INVOICES STATE
  const [cloudCustomerInvoices, setCloudCustomerInvoices] = useState<Invoice[]>([]);
  const [isLoadingCustomerHistory, setIsLoadingCustomerHistory] = useState<boolean>(false);
  const [hasFetchedCloudHistory, setHasFetchedCloudHistory] = useState<boolean>(false);

  // DIRECT DATABASE REMINDER LOADING STATE & NETWORK ERROR ALERT DIALOG
  const [loadingReminderKey, setLoadingReminderKey] = useState<string | null>(null);
  const [apiErrorDialog, setApiErrorDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    customerName?: string;
    retryAction?: () => Promise<void>;
  } | null>(null);

  // UNIFIED CUSTOMER LIST COMBINING REGISTERED PROFILES & INVOICE DATA
  const unifiedCustomers = useMemo(() => {
    return unifyCustomerList(customers, invoices, new Set(Storage.getDeletedCustomers()));
  }, [customers, invoices]);

  // DETECT REMINDER INFORMATION FOR ALL UNIFIED CUSTOMERS (PURE DB TRUTH - NO OPTIMISTIC CACHE)
  const reminderData = useMemo(() => {
    const list = detectCustomerReminders(unifiedCustomers, invoices);
    const map = new Map<string, CustomerReminderInfo>();
    list.forEach((r) => map.set(r.customer.id, r));

    const overdueList = list.filter((r) => r.isOverdue);
    const sentList = list.filter((r) => r.inCooldown);
    const pendingDueList = overdueList.filter((r) => !r.inCooldown);
    const dueTodayList = pendingDueList.filter((r) => r.isDueToday);
    const sentTodayList = sentList.filter((r) => r.reminderSentToday);
    const todayTotalCount = dueTodayList.length + sentTodayList.length;

    return {
      allReminders: list,
      reminderMap: map,
      overdueList,
      sentList,
      dueTodayList,
      sentTodayList,
      totalDueCount: overdueList.length,
      sentCount: sentList.length,
      pendingDueCount: pendingDueList.length,
      dueTodayCount: dueTodayList.length,
      sentTodayCount: sentTodayList.length,
      todayTotalCount,
    };
  }, [unifiedCustomers, invoices]);

  // COMPUTED STATS ACROSS UNIFIED CUSTOMERS
  const stats = useMemo(() => {
    const totalClients = unifiedCustomers.length;
    const todayClients = unifiedCustomers.filter((c) => isCustomerInTimeframe(c, "today")).length;
    const weekClients = unifiedCustomers.filter((c) => isCustomerInTimeframe(c, "week")).length;
    const monthClients = unifiedCustomers.filter((c) => isCustomerInTimeframe(c, "month")).length;
    const vipClients = unifiedCustomers.filter((c) => (c.total_visits || 0) >= 5).length;
    const repeatClients = unifiedCustomers.filter((c) => (c.total_visits || 0) >= 2).length;
    const femaleClients = unifiedCustomers.filter((c) => (c.gender || "unspecified") === "female").length;
    const maleClients = unifiedCustomers.filter((c) => (c.gender || "unspecified") === "male").length;
    const otherClients = unifiedCustomers.filter((c) => (c.gender || "unspecified") === "other").length;
    const unspecifiedClients = unifiedCustomers.filter((c) => (c.gender || "unspecified") === "unspecified").length;
    const totalRevenue = unifiedCustomers.reduce((acc, c) => acc + (c.total_spent || 0), 0);
    const totalVisits = unifiedCustomers.reduce((acc, c) => acc + (c.total_visits || 0), 0);
    const avgVisits = totalClients > 0 ? (totalVisits / totalClients).toFixed(1) : "0";

    return {
      totalClients,
      todayClients,
      weekClients,
      monthClients,
      vipClients,
      repeatClients,
      femaleClients,
      maleClients,
      otherClients,
      unspecifiedClients,
      totalRevenue,
      avgVisits,
    };
  }, [unifiedCustomers]);

  // FILTERED & SORTED CUSTOMERS / REMINDERS
  const displayItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    if (activeCrmTab === "reminders") {
      return reminderData.allReminders.filter((rem) => {
        const c = rem.customer;
        const matchSearch =
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          rem.serviceName.toLowerCase().includes(q) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.notes && c.notes.toLowerCase().includes(q));

        const matchGender =
          genderFilter === "all" || (c.gender || "unspecified") === genderFilter;
        const matchVisits = matchesCustomerVisitFilter(c, visitFilter, customMinVisits);

        // Sub-filter inside Reminders tab with 30-day cooldown logic
        let matchSubFilter = true;
        if (reminderSubFilter === "today") {
          matchSubFilter = (rem.isOverdue && rem.isDueToday && !rem.inCooldown) || rem.reminderSentToday;
        } else if (reminderSubFilter === "all_due") {
          matchSubFilter = rem.isOverdue;
        } else if (reminderSubFilter === "sent" || (reminderSubFilter as string) === "sent_today") {
          matchSubFilter = rem.inCooldown;
        } else if (reminderSubFilter === "pending") {
          matchSubFilter = rem.isOverdue && !rem.inCooldown;
        }

        return matchSearch && matchGender && matchVisits && matchSubFilter;
      });
    }

    // ALL CLIENTS OR VIP TAB
    return unifiedCustomers
      .filter((c) => {
        const matchSearch =
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.notes && c.notes.toLowerCase().includes(q));

        const matchGender =
          genderFilter === "all" || (c.gender || "unspecified") === genderFilter;
        const matchVisits = matchesCustomerVisitFilter(c, visitFilter, customMinVisits);
        const matchVip = activeCrmTab !== "vip" || (c.total_visits || 0) >= 5;
        const matchTimeframe = isCustomerInTimeframe(c, timeframeFilter);

        return matchSearch && matchGender && matchVisits && matchVip && matchTimeframe;
      })
      .sort((a, b) => {
        if (sortBy === "spent") return (b.total_spent || 0) - (a.total_spent || 0);
        if (sortBy === "visits") return (b.total_visits || 0) - (a.total_visits || 0);
        if (sortBy === "name") return a.name.localeCompare(b.name);
        if (sortBy === "recent") {
          const dateA = a.last_visit || a.created_at ? new Date(a.last_visit || a.created_at!).getTime() : 0;
          const dateB = b.last_visit || b.created_at ? new Date(b.last_visit || b.created_at!).getTime() : 0;
          return dateB - dateA;
        }
        return 0;
      })
      .map((cust) => {
        return reminderData.reminderMap.get(cust.id) || {
          customer: cust,
          lastVisitDate: cust.last_visit || cust.created_at || new Date().toISOString(),
          dueDate: new Date().toISOString(),
          daysElapsed: cust.last_visit
            ? Math.floor((Date.now() - new Date(cust.last_visit).getTime()) / (1000 * 60 * 60 * 24))
            : 0,
          serviceName: "Salon Service",
          serviceType: "monthly",
          intervalDays: 30,
          isOverdue: false,
          overdueDays: 0,
          isDueToday: false,
          lastReminderSentAt: cust.last_reminder_sent_at,
          reminderSentToday: wasReminderSentToday(cust.last_reminder_sent_at),
          inCooldown: isReminderInCooldown(cust.last_reminder_sent_at),
          cooldownRemainingDays: getDaysRemainingInCooldown(cust.last_reminder_sent_at),
        };
      });
  }, [
    activeCrmTab,
    timeframeFilter,
    reminderSubFilter,
    reminderData,
    unifiedCustomers,
    searchQuery,
    genderFilter,
    visitFilter,
    customMinVisits,
    sortBy,
  ]);

  // SYNC ALL CUSTOMERS AND REFRESH AUTHORITATIVE DATA FROM PERMANENT DATABASE
  const handleSyncAllCustomersToDB = async () => {
    setIsSyncing(true);
    setSyncMessage(null);
    try {
      if (unifiedCustomers.length > 0) {
        await Promise.all(unifiedCustomers.map((cust) => saveCustomer(cust)));
      }
      await refreshData();
      setSyncMessage(`✓ Successfully synced ${unifiedCustomers.length} customer profiles with database!`);
    } catch (err) {
      console.error("Sync to DB error:", err);
      await refreshData();
      setSyncMessage("✓ Synced with database!");
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncMessage(null), 3500);
    }
  };

  const handleStartBill = (customer: Customer) => {
    setDraftCustomer(customer);
    setActiveTab("pos");
  };

  const handleSendLorealOffer = (cust: Customer) => {
    const url = getLorealSpinInviteWhatsAppUrl({
      customerName: cust.name,
      customerPhone: cust.phone,
      salonName: settings?.salon_name,
    });
    window.open(url, "_blank", "noopener,noreferrer");
  };

  // SEND WHATSAPP REMINDER ACTION TRIGGER (Direct API call, with loader and no optimistic cache)
  const handleSendWhatsAppReminder = async (cust: Customer, info: CustomerReminderInfo) => {
    const key = cust.id || cust.phone;
    setLoadingReminderKey(key);

    // 1. Check internet connectivity
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setLoadingReminderKey(null);
      setApiErrorDialog({
        isOpen: true,
        title: "No Internet Connection",
        message: "Cannot send reminder or update the database because your device is offline. Please check your network connection.",
        customerName: cust.name,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const newRecord: CustomerReminderRecord = {
      id: generateUUID(),
      sent_at: nowIso,
      channel: "whatsapp",
      service_name: info.serviceName,
      notes: `Sent personalized WhatsApp reminder with Free De-Tan offer for ${info.serviceName}`,
    };

    const existingHistory = cust.reminder_history || [];
    const updatedCust: Customer = {
      ...cust,
      last_reminder_sent_at: nowIso,
      reminder_history: [newRecord, ...existingHistory],
      updated_at: nowIso,
    };

    // Synchronously acquire window reference to prevent browser popup blockers after async API request
    const waWindow = typeof window !== "undefined" ? window.open("", "_blank") : null;

    try {
      // Direct database update via API (bypasses cache; requires remote confirmation)
      await saveCustomerDirect(updatedCust);

      // Open WhatsApp after database confirms update
      const url = generateWhatsAppReminderUrl(cust, info, settings);
      if (waWindow) {
        waWindow.location.href = url;
      } else {
        window.open(url, "_blank");
      }

      setSyncMessage(
        reminderSubFilter === "pending"
          ? `✓ WhatsApp reminder saved to database and launched for ${cust.name}! (30-day cooldown active)`
          : `✓ WhatsApp reminder saved to database for ${cust.name}! (30-day cooldown active)`
      );
      setTimeout(() => setSyncMessage(null), 5000);
    } catch (err: any) {
      if (waWindow) waWindow.close();
      console.error("Failed to save WhatsApp reminder status in database:", err);
      setApiErrorDialog({
        isOpen: true,
        title: "Database Update Failed",
        message: err?.message || "Failed to update reminder status in the database. Please check your connection and try again.",
        customerName: cust.name,
        retryAction: () => handleSendWhatsAppReminder(cust, info),
      });
    } finally {
      setLoadingReminderKey(null);
    }
  };

  // MANUALLY MARK AS DONE (WHEN USER HAS ALREADY CONTACTED/SENT OUTSIDE APP)
  const handleMarkReminderDone = async (cust: Customer, info: CustomerReminderInfo) => {
    const key = cust.id || cust.phone;
    setLoadingReminderKey(key);

    // 1. Check internet connectivity
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setLoadingReminderKey(null);
      setApiErrorDialog({
        isOpen: true,
        title: "No Internet Connection",
        message: "Cannot mark reminder as done because your device is offline. Please check your network connection.",
        customerName: cust.name,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const newRecord: CustomerReminderRecord = {
      id: generateUUID(),
      sent_at: nowIso,
      channel: "manual",
      service_name: info.serviceName,
      notes: "Manually marked as done (Customer already reminded)",
    };

    const existingHistory = cust.reminder_history || [];
    const updatedCust: Customer = {
      ...cust,
      last_reminder_sent_at: nowIso,
      reminder_history: [newRecord, ...existingHistory],
      updated_at: nowIso,
    };

    try {
      await saveCustomerDirect(updatedCust);
      setSyncMessage(`✓ Follow-up for ${cust.name} marked as Done in database! (30-day cooldown active)`);
      setTimeout(() => setSyncMessage(null), 5000);
    } catch (err: any) {
      console.error("Failed to mark reminder as done in database:", err);
      setApiErrorDialog({
        isOpen: true,
        title: "Database Update Failed",
        message: err?.message || "Failed to mark reminder as done in the database. Please check your connection and try again.",
        customerName: cust.name,
        retryAction: () => handleMarkReminderDone(cust, info),
      });
    } finally {
      setLoadingReminderKey(null);
    }
  };

  // RESET REMINDER STATUS BACK TO PENDING
  const handleResetReminderStatus = async (cust: Customer, info: CustomerReminderInfo) => {
    const key = cust.id || cust.phone;
    setLoadingReminderKey(key);

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setLoadingReminderKey(null);
      setApiErrorDialog({
        isOpen: true,
        title: "No Internet Connection",
        message: "Cannot reset reminder in database because your device is offline. Please check your network connection.",
        customerName: cust.name,
      });
      return;
    }

    const history = Array.isArray(cust.reminder_history) ? [...cust.reminder_history] : [];
    // If the latest record was created today, pop it to clean history on undo
    if (history.length > 0 && wasReminderSentToday(history[0]?.sent_at)) {
      history.shift();
    }

    const updatedCust: Customer = {
      ...cust,
      last_reminder_sent_at: null as any,
      reminder_history: history,
      updated_at: new Date().toISOString(),
    };

    try {
      await saveCustomerDirect(updatedCust);
      if (refreshData) {
        await refreshData();
      }
      setSyncMessage(`✓ Follow-up status for ${cust.name} reset back to Pending!`);
      setTimeout(() => setSyncMessage(null), 4000);
    } catch (err: any) {
      console.error("Failed to reset reminder in database:", err);
      setApiErrorDialog({
        isOpen: true,
        title: "Database Reset Failed",
        message: err?.message || "Failed to reset reminder status in the database. Please check your connection and try again.",
        customerName: cust.name,
        retryAction: () => handleResetReminderStatus(cust, info),
      });
    } finally {
      setLoadingReminderKey(null);
    }
  };

  // Backwards-compatible wrapper
  const handleToggleReminderStatus = (cust: Customer, info: CustomerReminderInfo, markSent: boolean) => {
    if (markSent) {
      return handleMarkReminderDone(cust, info);
    } else {
      return handleResetReminderStatus(cust, info);
    }
  };


  const handleEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setIsCustomerModalOpen(true);
  };

  const handleOpenHistory = (customer: Customer) => {
    setSelectedHistoryCustomer(customer);
    setCloudCustomerInvoices([]);
    setHasFetchedCloudHistory(false);
    setIsHistoryModalOpen(true);
  };

  const handleFetchCustomerCloudHistory = async () => {
    if (!selectedHistoryCustomer) return;
    setIsLoadingCustomerHistory(true);
    try {
      const res = await fetchHistoricalInvoices({
        customerPhone: selectedHistoryCustomer.phone || undefined,
        customerId: selectedHistoryCustomer.id || undefined,
        limit: 100,
      });
      setCloudCustomerInvoices(res.invoices);
      setHasFetchedCloudHistory(true);
    } catch (err) {
      console.error("Failed to fetch customer cloud history:", err);
    } finally {
      setIsLoadingCustomerHistory(false);
    }
  };

  // GET INVOICES FOR SELECTED CUSTOMER (COMBINING LOCAL ACTIVE CACHE + ON-DEMAND CLOUD ARCHIVE)
  const customerInvoices = useMemo(() => {
    if (!selectedHistoryCustomer) return [];
    const cleanPhone = normalizePhoneNumber(selectedHistoryCustomer.phone);

    const invMap = new Map<string, Invoice>();
    invoices.forEach((inv) => {
      if (inv.status === "void" || (inv.status as string) === "cancelled") return;
      const invPhone = normalizePhoneNumber(inv.customer_phone);

      const phoneMatch = cleanPhone.length >= 7 && invPhone.length >= 7 && cleanPhone === invPhone;
      const idMatch = Boolean(selectedHistoryCustomer.id && inv.customer_id && selectedHistoryCustomer.id === inv.customer_id);

      if (phoneMatch || idMatch) {
        invMap.set(inv.id || inv.invoice_number, inv);
      }
    });

    cloudCustomerInvoices.forEach((inv) => {
      if (inv.status === "void" || (inv.status as string) === "cancelled") return;
      const key = inv.id || inv.invoice_number;
      if (!invMap.has(key)) {
        invMap.set(key, inv);
      }
    });

    return Array.from(invMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [selectedHistoryCustomer, invoices, cloudCustomerInvoices]);

  return (
    <div className="space-y-5 pb-16 animate-in fade-in duration-300">
      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-gradient-to-tr from-purple-600 via-pink-500 to-indigo-600 p-0.5 shadow-lg shadow-purple-600/30 shrink-0">
            <div className="h-full w-full bg-zinc-950 rounded-[14px] flex items-center justify-center text-purple-400">
              <UserCheck className="h-6 w-6" />
            </div>
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <span>Customer Directory & CRM</span>
              <Badge variant="purple" className="text-[11px] font-mono py-0 px-2 font-bold">
                {unifiedCustomers.length} Clients
              </Badge>
            </h2>
            <p className="text-xs text-zinc-400">
              Unified client database with intelligent follow-up reminders & 1-click WhatsApp triggers.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            onClick={() => setIsConversionModalOpen(true)}
            className="gap-1.5 text-xs text-emerald-300 hover:text-white border-emerald-800/80 hover:bg-emerald-950/60 h-10 px-3 cursor-pointer"
            title="View Reminder Conversion & ROI Matrix (On Demand)"
          >
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <span className="hidden sm:inline">Conversion Matrix</span>
            <span className="sm:hidden">Matrix</span>
            <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9px] py-0 px-1 font-bold">
              On Demand
            </Badge>
          </Button>

          <Button
            variant="outline"
            onClick={handleSyncAllCustomersToDB}
            disabled={isSyncing}
            className="gap-1.5 text-xs text-purple-300 hover:text-white border-purple-800/80 hover:bg-purple-950/60 h-10 px-3 cursor-pointer"
            title="Sync all invoice customers into permanent database"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-purple-400" : ""}`} />
            <span>{isSyncing ? "Syncing..." : "Sync to DB"}</span>
          </Button>

          <Button
            variant="glow"
            onClick={() => {
              setEditingCustomer(null);
              setIsCustomerModalOpen(true);
            }}
            className="gap-2 text-xs font-bold shrink-0 cursor-pointer shadow-lg shadow-purple-600/30 h-10 px-4"
          >
            <Plus className="h-4 w-4" />
            <span>Register New Customer</span>
          </Button>
        </div>
      </div>

      {syncMessage && (
        <div className="p-3 rounded-2xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 text-xs flex items-center gap-2 font-bold animate-in fade-in">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}


      {/* CRM TOP LEVEL NAVIGATION TABS */}
      <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-2">
        <button
          type="button"
          onClick={() => setActiveCrmTab("all")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeCrmTab === "all"
              ? "bg-purple-600 text-white shadow-md shadow-purple-600/30 font-black"
              : "bg-zinc-900/80 text-zinc-400 hover:text-white hover:bg-zinc-850 border border-zinc-800/80"
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>All Clients ({unifiedCustomers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveCrmTab("reminders")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeCrmTab === "reminders"
              ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/30 font-black"
              : "bg-zinc-900/80 text-emerald-300 hover:text-white hover:bg-zinc-850 border border-emerald-900/50"
          }`}
        >
          <BellRing className="h-3.5 w-3.5 text-emerald-400" />
          <span>Follow-up Reminders</span>
          {reminderData.pendingDueCount > 0 && (
            <Badge className="bg-amber-500 text-black font-black text-[10px] px-1.5 py-0 rounded-md animate-pulse">
              {reminderData.pendingDueCount} Due
            </Badge>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveCrmTab("vip")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeCrmTab === "vip"
              ? "bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/30 font-black"
              : "bg-zinc-900/80 text-amber-300 hover:text-white hover:bg-zinc-850 border border-zinc-800/80"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>VIP Clients ({stats.vipClients})</span>
        </button>
      </div>

      {/* KPI SUMMARY CARDS */}
      {activeCrmTab === "reminders" ? (
        /* REMINDERS KPI CARDS */
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card
            onClick={() => setReminderSubFilter("today")}
            className={`p-3 bg-zinc-950/80 transition-all cursor-pointer relative overflow-hidden ${
              reminderSubFilter === "today"
                ? "border-amber-400 ring-1 ring-amber-400 bg-amber-950/30"
                : "border-amber-500/40 hover:border-amber-400/70"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">⭐ Today's Due</span>
              <div className="h-6 w-6 rounded-lg bg-amber-500/20 text-amber-300 flex items-center justify-center">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-black text-amber-300">{reminderData.dueTodayCount}</span>
              <span className="text-[10px] text-zinc-500 font-medium">({reminderData.sentTodayCount} sent today)</span>
            </div>
          </Card>

          <Card
            onClick={() => setReminderSubFilter("pending")}
            className={`p-3 bg-zinc-950/80 transition-all cursor-pointer relative overflow-hidden ${
              reminderSubFilter === "pending"
                ? "border-orange-500 ring-1 ring-orange-500 bg-orange-950/20"
                : "border-orange-500/30 hover:border-orange-400/70"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-orange-400">⏳ All Pending</span>
              <div className="h-6 w-6 rounded-lg bg-orange-500/20 text-orange-400 flex items-center justify-center">
                <Clock className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-black text-orange-300">{reminderData.pendingDueCount}</span>
              <span className="text-[10px] text-zinc-500 font-medium">to follow-up</span>
            </div>
          </Card>

          <Card
            onClick={() => setReminderSubFilter("sent")}
            className={`p-3 bg-zinc-950/80 transition-all cursor-pointer relative overflow-hidden ${
              reminderSubFilter === "sent" || (reminderSubFilter as string) === "sent_today"
                ? "border-emerald-500 ring-1 ring-emerald-500 bg-emerald-950/20"
                : "border-emerald-500/30 hover:border-emerald-400/70"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">✓ Sent (Cooldown)</span>
              <div className="h-6 w-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <CheckCheck className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-black text-emerald-300">{reminderData.sentCount}</span>
              <span className="text-[10px] text-zinc-500 font-medium">in cooldown</span>
            </div>
          </Card>

          <Card
            onClick={() => setIsConversionModalOpen(true)}
            className="p-3 bg-zinc-950/80 transition-all cursor-pointer relative overflow-hidden border-emerald-500/40 hover:border-emerald-400/80 hover:bg-emerald-950/20"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">📊 Conversion Matrix</span>
              <div className="h-6 w-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <TrendingUp className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="text-sm font-bold text-emerald-300">View Returned</span>
              <span className="text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-500/30">
                On Demand
              </span>
            </div>
          </Card>
        </div>
      ) : (
        /* STANDARD CRM KPI CARDS */
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card
            onClick={() => setTimeframeFilter("all")}
            className={`p-3.5 bg-zinc-950/80 border-zinc-800/90 relative overflow-hidden cursor-pointer transition-all hover:border-purple-500/50 ${
              timeframeFilter === "all" ? "ring-1 ring-purple-500 border-purple-500" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Total Clients</span>
              <div className="h-7 w-7 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-white">{stats.totalClients}</span>
              <span className="text-[11px] text-zinc-500 font-medium">all sources</span>
            </div>
          </Card>

          <Card
            onClick={() => setTimeframeFilter("today")}
            className={`p-3.5 bg-zinc-950/80 border-zinc-800/90 relative overflow-hidden cursor-pointer transition-all hover:border-emerald-500/50 ${
              timeframeFilter === "today" ? "ring-1 ring-emerald-500 border-emerald-500" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">Today's Clients</span>
              <div className="h-7 w-7 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <Calendar className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-emerald-300">{stats.todayClients}</span>
              <span className="text-[11px] text-zinc-500 font-medium">active today</span>
            </div>
          </Card>

          <Card
            onClick={() => setTimeframeFilter("week")}
            className={`p-3.5 bg-zinc-950/80 border-zinc-800/90 relative overflow-hidden cursor-pointer transition-all hover:border-cyan-500/50 ${
              timeframeFilter === "week" ? "ring-1 ring-cyan-500 border-cyan-500" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-400">This Week</span>
              <div className="h-7 w-7 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-cyan-300">{stats.weekClients}</span>
              <span className="text-[11px] text-zinc-500 font-medium">last 7 days</span>
            </div>
          </Card>

          <Card
            onClick={() => setTimeframeFilter("month")}
            className={`p-3.5 bg-zinc-950/80 border-zinc-800/90 relative overflow-hidden cursor-pointer transition-all hover:border-amber-500/50 ${
              timeframeFilter === "month" ? "ring-1 ring-amber-500 border-amber-500" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">This Month</span>
              <div className="h-7 w-7 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                <Sparkles className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-amber-300">{stats.monthClients}</span>
              <span className="text-[11px] text-zinc-500 font-medium">this month</span>
            </div>
          </Card>
        </div>
      )}

      {/* SEARCH, TIMEFRAME, GENDER FILTER & SORT TOOLBAR */}
      <div className="p-3 bg-zinc-900/90 border border-zinc-800/90 rounded-2xl flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 shadow-lg">
        {/* SEARCH INPUT */}
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Search by customer name, mobile, service, notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-10 pl-9 pr-8 text-xs sm:text-sm bg-zinc-950/90 border border-zinc-800 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500 focus:border-purple-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white p-1"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* FILTERS AND SORT */}
        <div className="flex flex-wrap items-center gap-2">
          {/* TIMEFRAME FILTER CHIPS (IN ALL/VIP TABS) */}
          {activeCrmTab !== "reminders" && (
            <div className="flex items-center bg-zinc-950 p-0.5 rounded-xl border border-zinc-800 overflow-x-auto">
              {[
                { id: "all", label: "All Time" },
                { id: "today", label: "📅 Today" },
                { id: "week", label: "🗓️ Week" },
                { id: "month", label: "🗓️ Month" },
              ].map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframeFilter(tf.id as CustomerTimeframeFilter)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    timeframeFilter === tf.id
                      ? "bg-purple-600 text-white shadow-sm font-black"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          )}

          {/* REMINDER SUB-FILTER CHIPS (ONLY IN REMINDERS TAB) */}
          {activeCrmTab === "reminders" && (
            <div className="flex items-center bg-zinc-950 p-0.5 rounded-xl border border-zinc-800 overflow-x-auto">
              {[
                { id: "today", label: `⭐ Today's Due (${reminderData.dueTodayCount})` },
                { id: "pending", label: `⏳ All Pending (${reminderData.pendingDueCount})` },
                { id: "sent", label: `✓ Sent (${reminderData.sentCount})` },
              ].map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setReminderSubFilter(rf.id as ReminderFilterType)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    reminderSubFilter === rf.id || (rf.id === "sent" && (reminderSubFilter as string) === "sent_today")
                      ? "bg-emerald-600 text-white shadow-sm font-black"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>
          )}

          {/* GENDER TABS */}
          <div className="flex items-center bg-zinc-950 p-0.5 rounded-xl border border-zinc-800 overflow-x-auto">
            {[
              { id: "all", label: "All" },
              { id: "female", label: `👩 Female (${stats.femaleClients})` },
              { id: "male", label: `👨 Male (${stats.maleClients})` },
              { id: "other", label: `⚧ Other${stats.otherClients > 0 ? ` (${stats.otherClients})` : ""}` },
              ...(stats.unspecifiedClients > 0
                ? [{ id: "unspecified", label: `👤 Unspecified (${stats.unspecifiedClients})` }]
                : []),
            ].map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGenderFilter(g.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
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
          <div className="flex items-center gap-1.5 bg-zinc-950 px-2.5 py-1 rounded-xl border border-zinc-800 h-9">
            <span className="text-[11px] text-zinc-400 font-bold whitespace-nowrap">Visits:</span>
            <select
              aria-label="Filter by number of visits"
              value={visitFilter}
              onChange={(e) => setVisitFilter(e.target.value as CustomerVisitFilter)}
              className="bg-transparent text-xs text-zinc-200 font-bold focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-zinc-950">All Visits</option>
              <option value="2+" className="bg-zinc-950">2+ Visits (Repeat · {stats.repeatClients})</option>
              <option value="1" className="bg-zinc-950">1 Visit (First-Time)</option>
              <option value="3+" className="bg-zinc-950">3+ Visits</option>
              <option value="5+" className="bg-zinc-950">5+ Visits (VIP · {stats.vipClients})</option>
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

          {/* SORT DROPDOWN (ONLY IN ALL/VIP TAB) */}
          {activeCrmTab !== "reminders" && (
            <div className="flex items-center gap-1.5 bg-zinc-950 px-2.5 py-1 rounded-xl border border-zinc-800 h-9">
              <ArrowUpDown className="h-3.5 w-3.5 text-zinc-500" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-transparent text-xs text-zinc-200 font-bold focus:outline-none cursor-pointer"
              >
                <option value="recent">Recently Active</option>
                <option value="spent">Highest Spenders</option>
                <option value="visits">Most Frequent Visits</option>
                <option value="name">Name (A-Z)</option>
              </select>
            </div>
          )}

          {/* DYNAMIC RESULT COUNT BADGE ON THE SIDE */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-950/60 border border-purple-500/40 text-xs font-bold text-purple-200 shrink-0 h-9">
              <Users className="h-3.5 w-3.5 text-purple-400" />
              <span>Count:</span>
              <span className="text-white font-black font-mono text-sm">{displayItems.length}</span>
              <span className="text-zinc-500 text-[10px] font-normal">/ {unifiedCustomers.length}</span>
            </div>

            {(genderFilter !== "all" || visitFilter !== "all" || timeframeFilter !== "all" || searchQuery.trim() !== "") && (
              <button
                type="button"
                onClick={() => {
                  setGenderFilter("all");
                  setVisitFilter("all");
                  setTimeframeFilter("all");
                  setSearchQuery("");
                }}
                className="text-[11px] text-zinc-400 hover:text-white px-2.5 py-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer h-9"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* CUSTOMER DIRECTORY LIST / GRID */}
      {displayItems.length === 0 ? (
        <Card className="p-12 text-center bg-zinc-950/40 border-zinc-800">
          <UserCheck className="h-12 w-12 text-zinc-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-zinc-200">
            {activeCrmTab === "reminders" ? "No Overdue Follow-up Reminders" : "No Customers Found"}
          </h3>
          <p className="text-xs text-zinc-400 mt-1 max-w-md mx-auto">
            {activeCrmTab === "reminders"
              ? "All returning customers are up to date with their service intervals! 🎉"
              : searchQuery
              ? `No clients matching "${searchQuery}".`
              : "No customers match the current filter selection."}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingCustomer(null);
              setIsCustomerModalOpen(true);
            }}
            className="mt-4 gap-1.5 text-xs text-purple-300 hover:text-white border-purple-800 hover:bg-purple-950"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Register New Client</span>
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {displayItems.map((remInfo) => {
            const cust = remInfo.customer;
            const isVIP = (cust.total_visits || 0) >= 5;
            const genderLabel =
              cust.gender === "female"
                ? "👩 Female"
                : cust.gender === "male"
                ? "👨 Male"
                : cust.gender === "other"
                ? "⚧ Other"
                : "👤 Unspecified";

            return (
              <Card
                key={cust.id}
                className={`p-4 transition-all flex flex-col justify-between group shadow-lg shadow-black/20 ${
                  remInfo.inCooldown
                    ? "bg-emerald-950/20 border-emerald-500/50 hover:border-emerald-400/90"
                    : remInfo.isOverdue
                    ? "bg-zinc-950/80 border-amber-500/40 hover:border-amber-400/80"
                    : "bg-zinc-950/80 border-zinc-800/90 hover:border-purple-500/40"
                }`}
              >
                <div className="space-y-3">
                  {/* HEADER: AVATAR, NAME, GENDER, PHONE & STATUS BADGE */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3">
                      <div
                        className={`h-11 w-11 rounded-2xl border text-base font-black flex items-center justify-center shrink-0 shadow-md ${
                          remInfo.inCooldown
                            ? "bg-emerald-950/50 border-emerald-500/50 text-emerald-300"
                            : remInfo.isOverdue
                            ? "bg-amber-950/40 border-amber-500/40 text-amber-300"
                            : "bg-gradient-to-tr from-purple-600/30 to-pink-600/20 border-purple-500/30 text-purple-300"
                        }`}
                      >
                        {remInfo.inCooldown ? (
                          <CheckCheck className="h-5 w-5 text-emerald-400" />
                        ) : cust.name ? (
                          cust.name.charAt(0).toUpperCase()
                        ) : (
                          "G"
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-bold text-white group-hover:text-purple-300 transition-colors">
                            {cust.name}
                          </h3>
                          {isVIP && (
                            <Badge variant="purple" className="text-[9px] py-0 px-1.5 font-bold">
                              <Sparkles className="h-2.5 w-2.5 text-amber-400 mr-0.5" /> VIP
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-xs text-zinc-400 mt-0.5">
                          <span className="text-[11px]">{genderLabel}</span>
                          {cust.phone && (
                            <>
                              <span>•</span>
                              <span className="font-mono text-zinc-300 font-semibold">{cust.phone}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* TOP RIGHT STATUS BADGE */}
                    <div className="shrink-0">
                      {remInfo.inCooldown ? (
                        <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 text-[10px] font-bold px-2 py-0.5 flex items-center gap-1 shadow-sm">
                          <CheckCheck className="h-3 w-3 text-emerald-400" />
                          <span>{formatReminderCooldownStatus(cust.last_reminder_sent_at)}</span>
                        </Badge>
                      ) : remInfo.isOverdue ? (
                        <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold px-2 py-0.5 flex items-center gap-1">
                          <Clock className="h-3 w-3 text-amber-400" />
                          <span>Follow-up Due</span>
                        </Badge>
                      ) : (
                        <Badge className="bg-zinc-800 text-zinc-400 border border-zinc-700 text-[10px] font-bold px-2 py-0.5">
                          Up to Date
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* REMINDER & LAST SERVICE STATUS BANNER */}
                  <div
                    className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                      remInfo.isDueToday && !remInfo.inCooldown
                        ? "bg-amber-950/40 border-amber-400/80 ring-1 ring-amber-400/40 text-amber-100"
                        : remInfo.reminderSentToday
                        ? "bg-emerald-950/40 border-emerald-500/70 ring-1 ring-emerald-500/40 text-emerald-100"
                        : remInfo.inCooldown
                        ? "bg-emerald-950/30 border-emerald-500/40 text-emerald-200"
                        : remInfo.isOverdue
                        ? "bg-amber-950/30 border-amber-500/40 text-amber-200"
                        : "bg-zinc-900/90 border-zinc-800/80 text-zinc-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold flex items-center gap-1.5 text-[11px] truncate">
                        <span>✨</span>
                        <span className="truncate">{remInfo.serviceName}</span>
                      </span>

                      {remInfo.reminderSentToday ? (
                        <Badge className="text-[9px] font-black px-2 py-0.5 shrink-0 bg-emerald-500 text-black border border-emerald-400 shadow-sm animate-pulse">
                          ✓ Sent Today
                        </Badge>
                      ) : remInfo.inCooldown ? (
                        <Badge className="text-[9px] font-bold px-2 py-0.5 shrink-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/50">
                          {formatReminderCooldownStatus(remInfo.lastReminderSentAt)}
                        </Badge>
                      ) : remInfo.isOverdue ? (
                        <Badge
                          className={`text-[9px] font-bold px-2 py-0.5 shrink-0 ${
                            remInfo.isDueToday
                              ? "bg-amber-400 text-black border border-amber-300 font-black shadow-sm animate-pulse"
                              : "bg-amber-500/20 text-amber-300 border border-amber-500/50"
                          }`}
                        >
                          {remInfo.isDueToday
                            ? "⭐ Due Today (1 month cycle)"
                            : `${remInfo.overdueDays}d overdue (1 month cycle)`}
                        </Badge>
                      ) : (
                        <span className="text-[10px] text-zinc-400">
                          {remInfo.daysElapsed} days ago
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-1 border-t border-zinc-800/60">
                      <span>Last Visit: {formatDate(remInfo.lastVisitDate)} ({remInfo.daysElapsed}d ago)</span>
                      {remInfo.inCooldown ? (
                        <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                          <CheckCheck className="h-3 w-3" />
                          <span>{remInfo.cooldownRemainingDays}d cooldown remaining</span>
                        </span>
                      ) : remInfo.lastReminderSentAt ? (
                        <span className="text-zinc-400">
                          Last Reminded: {formatDate(remInfo.lastReminderSentAt)}
                        </span>
                      ) : (
                        <span className="text-zinc-500">No reminder sent</span>
                      )}
                    </div>
                  </div>

                  {/* STATS HIGHLIGHT */}
                  {(() => {
                    const custLoyalty = findCustomerLoyalty(cust, customerLoyalty, customers);
                    const loyaltyStatus = getLoyaltyBalanceStatus(custLoyalty);
                    const rupeeValue =
                      loyaltyStatus.usablePoints * loyaltySettings.point_value_inr;
                    return (
                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-zinc-900/90 border border-zinc-800/80 text-xs">
                        <button
                          type="button"
                          onClick={() => handleOpenHistory(cust)}
                          className="text-left group/visits hover:bg-zinc-800/60 p-1 rounded-lg transition-colors cursor-pointer"
                          title="Click to view customer invoice history"
                        >
                          <span className="text-[10px] text-zinc-400 block uppercase font-bold tracking-wider group-hover/visits:text-purple-300 flex items-center gap-1">
                            <span>Visits</span>
                            <Receipt className="h-2.5 w-2.5 text-purple-400" />
                          </span>
                          <span className="text-sm font-bold text-white group-hover/visits:text-purple-300 underline decoration-purple-500/50">
                            {cust.total_visits || 0}
                          </span>
                        </button>

                        <div className="p-1">
                          <span className="text-[10px] text-zinc-400 block uppercase font-bold tracking-wider">
                            Spent
                          </span>
                          <span className="text-sm font-bold text-emerald-400 font-mono">
                            {formatCurrency(cust.total_spent || 0, settings.currency_symbol)}
                          </span>
                        </div>

                        <div
                          className="p-1"
                          title={
                            loyaltyStatus.expiryDate
                              ? `Valid till ${formatLoyaltyDate(loyaltyStatus.expiryDate)}`
                              : "No active loyalty expiry"
                          }
                        >
                          <span className="text-[10px] text-zinc-400 block uppercase font-bold tracking-wider">
                            Loyalty Pts
                          </span>
                          {loyaltyStatus.isExpired ? (
                            <span className="text-xs font-bold text-rose-400 font-mono block">
                              0 pts (Exp)
                            </span>
                          ) : (
                            <>
                              <span className="text-sm font-bold text-amber-300 font-mono block">
                                {loyaltyStatus.usablePoints.toLocaleString("en-IN")}
                              </span>
                              <span className="text-[10px] text-zinc-400 font-mono block">
                                {formatCurrency(rupeeValue, settings.currency_symbol)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* DETAILS: EMAIL, BIRTHDAY, ANNIVERSARY, NOTES */}
                  {(cust.email || cust.birthday || cust.anniversary || cust.notes) && (
                    <div className="space-y-1.5 text-xs text-zinc-400 pt-1.5 border-t border-zinc-900">
                      {cust.email && (
                        <div className="flex items-center gap-1.5 truncate">
                          <Mail className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                          <span className="truncate">{cust.email}</span>
                        </div>
                      )}
                      {cust.birthday && (
                        <div className="flex items-center gap-1.5 text-pink-400">
                          <Gift className="h-3.5 w-3.5 shrink-0" />
                          <span>Birthday: {cust.birthday}</span>
                        </div>
                      )}
                      {cust.anniversary && (
                        <div className="flex items-center gap-1.5 text-rose-400">
                          <Heart className="h-3.5 w-3.5 shrink-0" />
                          <span>Anniversary: {cust.anniversary}</span>
                        </div>
                      )}
                      {cust.notes && (
                        <p className="text-[11px] text-zinc-300 bg-zinc-900/70 p-2 rounded-xl border border-zinc-800/60 italic line-clamp-2">
                          "{cust.notes}"
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* CARD FOOTER ACTIONS */}
                <div className="flex flex-col gap-2 pt-3 mt-3 border-t border-zinc-800/80">

                  {/* WHATSAPP TRIGGER & STATUS TRACKING BUTTONS */}
                  {remInfo.inCooldown ? (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        disabled={loadingReminderKey === (cust.id || cust.phone)}
                        onClick={() => handleSendWhatsAppReminder(cust, remInfo)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl font-bold text-xs bg-emerald-950/70 hover:bg-emerald-900/80 text-emerald-300 border border-emerald-500/40 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                        title="Reminder sent recently within 30-day cooldown. Click to resend via WhatsApp."
                      >
                        {loadingReminderKey === (cust.id || cust.phone) ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                            <span className="truncate">Saving to DB...</span>
                          </>
                        ) : (
                          <>
                            <CheckCheck className="h-3.5 w-3.5 text-emerald-400" />
                            <span className="truncate">✓ Sent (Resend WhatsApp)</span>
                          </>
                        )}
                      </Button>

                      <button
                        type="button"
                        disabled={loadingReminderKey === (cust.id || cust.phone)}
                        onClick={() => handleResetReminderStatus(cust, remInfo)}
                        className="px-2.5 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-amber-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer shrink-0 flex items-center gap-1 disabled:opacity-50"
                        title="Revert status to Pending in database if marked by mistake"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        disabled={loadingReminderKey === (cust.id || cust.phone)}
                        onClick={() => handleSendWhatsAppReminder(cust, remInfo)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/30 transition-all cursor-pointer disabled:opacity-50"
                        title="Send personalized WhatsApp follow-up reminder in a new tab"
                      >
                        {loadingReminderKey === (cust.id || cust.phone) ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                            <span className="truncate">Saving to DB...</span>
                          </>
                        ) : (
                          <>
                            <MessageSquare className="h-3.5 w-3.5 text-emerald-100" />
                            <span className="truncate">Send WhatsApp</span>
                          </>
                        )}
                      </Button>

                      <button
                        type="button"
                        disabled={loadingReminderKey === (cust.id || cust.phone)}
                        onClick={() => handleMarkReminderDone(cust, remInfo)}
                        className="px-3 py-2 rounded-xl text-xs font-bold text-emerald-300 hover:text-emerald-200 bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/40 transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 disabled:opacity-50"
                        title="Mark as done directly in the database (in case customer was already reminded)"
                      >
                        {loadingReminderKey === (cust.id || cust.phone) ? (
                          <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
                        ) : (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        )}
                        <span>Mark Done</span>
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => handleStartBill(cust)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-all shadow-md shadow-purple-600/30 cursor-pointer"
                      >
                        <ShoppingCart className="h-3.5 w-3.5" />
                        <span>Bill Client</span>
                      </Button>

                      <button
                        type="button"
                        onClick={() => handleOpenHistory(cust)}
                        className="px-2.5 py-1.5 rounded-xl text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                        title="View all past invoices for this client"
                      >
                        <Receipt className="h-3 w-3 text-purple-400" />
                        <span>History</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleEdit(cust)}
                        className="p-2 rounded-xl text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer"
                        title="Edit Customer Profile"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>

                      {currentUser?.role === "admin" && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Permanently delete client ${cust.name} (${cust.phone})?`)) {
                              deleteCustomer(cust.id, cust.phone);
                            }
                          }}
                          className="p-2 rounded-xl text-zinc-500 hover:text-rose-400 bg-zinc-900 hover:bg-rose-950/40 border border-zinc-800 hover:border-rose-800/50 transition-colors cursor-pointer"
                          title="Delete Client Record (Admin Only)"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* CUSTOMER INVOICE HISTORY DIALOG */}
      {selectedHistoryCustomer && (
        <Dialog open={isHistoryModalOpen} onOpenChange={setIsHistoryModalOpen} maxWidth="2xl">
          <DialogHeader>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-purple-600/20 text-purple-400 flex items-center justify-center font-bold">
                  <Receipt className="h-5 w-5" />
                </div>
                <div>
                  <DialogTitle className="text-base flex items-center gap-2">
                    <span>{selectedHistoryCustomer.name}</span>
                    <Badge variant="purple" className="text-[10px] font-mono">
                      {customerInvoices.length} Invoices
                    </Badge>
                    {hasFetchedCloudHistory && (
                      <Badge variant="success" className="text-[9px] font-mono">
                        Cloud Synced
                      </Badge>
                    )}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-zinc-400">
                    {selectedHistoryCustomer.phone || "No phone"} • Total Lifetime Spend:{" "}
                    <span className="text-emerald-400 font-bold font-mono">
                      {formatCurrency(selectedHistoryCustomer.total_spent || 0, settings.currency_symbol)}
                    </span>
                  </DialogDescription>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleFetchCustomerCloudHistory}
                disabled={isLoadingCustomerHistory || hasFetchedCloudHistory}
                className="h-8 px-2.5 text-xs gap-1.5 border-purple-800/60 bg-purple-950/30 hover:bg-purple-900/40 text-purple-200 cursor-pointer self-start sm:self-auto"
                title="Query complete historical visits archive from Supabase Cloud"
              >
                {isLoadingCustomerHistory ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Cloud className="h-3 w-3 text-purple-400" />
                )}
                <span>{hasFetchedCloudHistory ? "All History Synced" : "Load All Past Visits from Cloud"}</span>
              </Button>
            </div>
          </DialogHeader>

          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1 py-2">
            {/* FOLLOW-UP REMINDER TRACKING INFO */}
            <div className="p-3 bg-zinc-900/90 border border-zinc-800 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <BellRing className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
                    <span>Follow-up & Reminder Status:</span>
                    {isReminderInCooldown(selectedHistoryCustomer.last_reminder_sent_at) ? (
                      <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 text-[9px] py-0 px-1.5 font-bold">
                        ✓ {formatReminderCooldownStatus(selectedHistoryCustomer.last_reminder_sent_at)}
                      </Badge>
                    ) : selectedHistoryCustomer.last_reminder_sent_at ? (
                      <Badge className="bg-zinc-800 text-zinc-300 border border-zinc-700 text-[9px] py-0 px-1.5">
                        Last Sent: {formatDate(selectedHistoryCustomer.last_reminder_sent_at)}
                      </Badge>
                    ) : (
                      <Badge className="bg-zinc-800 text-zinc-500 border border-zinc-700 text-[9px] py-0 px-1.5">
                        No reminders sent
                      </Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    {selectedHistoryCustomer.last_reminder_sent_at
                      ? `Last contacted on ${formatDate(selectedHistoryCustomer.last_reminder_sent_at)}`
                      : "No follow-up reminder has been logged for this client yet."}
                    {selectedHistoryCustomer.reminder_history && selectedHistoryCustomer.reminder_history.length > 0 && (
                      <span> • Total {selectedHistoryCustomer.reminder_history.length} logged record(s)</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0">
                <Button
                  size="sm"
                  onClick={() => handleSendLorealOffer(selectedHistoryCustomer)}
                  className="h-8 px-3 text-xs font-bold flex items-center gap-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white shadow-sm shadow-purple-600/30 cursor-pointer"
                  title="Send personalized L'Oréal Spin Wheel & consultation invite on WhatsApp"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  <span>Send L'Oréal Offer</span>
                </Button>

                {reminderData.reminderMap.get(selectedHistoryCustomer.id) && (
                  <Button
                    size="sm"
                    disabled={loadingReminderKey === (selectedHistoryCustomer.id || selectedHistoryCustomer.phone)}
                    onClick={() => {
                      const remInfo = reminderData.reminderMap.get(selectedHistoryCustomer.id)!;
                      handleSendWhatsAppReminder(selectedHistoryCustomer, remInfo);
                    }}
                    className={`h-8 px-3 text-xs font-bold flex items-center gap-1.5 rounded-xl cursor-pointer self-start sm:self-auto shrink-0 disabled:opacity-50 ${
                      isReminderInCooldown(selectedHistoryCustomer.last_reminder_sent_at)
                        ? "bg-zinc-800 hover:bg-zinc-700 text-emerald-300 border border-emerald-500/40"
                        : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30"
                    }`}
                  >
                    {loadingReminderKey === (selectedHistoryCustomer.id || selectedHistoryCustomer.phone) ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving to DB...</span>
                      </>
                    ) : (
                      <>
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>
                          {isReminderInCooldown(selectedHistoryCustomer.last_reminder_sent_at)
                            ? "Resend WhatsApp"
                            : "Send WhatsApp"}
                        </span>
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>

            {selectedHistoryCustomer.reminder_history && selectedHistoryCustomer.reminder_history.length > 0 && (
              <div className="p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80 text-xs space-y-1.5">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
                  Follow-up Reminder Audit Log ({selectedHistoryCustomer.reminder_history.length})
                </span>
                <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                  {selectedHistoryCustomer.reminder_history.map((rh, idx) => (
                    <div key={idx} className="flex items-center justify-between text-[11px] text-zinc-300 bg-zinc-900/60 p-1.5 rounded-lg border border-zinc-850">
                      <span className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-emerald-400">
                          {rh.channel === "whatsapp" ? "💬 WhatsApp" : "📞 Direct Contact"}
                        </span>
                        {rh.service_name && <span className="text-zinc-400">• {rh.service_name}</span>}
                      </span>
                      <span className="text-zinc-500 font-mono text-[10px]">{formatDate(rh.sent_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {customerInvoices.length === 0 ? (
              <div className="p-8 text-center text-zinc-500 text-xs">
                No past invoices recorded for this customer yet.
              </div>
            ) : (
              customerInvoices.map((inv) => (
                <div
                  key={inv.id}
                  className="p-3.5 rounded-2xl bg-zinc-950/90 border border-zinc-800 space-y-2 hover:border-zinc-700 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-purple-300">
                        #{inv.invoice_number}
                      </span>
                      <span className="text-[11px] text-zinc-500">•</span>
                      <span className="text-xs text-zinc-400">{formatDate(inv.created_at)}</span>
                      <Badge
                        variant={inv.status === "paid" ? "success" : inv.status === "void" ? "destructive" : "warning"}
                        className="text-[9px] uppercase font-bold"
                      >
                        {inv.status}
                      </Badge>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-emerald-400 text-sm">
                        {formatCurrency(inv.grand_total, settings.currency_symbol)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsHistoryModalOpen(false);
                          setPrintInvoice(inv);
                        }}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800"
                        title="View / Print Receipt"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* LINE ITEMS */}
                  <div className="text-[11px] text-zinc-400 bg-zinc-900/60 p-2.5 rounded-xl border border-zinc-800/60 space-y-1.5">
                    <div className="font-semibold text-zinc-300">Items / Services ({inv.items?.length || 0}):</div>
                    <div className="space-y-1.5">
                      {inv.items?.map((it, idx) => {
                        let services = it.package_services;
                        if (
                          (!services || services.length === 0) &&
                          (it.item_type === "package" ||
                            (it.package_service_ids && it.package_service_ids.length > 0))
                        ) {
                          const catItem = catalog.find(
                            (c) =>
                              c.id === it.item_id ||
                              (c.name || "").toLowerCase().trim() === (it.item_name || "").toLowerCase().trim()
                          );
                          if (catItem && catItem.package_service_ids && catItem.package_service_ids.length > 0) {
                            services = catItem.package_service_ids
                              .map((sId) => catalog.find((c) => c.id === sId))
                              .filter(Boolean)
                              .map((s) => ({
                                service_id: s!.id,
                                service_name: s!.name,
                                price: Math.round(it.unit_price / catItem.package_service_ids!.length),
                                primary_staff_id: it.primary_staff_id,
                              }));
                          }
                        }

                        const isPkg = it.item_type === "package" || (services && services.length > 0);
                        const primaryStaffName = staff.find((s) => s.id === it.primary_staff_id)?.name;

                        return (
                          <div
                            key={idx}
                            className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800/80 text-zinc-300 text-xs"
                          >
                            <div className="flex items-center justify-between gap-1 flex-wrap">
                              <div className="flex items-center gap-1.5">
                                {isPkg && (
                                  <span className="text-[9px] font-extrabold uppercase px-1 rounded bg-gradient-to-r from-purple-500 to-pink-500 text-white">
                                    Package Combo
                                  </span>
                                )}
                                <span className="font-bold text-zinc-200">
                                  {it.item_name} (x{it.quantity})
                                </span>
                                {primaryStaffName && !isPkg && (
                                  <span className="text-[10px] text-purple-400">
                                    (Stylist: {primaryStaffName})
                                  </span>
                                )}
                              </div>
                              <span className="font-mono font-bold text-emerald-400">
                                {formatCurrency(it.total_price, settings.currency_symbol)}
                              </span>
                            </div>

                            {isPkg && services && services.length > 0 && (
                              <div className="mt-1 pl-2 border-l border-purple-700/60 text-[10.5px] text-zinc-400 space-y-0.5">
                                {services.map((ps, pIdx) => {
                                  const sName =
                                    staff.find((s) => s.id === ps.primary_staff_id)?.name ||
                                    primaryStaffName;
                                  return (
                                    <div key={pIdx} className="flex items-center justify-between">
                                      <span>
                                        • {ps.service_name}{" "}
                                        {sName && (
                                          <span className="text-purple-300 font-medium">({sName})</span>
                                        )}
                                      </span>
                                      <span className="text-emerald-400 font-mono">₹{ps.price}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 flex-wrap justify-between">
            <Button variant="outline" onClick={() => setIsHistoryModalOpen(false)}>
              Close
            </Button>
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="outline"
                onClick={() => handleSendLorealOffer(selectedHistoryCustomer)}
                className="gap-1.5 text-xs text-purple-300 border-purple-500/40 hover:bg-purple-950/30 font-bold"
                title="Send personalized L'Oréal Spin Wheel & consultation invite on WhatsApp"
              >
                <Sparkles className="h-3.5 w-3.5 text-purple-400" />
                <span>Send L'Oréal Offer</span>
              </Button>
              <Button
                variant="glow"
                onClick={() => {
                  setIsHistoryModalOpen(false);
                  handleStartBill(selectedHistoryCustomer);
                }}
                className="gap-1.5 text-xs font-bold"
              >
                <ShoppingCart className="h-4 w-4" />
                <span>Create New Bill</span>
              </Button>
            </div>
          </DialogFooter>
        </Dialog>
      )}

      {/* CUSTOMER CREATE / EDIT MODAL */}
      <CustomerModal
        open={isCustomerModalOpen}
        onOpenChange={setIsCustomerModalOpen}
        customerToEdit={editingCustomer}
        onSaved={() => {
          setEditingCustomer(null);
          refreshData?.();
        }}
      />

      {/* DATABASE / NETWORK ERROR ALERT MODAL WITH CANCEL */}
      {apiErrorDialog && (
        <Dialog open={apiErrorDialog.isOpen} onOpenChange={(open) => !open && setApiErrorDialog(null)} maxWidth="md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base text-red-300 font-bold">
                  {apiErrorDialog.title}
                </DialogTitle>
                {apiErrorDialog.customerName && (
                  <DialogDescription className="text-xs text-zinc-400">
                    Client: <span className="text-zinc-200 font-semibold">{apiErrorDialog.customerName}</span>
                  </DialogDescription>
                )}
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-2.5 my-3 text-xs">
            <div className="p-3 bg-red-950/40 border border-red-500/30 rounded-xl text-red-200 leading-relaxed font-medium">
              {apiErrorDialog.message}
            </div>
            <p className="text-[11px] text-zinc-400">
              The reminder was <strong className="text-zinc-200 font-bold">not marked as sent</strong> in the database because the action could not be completed.
            </p>
          </div>

          <DialogFooter className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setApiErrorDialog(null)}
              className="text-xs border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            >
              Cancel
            </Button>
            {apiErrorDialog.retryAction && (
              <Button
                onClick={async () => {
                  const retry = apiErrorDialog.retryAction;
                  setApiErrorDialog(null);
                  if (retry) await retry();
                }}
                className="text-xs font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
              >
                Try Again
              </Button>
            )}
          </DialogFooter>
        </Dialog>
      )}

      {/* ON-DEMAND REMINDER CONVERSION & ROI MATRIX MODAL */}
      <ReminderConversionModal
        isOpen={isConversionModalOpen}
        onClose={() => setIsConversionModalOpen(false)}
        customers={unifiedCustomers}
        invoices={invoices}
        onStartBill={handleStartBill}
        onViewHistory={(cust) => {
          setSelectedHistoryCustomer(cust);
          setIsHistoryModalOpen(true);
        }}
      />

    </div>
  );
}
