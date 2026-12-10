"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useApp } from "@/context/AppContext";
import {
  CatalogItem,
  Customer,
  MembershipRecord,
  MembershipRuleType,
  MembershipServiceRule,
} from "@/types";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  CreditCard,
  Users,
  Settings,
  Search,
  Plus,
  CheckCircle2,
  XCircle,
  RefreshCw,
  MessageCircle,
  Copy,
  Check,
  Sparkles,
  UserPlus,
  UserCheck,
  Calendar,
  Phone,
  User,
  Trash2,
  Save,
  Tag,
  AlertTriangle,
} from "lucide-react";
import { formatCurrency, generateUUID } from "@/lib/utils";
import { normalizePhoneNumber, unifyCustomerList } from "@/lib/customerUtils";
import {
  calculateMemberRatePreview,
  computeExpiryDate,
  formatMembershipDate,
  generateNextMemberCardId,
  getMembershipStatus,
  getTodayDateString,
  seedDefaultMembershipRules,
} from "@/lib/membershipUtils";
import { getMembershipWhatsAppUrl } from "@/lib/whatsapp";

export function MembershipManager() {
  const {
    customers,
    invoices,
    saveCustomer,
    catalog,
    settings,
    currentUser,
    membershipSettings,
    membershipRules,
    memberships,
    updateMembershipSettings,
    saveMembershipRule,
    deleteMembershipRule,
    allotMembership,
    deleteMembership,
    refreshMemberships,
  } = useApp();

  const isAdmin = currentUser?.role === "admin";
  const [activeSubTab, setActiveSubTab] = useState<"members" | "settings">("members");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    refreshMemberships();
  }, []);

  // Unified customer list (CRM + invoice profiles)
  const allCustomers = useMemo(() => unifyCustomerList(customers, invoices), [customers, invoices]);
  const customerById = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of allCustomers) {
      if (c.id) map.set(c.id, c);
    }
    return map;
  }, [allCustomers]);

  // ============================================================================
  // TAB A: ADD / ALLOT MEMBERSHIP FORM STATE
  // ============================================================================
  const [customerMode, setCustomerMode] = useState<"existing" | "new">("existing");
  const [custPickerQuery, setCustPickerQuery] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [newCustGender, setNewCustGender] = useState<"female" | "male" | "other">("male");

  const todayStr = getTodayDateString();
  const [startDate, setStartDate] = useState<string>(todayStr);
  const [expiryDate, setExpiryDate] = useState<string>(() =>
    computeExpiryDate(todayStr, membershipSettings.duration_days || 365)
  );
  const [expiryManuallyEdited, setExpiryManuallyEdited] = useState(false);
  const [feePaid, setFeePaid] = useState<string>(() =>
    String(membershipSettings.membership_fee ?? 100)
  );
  const [isAllotting, setIsAllotting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Sync defaults when membershipSettings changes
  useEffect(() => {
    setFeePaid(String(membershipSettings.membership_fee ?? 100));
    if (!expiryManuallyEdited) {
      setExpiryDate(computeExpiryDate(startDate, membershipSettings.duration_days || 365));
    }
  }, [membershipSettings.membership_fee, membershipSettings.duration_days]);

  // Newly allotted card banner
  const [allottedBanner, setAllottedBanner] = useState<{
    membership: MembershipRecord;
    customerName: string;
    customerPhone: string;
  } | null>(null);
  const [copiedCardId, setCopiedCardId] = useState(false);

  const nextCardIdPreview = useMemo(
    () => generateNextMemberCardId(memberships),
    [memberships]
  );

  // Filtered existing customer suggestions
  const existingCustomerMatches = useMemo(() => {
    const q = custPickerQuery.trim().toLowerCase();
    if (!q) return allCustomers.slice(0, 8);
    const digits = q.replace(/\D/g, "");
    return allCustomers
      .filter((c) => {
        const nameMatch = c.name?.toLowerCase().includes(q);
        const cleanP = normalizePhoneNumber(c.phone);
        const phoneMatch =
          (c.phone && c.phone.includes(q)) || (digits && cleanP.includes(digits));
        return Boolean(nameMatch || phoneMatch);
      })
      .slice(0, 8);
  }, [custPickerQuery, allCustomers]);

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    if (!expiryManuallyEdited && val) {
      setExpiryDate(computeExpiryDate(val, membershipSettings.duration_days || 365));
    }
  };

  const handleAllotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    let targetCustomer: Customer | null = selectedCustomer;

    if (customerMode === "existing") {
      if (!targetCustomer) {
        setFormError("Please search and select an existing customer, or switch to Add New Customer.");
        return;
      }
      // Ensure selected customer exists in CRM storage/Supabase before linking FK
      const savedCust = await saveCustomer({
        ...targetCustomer,
        id: targetCustomer.id || generateUUID(),
        phone: normalizePhoneNumber(targetCustomer.phone) || targetCustomer.phone,
        gender: targetCustomer.gender || "unspecified",
      });
      targetCustomer = savedCust;
    } else {
      const cleanName = newCustName.trim();
      const cleanPhone = newCustPhone.replace(/\D/g, "").slice(0, 10);
      if (!cleanName) {
        setFormError("Customer full name is required.");
        return;
      }
      if (cleanPhone.length !== 10) {
        setFormError("Valid 10-digit mobile number is required.");
        return;
      }
      // Reuse existing customer profile if phone already registered
      const existingByPhone = allCustomers.find(
        (c) => normalizePhoneNumber(c.phone) === cleanPhone
      );
      targetCustomer = await saveCustomer({
        ...(existingByPhone || {}),
        id: existingByPhone?.id || generateUUID(),
        name: cleanName,
        phone: cleanPhone,
        gender: newCustGender,
        total_visits: existingByPhone?.total_visits || 0,
        total_spent: existingByPhone?.total_spent || 0,
        created_at: existingByPhone?.created_at || new Date().toISOString(),
      });
    }

    if (!startDate || !expiryDate) {
      setFormError("Start date and expiry date are required.");
      return;
    }

    setIsAllotting(true);
    try {
      const created = await allotMembership({
        customer_id: targetCustomer.id,
        start_date: startDate,
        expiry_date: expiryDate,
        fee_paid: Math.max(0, Number(feePaid) || 0),
      });

      setAllottedBanner({
        membership: created,
        customerName: targetCustomer.name,
        customerPhone: normalizePhoneNumber(targetCustomer.phone) || targetCustomer.phone || "",
      });
      showToast(`Membership Card ${created.member_card_id} allotted to ${targetCustomer.name}!`);

      // Reset form inputs for next entry
      setSelectedCustomer(null);
      setCustPickerQuery("");
      setNewCustName("");
      setNewCustPhone("");
      setExpiryManuallyEdited(false);
      setStartDate(todayStr);
      setExpiryDate(computeExpiryDate(todayStr, membershipSettings.duration_days || 365));
      setFeePaid(String(membershipSettings.membership_fee ?? 100));
    } catch (err: any) {
      setFormError(err?.message || "Failed to allot membership. Please try again.");
    } finally {
      setIsAllotting(false);
    }
  };

  // ============================================================================
  // TAB A: MEMBERS LIST & LOOKUP
  // ============================================================================
  const [memberSearch, setMemberSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "expired">("all");
  const [renewingId, setRenewingId] = useState<string | null>(null);

  const enrichedMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");

    return memberships
      .map((m) => {
        const cust = customerById.get(m.customer_id);
        const statusInfo = getMembershipStatus(m, todayStr);
        return {
          membership: m,
          customer: cust,
          customerName: cust?.name || "Customer",
          customerPhone: normalizePhoneNumber(cust?.phone) || cust?.phone || "",
          statusInfo,
        };
      })
      .filter((row) => {
        if (statusFilter === "active" && !row.statusInfo.isActive) return false;
        if (statusFilter === "expired" && row.statusInfo.isActive) return false;
        if (q) {
          const cardMatch = row.membership.member_card_id.toLowerCase().includes(q);
          const nameMatch = row.customerName.toLowerCase().includes(q);
          const phoneMatch =
            row.customerPhone.includes(q) || (digits && row.customerPhone.includes(digits));
          return cardMatch || nameMatch || phoneMatch;
        }
        return true;
      });
  }, [memberships, customerById, memberSearch, statusFilter, todayStr]);

  const memberStats = useMemo(() => {
    let active = 0;
    let expired = 0;
    for (const m of memberships) {
      if (getMembershipStatus(m, todayStr).isActive) active++;
      else expired++;
    }
    return { total: memberships.length, active, expired };
  }, [memberships, todayStr]);

  const handleRenewMembership = async (row: {
    membership: MembershipRecord;
    customerName: string;
    customerPhone: string;
  }) => {
    const duration = membershipSettings.duration_days || 365;
    const fee = membershipSettings.membership_fee ?? 100;
    const baseDate =
      row.membership.expiry_date >= todayStr ? row.membership.expiry_date : todayStr;
    const nextExpiry = computeExpiryDate(baseDate, duration);

    if (
      !confirm(
        `Renew membership card ${row.membership.member_card_id} for ${row.customerName}?\n\nNew Validity: till ${formatMembershipDate(
          nextExpiry
        )} (Fee: ₹${fee})`
      )
    ) {
      return;
    }

    setRenewingId(row.membership.id);
    try {
      const updated = await allotMembership({
        id: row.membership.id,
        member_card_id: row.membership.member_card_id,
        customer_id: row.membership.customer_id,
        start_date: todayStr,
        expiry_date: nextExpiry,
        fee_paid: fee,
      });
      setAllottedBanner({
        membership: updated,
        customerName: row.customerName,
        customerPhone: row.customerPhone,
      });
      showToast(
        `Renewed ${updated.member_card_id} till ${formatMembershipDate(updated.expiry_date)}!`
      );
    } finally {
      setRenewingId(null);
    }
  };

  const handleDeleteMembership = async (m: MembershipRecord, name: string) => {
    if (!confirm(`Delete membership record ${m.member_card_id} (${name})?`)) return;
    await deleteMembership(m.id);
    showToast(`Removed membership ${m.member_card_id}`);
  };

  const handleSendWhatsApp = (
    m: MembershipRecord,
    customerName: string,
    customerPhone: string
  ) => {
    const url = getMembershipWhatsAppUrl({
      customerName,
      customerPhone,
      memberCardId: m.member_card_id,
      startDateFormatted: formatMembershipDate(m.start_date),
      expiryDateFormatted: formatMembershipDate(m.expiry_date),
      feePaid: m.fee_paid,
      salonName: settings.salon_name,
      salonPhone: settings.phone,
    });
    window.open(url, "_blank", "noopener,noreferrer");
  };

  // ============================================================================
  // TAB B: MEMBERSHIP SETTINGS & RATE CHART STATE
  // ============================================================================
  const [settingsForm, setSettingsForm] = useState({
    membership_fee: membershipSettings.membership_fee ?? 100,
    duration_days: membershipSettings.duration_days ?? 365,
    default_discount_percent: membershipSettings.default_discount_percent ?? 5,
  });
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  useEffect(() => {
    setSettingsForm({
      membership_fee: membershipSettings.membership_fee ?? 100,
      duration_days: membershipSettings.duration_days ?? 365,
      default_discount_percent: membershipSettings.default_discount_percent ?? 5,
    });
  }, [membershipSettings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      await updateMembershipSettings({
        id: membershipSettings.id,
        membership_fee: Math.max(0, Number(settingsForm.membership_fee) || 0),
        duration_days: Math.max(1, Math.round(Number(settingsForm.duration_days) || 365)),
        default_discount_percent: Math.min(
          100,
          Math.max(0, Number(settingsForm.default_discount_percent) || 0)
        ),
      });
      showToast("Membership settings saved across all devices!");
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Rate Chart helpers
  const serviceCatalog = useMemo(
    () =>
      catalog
        .filter((c) => c.type === "service" && c.is_active !== false)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [catalog]
  );

  const serviceMap = useMemo(() => {
    const map = new Map<string, CatalogItem>();
    for (const s of catalog) {
      map.set(s.id, s);
    }
    return map;
  }, [catalog]);

  const availableServicesToAdd = useMemo(() => {
    const usedIds = new Set(membershipRules.map((r) => r.service_id));
    return serviceCatalog.filter((s) => !usedIds.has(s.id));
  }, [serviceCatalog, membershipRules]);

  const [newRuleServiceId, setNewRuleServiceId] = useState("");
  const [newRuleType, setNewRuleType] = useState<MembershipRuleType>("percentage_off");
  const [newRuleValue, setNewRuleValue] = useState<string>(() =>
    String(membershipSettings.default_discount_percent ?? 5)
  );
  const [ruleSearch, setRuleSearch] = useState("");

  useEffect(() => {
    if (!newRuleServiceId && availableServicesToAdd.length > 0) {
      setNewRuleServiceId(availableServicesToAdd[0].id);
    }
  }, [availableServicesToAdd, newRuleServiceId]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleServiceId) return;
    await saveMembershipRule({
      service_id: newRuleServiceId,
      rule_type: newRuleType,
      rule_value: Math.max(0, Number(newRuleValue) || 0),
      is_active: true,
    });
    showToast("Service added to Member Rate Chart!");
    const remaining = availableServicesToAdd.filter((s) => s.id !== newRuleServiceId);
    setNewRuleServiceId(remaining[0]?.id || "");
  };

  const handleSeedDefaultRules = async () => {
    const defaults = seedDefaultMembershipRules(
      catalog,
      settingsForm.default_discount_percent ?? 5
    );
    if (defaults.length === 0) {
      showToast("No matching services found in catalog to seed.");
      return;
    }
    for (const rule of defaults) {
      await saveMembershipRule(rule);
    }
    showToast(`Seeded ${defaults.length} default rate chart entries!`);
  };

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return membershipRules
      .map((rule) => ({
        rule,
        service: serviceMap.get(rule.service_id),
      }))
      .filter(({ service }) => {
        if (!q) return true;
        return Boolean(service?.name?.toLowerCase().includes(q));
      })
      .sort((a, b) =>
        (a.service?.name || "").localeCompare(b.service?.name || "")
      );
  }, [membershipRules, serviceMap, ruleSearch]);

  return (
    <div className="space-y-5 max-w-[1500px] mx-auto pb-16">
      {/* TOAST */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-[100] px-4 py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-black text-xs shadow-2xl animate-in slide-in-from-top duration-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-800">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-purple-600 text-white shadow-lg shadow-emerald-600/25 shrink-0">
            <CreditCard className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                Salon Memberships &amp; Physical Cards
              </h1>
              <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[10px]">
                {memberStats.active} Active
              </Badge>
              <Badge className="bg-zinc-800 text-zinc-300 border-zinc-700 text-[10px] font-mono">
                ₹{membershipSettings.membership_fee} / {membershipSettings.duration_days} days
              </Badge>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Allot physical member cards (BLZ-XXXX), verify validity, share details on WhatsApp, and manage the member rate chart.
            </p>
          </div>
        </div>

        {/* SUB-TAB SWITCHER */}
        <div className="flex items-center gap-1 bg-zinc-900/80 p-1 rounded-2xl border border-zinc-800 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubTab("members")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeSubTab === "members"
                ? "bg-purple-600 text-white shadow-md shadow-purple-600/30 font-black"
                : "text-zinc-400 hover:text-white hover:bg-zinc-800/60"
            }`}
          >
            <Users className="h-4 w-4" />
            <span>Members</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-black/30">
              {memberStats.total}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("settings")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeSubTab === "settings"
                ? "bg-purple-600 text-white shadow-md shadow-purple-600/30 font-black"
                : "text-zinc-400 hover:text-white hover:bg-zinc-800/60"
            }`}
          >
            <Settings className="h-4 w-4" />
            <span>Membership Settings</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB A: MEMBERS & PHYSICAL CARD ALLOTMENT */}
      {/* ===================================================================== */}
      {activeSubTab === "members" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT: ADD / ALLOT MEMBERSHIP FORM (5 COLS) */}
          <div className="lg:col-span-5 space-y-4">
            {/* PROMINENT ALLOTTED PHYSICAL CARD ID BANNER */}
            {allottedBanner && (
              <Card className="p-4 bg-gradient-to-br from-emerald-950/70 via-zinc-900 to-teal-950/50 border-2 border-emerald-500/60 shadow-2xl space-y-3 animate-in fade-in zoom-in-95">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-300 text-xs font-black uppercase tracking-wider">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span>Write This ID on Physical Card</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAllottedBanner(null)}
                    className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-3.5 rounded-2xl bg-zinc-950 border border-emerald-500/40 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-mono uppercase text-zinc-400">
                      Member Card ID
                    </div>
                    <div className="text-2xl font-mono font-black text-emerald-400 tracking-wider">
                      {allottedBanner.membership.member_card_id}
                    </div>
                    <div className="text-xs text-white font-bold mt-0.5">
                      {allottedBanner.customerName}{" "}
                      {allottedBanner.customerPhone && (
                        <span className="text-zinc-400 font-mono">
                          • {allottedBanner.customerPhone}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-emerald-300 mt-0.5">
                      Valid till {formatMembershipDate(allottedBanner.membership.expiry_date)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(allottedBanner.membership.member_card_id);
                      setCopiedCardId(true);
                      setTimeout(() => setCopiedCardId(false), 2000);
                    }}
                    className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {copiedCardId ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedCardId ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleSendWhatsApp(
                      allottedBanner.membership,
                      allottedBanner.customerName,
                      allottedBanner.customerPhone
                    )
                  }
                  className="w-full py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-zinc-950 font-black text-xs shadow-lg shadow-[#25D366]/20 transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <MessageCircle className="h-4 w-4 fill-zinc-950" />
                  <span>Send Details on WhatsApp</span>
                </button>
              </Card>
            )}

            <Card className="p-4 sm:p-5 bg-zinc-900/80 border-zinc-800 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div>
                  <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-amber-400" />
                    <span>Allot New Membership Card</span>
                  </h2>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Next Card ID:{" "}
                    <span className="font-mono font-bold text-emerald-400">
                      {nextCardIdPreview}
                    </span>
                  </p>
                </div>

                {/* CUSTOMER MODE TOGGLE */}
                <div className="flex items-center bg-zinc-950 p-0.5 rounded-xl border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode("existing");
                      setFormError(null);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                      customerMode === "existing"
                        ? "bg-purple-600 text-white"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    <UserCheck className="h-3 w-3" />
                    <span>Existing</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode("new");
                      setFormError(null);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                      customerMode === "new"
                        ? "bg-purple-600 text-white"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    <UserPlus className="h-3 w-3" />
                    <span>New Client</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleAllotSubmit} className="space-y-3.5">
                {customerMode === "existing" ? (
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-zinc-300 block">
                      Search Existing Customer (Name or Phone) *
                    </label>
                    <div className="relative">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                      <input
                        type="text"
                        value={custPickerQuery}
                        onChange={(e) => setCustPickerQuery(e.target.value)}
                        placeholder="Type phone or name..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-500"
                      />
                    </div>

                    {selectedCustomer ? (
                      <div className="p-2.5 rounded-xl bg-purple-950/40 border border-purple-500/40 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-bold text-white">{selectedCustomer.name}</div>
                          <div className="text-[11px] font-mono text-purple-300">
                            {normalizePhoneNumber(selectedCustomer.phone) || selectedCustomer.phone}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedCustomer(null)}
                          className="text-[11px] px-2 py-1 rounded-lg bg-zinc-900 text-zinc-300 hover:text-white border border-zinc-700 cursor-pointer"
                        >
                          Change
                        </button>
                      </div>
                    ) : (
                      <div className="max-h-44 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 divide-y divide-zinc-800/70">
                        {existingCustomerMatches.length === 0 ? (
                          <div className="p-3 text-center text-[11px] text-zinc-500">
                            No matching customers. Switch to &quot;New Client&quot; above.
                          </div>
                        ) : (
                          existingCustomerMatches.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setSelectedCustomer(c);
                                setFormError(null);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-900 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            >
                              <span className="text-xs font-bold text-white truncate">
                                {c.name}
                              </span>
                              <span className="text-[11px] font-mono text-purple-300 shrink-0">
                                {normalizePhoneNumber(c.phone) || c.phone}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 p-3 rounded-2xl bg-zinc-950/80 border border-zinc-800">
                    <div>
                      <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                        Customer Full Name *
                      </label>
                      <div className="relative">
                        <User className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                        <input
                          type="text"
                          value={newCustName}
                          onChange={(e) => setNewCustName(e.target.value)}
                          placeholder="e.g. Rohan Verma"
                          className="w-full pl-8 pr-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-purple-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                          10-Digit Mobile *
                        </label>
                        <div className="relative">
                          <Phone className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                          <input
                            type="tel"
                            inputMode="numeric"
                            maxLength={10}
                            value={newCustPhone}
                            onChange={(e) =>
                              setNewCustPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
                            }
                            placeholder="10 digits"
                            className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-mono text-white focus:outline-none focus:border-purple-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                          Gender *
                        </label>
                        <select
                          value={newCustGender}
                          onChange={(e) => setNewCustGender(e.target.value as any)}
                          className="w-full px-2.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none"
                        >
                          <option value="male">Male</option>
                          <option value="female">Female</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {/* FEE, START DATE, EXPIRY DATE */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                      Fee Paid ({settings.currency_symbol})
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={feePaid}
                      onChange={(e) => setFeePaid(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono font-bold text-emerald-400 focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => handleStartDateChange(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                      Expiry Date
                    </label>
                    <input
                      type="date"
                      value={expiryDate}
                      onChange={(e) => {
                        setExpiryManuallyEdited(true);
                        setExpiryDate(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                {formError && (
                  <div className="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs font-semibold flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="glow"
                  disabled={isAllotting}
                  className="w-full py-2.5 font-extrabold text-xs cursor-pointer gap-2"
                >
                  <CreditCard className="h-4 w-4" />
                  <span>
                    {isAllotting
                      ? "Allotting Card..."
                      : `Allot Physical Card (${nextCardIdPreview})`}
                  </span>
                </Button>
              </form>
            </Card>
          </div>

          {/* RIGHT: MEMBERS LIST & CARD LOOKUP (7 COLS) */}
          <div className="lg:col-span-7 space-y-4">
            <Card className="p-4 bg-zinc-900/80 border-zinc-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search by Card ID (BLZ-0001), Phone, or Name..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-500"
                  />
                </div>

                <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 shrink-0">
                  {[
                    { id: "all", label: `All (${memberStats.total})` },
                    { id: "active", label: `Active (${memberStats.active})` },
                    { id: "expired", label: `Expired (${memberStats.expired})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStatusFilter(f.id as any)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                        statusFilter === f.id
                          ? "bg-purple-600 text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {enrichedMembers.length === 0 ? (
                <div className="text-center py-12 bg-zinc-950/50 rounded-2xl border border-zinc-800/80">
                  <CreditCard className="h-10 w-10 text-zinc-600 mx-auto mb-2" />
                  <p className="text-sm font-bold text-zinc-300">
                    {memberSearch ? "No Matching Members Found" : "No Memberships Allotted Yet"}
                  </p>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {memberSearch
                      ? "Try searching another Card ID, phone number, or customer name."
                      : "Use the form on the left to allot a BLZ-0001 physical membership card."}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-zinc-800 overflow-hidden bg-zinc-950">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-zinc-900/90 text-zinc-400 uppercase font-mono text-[10px] border-b border-zinc-800">
                        <tr>
                          <th className="p-3">Card ID</th>
                          <th className="p-3">Customer</th>
                          <th className="p-3">Validity</th>
                          <th className="p-3">Status</th>
                          <th className="p-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60">
                        {enrichedMembers.map((row) => (
                          <tr
                            key={row.membership.id}
                            className="hover:bg-zinc-900/40 transition-colors"
                          >
                            <td className="p-3 font-mono font-black text-emerald-400 whitespace-nowrap">
                              {row.membership.member_card_id}
                            </td>
                            <td className="p-3">
                              <div className="font-bold text-white">{row.customerName}</div>
                              {row.customerPhone && (
                                <div className="text-[11px] font-mono text-zinc-400">
                                  {row.customerPhone}
                                </div>
                              )}
                            </td>
                            <td className="p-3 text-[11px] text-zinc-300 whitespace-nowrap">
                              <div className="font-semibold">
                                Till {formatMembershipDate(row.membership.expiry_date)}
                              </div>
                              <div className="text-[10px] text-zinc-500">
                                Started {formatMembershipDate(row.membership.start_date)} • ₹
                                {row.membership.fee_paid}
                              </div>
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              {row.statusInfo.isActive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>
                                    Active • Valid till{" "}
                                    {formatMembershipDate(row.membership.expiry_date)}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold">
                                  <XCircle className="h-3 w-3" />
                                  <span>Expired</span>
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleRenewMembership(row)}
                                  disabled={renewingId === row.membership.id}
                                  className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/40 text-purple-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                  title="Renew membership for 1 more cycle"
                                >
                                  <RefreshCw
                                    className={`h-3 w-3 ${
                                      renewingId === row.membership.id ? "animate-spin" : ""
                                    }`}
                                  />
                                  <span>Renew</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSendWhatsApp(
                                      row.membership,
                                      row.customerName,
                                      row.customerPhone
                                    )
                                  }
                                  className="p-1.5 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/30 border border-[#25D366]/40 text-[#25D366] cursor-pointer transition-colors"
                                  title="Send Member ID & validity on WhatsApp"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </button>

                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDeleteMembership(row.membership, row.customerName)
                                    }
                                    className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-300 cursor-pointer transition-colors"
                                    title="Delete membership record"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB B: MEMBERSHIP SETTINGS & MEMBER RATE CHART */}
      {/* ===================================================================== */}
      {activeSubTab === "settings" && (
        <div className="space-y-5">
          {/* GENERAL SETTINGS CARD */}
          <Card className="p-5 bg-zinc-900/80 border-zinc-800 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Settings className="h-4 w-4 text-purple-400" />
                  <span>Membership Fee, Duration &amp; Default Beauty Discount</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Configure default pricing and validity used when allotting or renewing cards.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleSaveSettings}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="text-xs font-bold text-zinc-300 block mb-1">
                  Membership Fee ({settings.currency_symbol})
                </label>
                <input
                  type="number"
                  min={0}
                  value={settingsForm.membership_fee}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      membership_fee: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-mono font-bold text-emerald-400 focus:outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-zinc-300 block mb-1">
                  Validity Duration (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  value={settingsForm.duration_days}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      duration_days: Number(e.target.value) || 365,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-mono font-bold text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-zinc-300 block mb-1">
                  Default Beauty Discount (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={settingsForm.default_discount_percent}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      default_discount_percent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-mono font-bold text-amber-300 focus:outline-none focus:border-purple-500"
                />
              </div>

              <Button
                type="submit"
                variant="accent"
                disabled={isSavingSettings}
                className="h-9 font-bold text-xs gap-2 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                <span>{isSavingSettings ? "Saving..." : "Save Settings"}</span>
              </Button>
            </form>
          </Card>

          {/* MEMBER SERVICE RATE CHART */}
          <Card className="p-5 bg-zinc-900/80 border-zinc-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-3">
              <div>
                <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Tag className="h-4 w-4 text-amber-400" />
                  <span>Member Service Rate Chart (Reference for Counter)</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Reference rate chart for staff &amp; reception (POS discounts are still applied manually).
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSeedDefaultRules}
                  className="text-xs border-zinc-700 text-zinc-300 hover:bg-zinc-800 gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Seed Defaults (Cut/Shave/Facial/Clean up/De-tan)</span>
                </Button>
              </div>
            </div>

            {/* ADD SERVICE TO RATE CHART */}
            <form
              onSubmit={handleAddRule}
              className="p-3.5 rounded-2xl bg-zinc-950/80 border border-zinc-800 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-5">
                <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                  Add Service to Rate Chart
                </label>
                <select
                  value={newRuleServiceId}
                  onChange={(e) => setNewRuleServiceId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white focus:outline-none"
                >
                  {availableServicesToAdd.length === 0 ? (
                    <option value="">All active services already in rate chart</option>
                  ) : (
                    availableServicesToAdd.map((svc) => (
                      <option key={svc.id} value={svc.id}>
                        {svc.name} (Normal: {formatCurrency(svc.price, settings.currency_symbol)})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="text-[11px] font-bold text-zinc-300 block mb-1">Rule Type</label>
                <select
                  value={newRuleType}
                  onChange={(e) => {
                    const nextType = e.target.value as MembershipRuleType;
                    setNewRuleType(nextType);
                    if (nextType === "percentage_off") {
                      setNewRuleValue(String(settingsForm.default_discount_percent ?? 5));
                    } else {
                      const svc = serviceMap.get(newRuleServiceId);
                      setNewRuleValue(String(svc?.price || 160));
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white focus:outline-none"
                >
                  <option value="percentage_off">Percentage Off (%)</option>
                  <option value="fixed_price">Fixed Member Price (₹)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="text-[11px] font-bold text-zinc-300 block mb-1">
                  {newRuleType === "fixed_price" ? "Member Price (₹)" : "Discount (%)"}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={newRuleValue}
                  onChange={(e) => setNewRuleValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-mono font-bold text-amber-300 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  variant="accent"
                  disabled={!newRuleServiceId}
                  className="w-full h-9 text-xs font-bold gap-1.5 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Rule</span>
                </Button>
              </div>
            </form>

            {/* SEARCH RULES */}
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                type="text"
                value={ruleSearch}
                onChange={(e) => setRuleSearch(e.target.value)}
                placeholder="Filter rate chart services..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-purple-500"
              />
            </div>

            {/* RATE CHART TABLE */}
            <div className="rounded-2xl border border-zinc-800 overflow-hidden bg-zinc-950">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-900/90 text-zinc-400 uppercase font-mono text-[10px] border-b border-zinc-800">
                    <tr>
                      <th className="p-3">Service</th>
                      <th className="p-3 text-right">Normal Price</th>
                      <th className="p-3">Rule Type</th>
                      <th className="p-3">Value</th>
                      <th className="p-3 text-right">Member Rate</th>
                      <th className="p-3 text-center">Status</th>
                      <th className="p-3 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {filteredRules.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-6 text-center text-zinc-500 text-xs">
                          No rate chart rules configured. Click &quot;Seed Defaults&quot; or add a service above.
                        </td>
                      </tr>
                    ) : (
                      filteredRules.map(({ rule, service }) => {
                        const normalPrice = service?.price || 0;
                        const memberRate = calculateMemberRatePreview(normalPrice, rule);
                        return (
                          <tr key={rule.service_id} className="hover:bg-zinc-900/40">
                            <td className="p-3 font-bold text-white">
                              {service?.name || rule.service_id}
                            </td>
                            <td className="p-3 text-right font-mono text-zinc-400">
                              {formatCurrency(normalPrice, settings.currency_symbol)}
                            </td>
                            <td className="p-3">
                              <select
                                value={rule.rule_type}
                                onChange={(e) =>
                                  saveMembershipRule({
                                    ...rule,
                                    rule_type: e.target.value as MembershipRuleType,
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-200 focus:outline-none"
                              >
                                <option value="fixed_price">Fixed Price (₹)</option>
                                <option value="percentage_off">% Off</option>
                              </select>
                            </td>
                            <td className="p-3">
                              <input
                                type="number"
                                min={0}
                                step="0.5"
                                value={rule.rule_value}
                                onChange={(e) =>
                                  saveMembershipRule({
                                    ...rule,
                                    rule_value: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-20 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-mono font-bold text-amber-300 focus:outline-none focus:border-purple-500"
                              />
                            </td>
                            <td className="p-3 text-right font-mono font-black text-emerald-400">
                              {formatCurrency(memberRate, settings.currency_symbol)}
                            </td>
                            <td className="p-3 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  saveMembershipRule({
                                    ...rule,
                                    is_active: !rule.is_active,
                                  })
                                }
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                                  rule.is_active
                                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                    : "bg-zinc-800 text-zinc-400 border-zinc-700"
                                }`}
                              >
                                {rule.is_active ? "Active" : "Paused"}
                              </button>
                            </td>
                            <td className="p-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  deleteMembershipRule(rule.service_id);
                                  showToast("Removed rule from Member Rate Chart");
                                }}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/30 cursor-pointer"
                                title="Remove from rate chart"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
