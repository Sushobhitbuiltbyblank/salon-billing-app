"use client";

import React, { useState, useMemo, useRef } from "react";
import { Customer, Invoice, SalonSettings } from "@/types";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  AudienceFilterCriteria,
  AudienceSortOption,
  DEFAULT_AUDIENCE_FILTERS,
  EnrichedWhatsAppCustomer,
  ServiceTagFilter,
  VisitSegment,
  buildAudienceProfiles,
  filterAndSortAudience,
  getCustomerDeliveryStatus,
} from "@/lib/whatsappAudience";
import type {
  WhatsAppDispatchMap,
  WhatsAppDispatchRecord,
  WhatsAppDispatchStatus,
} from "@/lib/whatsappDispatchTypes";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Filter,
  ArrowUpDown,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Users,
  Sparkles,
  Image as ImageIcon,
  Plus,
  Trash2,
  RotateCcw,
  Settings2,
  StopCircle,
  Search,
  ShieldCheck,
} from "lucide-react";

export interface ProductionConfigProps {
  provider: "mock" | "meta" | "custom_webhook";
  apiToken: string;
  phoneNumberId: string;
  wabaId?: string;
  apiUrl: string;
}

export interface ProductionTemplateItem {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  components?: Array<{
    type: string;
    format?: string;
    text?: string;
  }>;
}

interface BatchItemResult {
  status: "sending" | "success" | "error";
  detail?: string;
  messageId?: string;
}

interface WhatsAppProductionCampaignProps {
  customers: Customer[];
  invoices: Invoice[];
  settings: SalonSettings;
  config: ProductionConfigProps;
  metaTemplates: ProductionTemplateItem[];
  isFetchingTemplates: boolean;
  templatesError?: {
    error: string;
    hint?: string;
    requiresWabaId?: boolean;
  } | null;
  dispatchMap: WhatsAppDispatchMap;
  onPersistDispatch: (rec: Omit<WhatsAppDispatchRecord, "attempts" | "updatedAt">) => void | Promise<void>;
  onResetDispatch: (phones?: string[]) => void | Promise<void>;
  onFetchMetaTemplates: (overrideWabaId?: string) => void;
  onUpdateConfig: (cfg: ProductionConfigProps) => void;
  onOpenConfig: () => void;
  onAddLog: (entry: any) => void;
  onRefreshWebhooks: () => void;
}

export function WhatsAppProductionCampaign({
  customers,
  invoices,
  settings,
  config,
  metaTemplates,
  isFetchingTemplates,
  templatesError,
  dispatchMap,
  onPersistDispatch,
  onResetDispatch,
  onFetchMetaTemplates,
  onUpdateConfig,
  onOpenConfig,
  onAddLog,
  onRefreshWebhooks,
}: WhatsAppProductionCampaignProps) {
  // Filters & Sorting
  const [filters, setFilters] = useState<AudienceFilterCriteria>(DEFAULT_AUDIENCE_FILTERS);
  const [sortBy, setSortBy] = useState<AudienceSortOption>("value_desc");

  // Selection & Dispatch Status per Customer ID
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchResults, setBatchResults] = useState<Record<string, BatchItemResult>>({});
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchProgress, setDispatchProgress] = useState({ done: 0, total: 0, ok: 0, fail: 0 });
  const [lastBatchError, setLastBatchError] = useState<{
    customerName: string;
    phone: string;
    error: string;
    hint?: string;
    details?: any;
  } | null>(null);
  const abortRef = useRef(false);

  // Campaign Message Composer State
  const [sendMode, setSendMode] = useState<"template" | "text">("template");
  const [templateName, setTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("en");
  const [templateHeaderType, setTemplateHeaderType] = useState<"none" | "image" | "video" | "document">("none");
  const [templateHeaderMediaUrl, setTemplateHeaderMediaUrl] = useState("");
  const [templateVariables, setTemplateVariables] = useState<string[]>([]);
  const [customTextMessage, setCustomTextMessage] = useState(
    "✨ *Exclusive Offer from {{salon_name}}* ✨\n\nHi {{name}}, enjoy a special pampering treat on your next visit to Belezia Salon Laxmi Nagar! Book your slot today."
  );

  // Build Enriched Profiles + Filtered/Sorted Audience
  const allProfiles = useMemo(
    () => buildAudienceProfiles(customers, invoices),
    [customers, invoices]
  );

  const filteredAudience = useMemo(
    () => filterAndSortAudience(allProfiles, filters, sortBy, Date.now(), dispatchMap),
    [allProfiles, filters, sortBy, dispatchMap]
  );

  // Persisted Delivery Summary Counters across all WhatsApp-reachable customers
  const persistedCounts = useMemo(() => {
    let sent = 0;
    let failed = 0;
    let notSent = 0;
    for (const p of allProfiles) {
      const st = getCustomerDeliveryStatus(p.phone, dispatchMap);
      if (st === "sent") sent++;
      else if (st === "failed") failed++;
      else notSent++;
    }
    return { sent, failed, notSent };
  }, [allProfiles, dispatchMap]);

  const selectedCustomers = useMemo(
    () => filteredAudience.filter((c) => selectedIds.has(c.id)),
    [filteredAudience, selectedIds]
  );

  // Active Filter Count
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.minBillAmount) count++;
    if (filters.minCustomerValue) count++;
    if (filters.visitSegments.length > 0) count++;
    if (filters.serviceTags.length > 0) count++;
    if (filters.deliveryStatuses.length > 0) count++;
    if (filters.customServiceQuery.trim()) count++;
    if (filters.recentDaysOnly) count++;
    if (filters.searchQuery.trim()) count++;
    return count;
  }, [filters]);

  // Toggle helpers for multi-select chips
  const toggleDeliveryStatus = (status: WhatsAppDispatchStatus) => {
    setFilters((prev) => ({
      ...prev,
      deliveryStatuses: prev.deliveryStatuses.includes(status)
        ? prev.deliveryStatuses.filter((s) => s !== status)
        : [...prev.deliveryStatuses, status],
    }));
  };
  const toggleVisitSegment = (seg: VisitSegment) => {
    setFilters((prev) => ({
      ...prev,
      visitSegments: prev.visitSegments.includes(seg)
        ? prev.visitSegments.filter((s) => s !== seg)
        : [...prev.visitSegments, seg],
    }));
  };

  const toggleServiceTag = (tag: ServiceTagFilter) => {
    setFilters((prev) => ({
      ...prev,
      serviceTags: prev.serviceTags.includes(tag)
        ? prev.serviceTags.filter((t) => t !== tag)
        : [...prev.serviceTags, tag],
    }));
  };

  const toggleSelectCustomer = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredAudience.map((c) => c.id)));
  };

  const selectTopN = (n: number) => {
    setSelectedIds(new Set(filteredAudience.slice(0, n).map((c) => c.id)));
  };

  const selectAllByPersistedStatus = (target: WhatsAppDispatchStatus) => {
    const matched = filteredAudience.filter(
      (c) => getCustomerDeliveryStatus(c.phone, dispatchMap) === target
    );
    setSelectedIds(new Set(matched.map((c) => c.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const applyFetchedTemplate = (tpl: ProductionTemplateItem) => {
    setTemplateName(tpl.name);
    setTemplateLanguage(tpl.language || "en");

    const headerComp = (tpl.components || []).find(
      (c) => String(c.type || "").toUpperCase() === "HEADER"
    );
    const fmt = String(headerComp?.format || "").toUpperCase();
    if (fmt === "IMAGE" || fmt === "VIDEO" || fmt === "DOCUMENT") {
      setTemplateHeaderType(fmt.toLowerCase() as "image" | "video" | "document");
      if (tpl.name === "kanpeki_day" && fmt === "IMAGE") {
        setTemplateHeaderMediaUrl(
          "https://belezia-salon-billing-app.vercel.app/images/kanpeki-day.jpg"
        );
      }
    } else {
      setTemplateHeaderType("none");
    }

    const bodyComp = (tpl.components || []).find(
      (c) => String(c.type || "").toUpperCase() === "BODY"
    );
    const matches = Array.from((bodyComp?.text || "").matchAll(/\{\{(\d+)\}\}/g)).map(
      (m) => Number(m[1])
    );
    const maxParam = matches.length > 0 ? Math.max(...matches) : 0;
    setTemplateVariables(
      maxParam === 0
        ? []
        : Array.from({ length: maxParam }, (_, i) => (i === 0 ? "{{name}}" : ""))
    );
  };

  const buildPayloadForCustomer = (cust: EnrichedWhatsAppCustomer) => {
    const salonName = settings.salon_name || "Belezia Salon";
    const resolveTokens = (txt: string) =>
      txt
        .replace(/{{name}}/g, cust.name || "Customer")
        .replace(/{{salon_name}}/g, salonName)
        .replace(/{{phone}}/g, cust.phone)
        .replace(/{{date}}/g, new Date().toLocaleDateString("en-IN"));

    if (sendMode === "template") {
      const components: any[] = [];
      if (templateHeaderType !== "none" && templateHeaderMediaUrl.trim()) {
        components.push({
          type: "header",
          parameters: [
            {
              type: templateHeaderType,
              [templateHeaderType]: { link: templateHeaderMediaUrl.trim() },
            },
          ],
        });
      }
      const cleanVars = templateVariables.map((v) => v.trim()).filter(Boolean);
      if (cleanVars.length > 0) {
        components.push({
          type: "body",
          parameters: cleanVars.map((val) => ({
            type: "text",
            text: resolveTokens(val),
          })),
        });
      }

      return {
        phone: cust.phone,
        customerName: cust.name,
        provider: config.provider,
        templateName: templateName.trim(),
        templateLanguage: templateLanguage.trim() || "en",
        ...(components.length > 0 ? { templateComponents: components } : {}),
        message: `[Broadcast Template: ${templateName.trim()} (${templateLanguage})]`,
        config: {
          apiToken: config.apiToken,
          phoneNumberId: config.phoneNumberId,
          apiUrl: config.apiUrl,
        },
      };
    }

    return {
      phone: cust.phone,
      customerName: cust.name,
      provider: config.provider,
      message: resolveTokens(customTextMessage),
      config: {
        apiToken: config.apiToken,
        phoneNumberId: config.phoneNumberId,
        apiUrl: config.apiUrl,
      },
    };
  };

  // Batch Campaign Dispatch Loop (Controlled sequential pacing)
  const handleStartBroadcast = async () => {
    if (selectedCustomers.length === 0) {
      alert("Please select at least 1 customer from the filtered list.");
      return;
    }
    if (sendMode === "template" && !templateName.trim()) {
      alert("Please select or enter an approved Meta Template name.");
      return;
    }
    if (
      sendMode === "template" &&
      templateHeaderType !== "none" &&
      !/^https?:\/\/.+/i.test(templateHeaderMediaUrl.trim())
    ) {
      alert(`Please enter a valid public https:// ${templateHeaderType} URL for the header.`);
      return;
    }
    if (sendMode === "text" && !customTextMessage.trim()) {
      alert("Please enter message content.");
      return;
    }

    const modeLabel =
      config.provider === "meta"
        ? "LIVE Meta WhatsApp Cloud API"
        : config.provider === "custom_webhook"
        ? "Custom Webhook"
        : "Sandbox Simulator (Dry Run)";

    if (
      config.provider !== "mock" &&
      !confirm(
        `Dispatch WhatsApp messages via ${modeLabel} to ${selectedCustomers.length} selected customer(s)?`
      )
    ) {
      return;
    }

    abortRef.current = false;
    setIsDispatching(true);
    setBatchResults({});
    setLastBatchError(null);
    setDispatchProgress({ done: 0, total: selectedCustomers.length, ok: 0, fail: 0 });

    let okCount = 0;
    let failCount = 0;

    for (let i = 0; i < selectedCustomers.length; i++) {
      if (abortRef.current) break;

      const cust = selectedCustomers[i];
      setBatchResults((prev) => ({
        ...prev,
        [cust.id]: { status: "sending" },
      }));

      const payload = buildPayloadForCustomer(cust);

      try {
        const res = await fetch("/api/whatsapp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();

        if (res.ok && data.success) {
          okCount++;
          setBatchResults((prev) => ({
            ...prev,
            [cust.id]: {
              status: "success",
              messageId: data.messageId,
              detail:
                config.provider === "meta" ? "Accepted by Meta" : "Dispatched",
            },
          }));
          onAddLog({
            id: `log-${Date.now()}-${i}`,
            timestamp: new Date().toISOString(),
            phone: cust.phone,
            customerName: cust.name,
            message: payload.message,
            provider: config.provider,
            mode: config.provider === "mock" ? "sandbox" : "live",
            status: "success",
            durationMs: data.durationMs,
            messageId: data.messageId,
            responsePayload: data.responsePayload,
            clickToChatUrl: data.clickToChatUrl,
          });
          onPersistDispatch({
            phone: cust.phone,
            customerId: cust.id,
            customerName: cust.name,
            status: "sent",
            templateName: sendMode === "template" ? templateName.trim() : "Free-Form Text",
            provider: config.provider,
            messageId: data.messageId,
            deliveryState: config.provider === "meta" ? "accepted" : "sent",
          });
        } else {
          failCount++;
          const errText = data.error || `HTTP ${res.status}`;
          setBatchResults((prev) => ({
            ...prev,
            [cust.id]: { status: "error", detail: errText },
          }));
          setLastBatchError({
            customerName: cust.name,
            phone: cust.phone,
            error: errText,
            hint: data.hint,
            details: data.details || data,
          });
          onAddLog({
            id: `log-${Date.now()}-${i}`,
            timestamp: new Date().toISOString(),
            phone: cust.phone,
            customerName: cust.name,
            message: payload.message,
            provider: config.provider,
            mode: config.provider === "mock" ? "sandbox" : "live",
            status: "error",
            error: errText,
            responsePayload: data.details || data,
            clickToChatUrl: data.clickToChatUrl,
          });
          onPersistDispatch({
            phone: cust.phone,
            customerId: cust.id,
            customerName: cust.name,
            status: "failed",
            templateName: sendMode === "template" ? templateName.trim() : "Free-Form Text",
            provider: config.provider,
            error: errText,
            deliveryState: "failed",
          });
        }
      } catch (err: any) {
        failCount++;
        const netErr = err?.message || "Network error";
        setBatchResults((prev) => ({
          ...prev,
          [cust.id]: {
            status: "error",
            detail: netErr,
          },
        }));
        setLastBatchError({
          customerName: cust.name,
          phone: cust.phone,
          error: netErr,
        });
        onPersistDispatch({
          phone: cust.phone,
          customerId: cust.id,
          customerName: cust.name,
          status: "failed",
          templateName: sendMode === "template" ? templateName.trim() : "Free-Form Text",
          provider: config.provider,
          error: netErr,
          deliveryState: "failed",
        });
      }

      setDispatchProgress({
        done: i + 1,
        total: selectedCustomers.length,
        ok: okCount,
        fail: failCount,
      });

      // Gentle 250ms pacing between API calls to respect Meta rate limits
      if (i < selectedCustomers.length - 1 && !abortRef.current) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }

    setIsDispatching(false);

    if (config.provider === "meta") {
      setTimeout(() => onRefreshWebhooks(), 3500);
    }
  };

  return (
    <div className="space-y-6">
      {/* =========================================================================
          FILTER & SORT CONTROL PANEL
          ========================================================================= */}
      <Card className="bg-zinc-900/90 border-zinc-800 p-4 sm:p-5 rounded-2xl shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-purple-400" />
            <div>
              <h2 className="text-sm font-bold text-white">
                Production Audience Filter &amp; Segmentation
              </h2>
              <p className="text-[11px] text-zinc-400">
                Combine multiple filters simultaneously (Bill Amount, Customer Value, Facial History, Frequent vs New Visits).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeFilterCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFilters(DEFAULT_AUDIENCE_FILTERS)}
                className="border-zinc-700 text-zinc-300 hover:text-white text-xs h-8 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3 mr-1" />
                Reset ({activeFilterCount})
              </Button>
            )}
            <Badge className="bg-purple-600/20 text-purple-300 border-purple-500/30 font-mono text-xs px-2.5 py-1">
              {filteredAudience.length} / {allProfiles.length} Customers
            </Badge>
          </div>
        </div>

        {/* MULTI-FILTER GRID */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          {/* 1. SINGLE BILL THRESHOLD */}
          <div className="space-y-2 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80">
            <label className="text-[11px] font-bold text-zinc-300 block">
              Single Bill Amount (₹)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Any", val: null },
                { label: "₹400+", val: 400 },
                { label: "₹1,000+", val: 1000 },
                { label: "₹1,500+", val: 1500 },
              ].map((opt) => (
                <button
                  key={String(opt.val)}
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, minBillAmount: opt.val }))}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                    filters.minBillAmount === opt.val
                      ? "bg-purple-600 text-white border-purple-500"
                      : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={0}
              value={filters.minBillAmount ?? ""}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  minBillAmount: e.target.value ? Number(e.target.value) : null,
                }))
              }
              placeholder="Custom min bill ₹..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
            />
          </div>

          {/* 2. CUSTOMER LIFETIME VALUE */}
          <div className="space-y-2 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80">
            <label className="text-[11px] font-bold text-zinc-300 block">
              Customer Total Value (₹)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Any", val: null },
                { label: "₹1,000+", val: 1000 },
                { label: "₹2,500+", val: 2500 },
                { label: "₹5,000+", val: 5000 },
              ].map((opt) => (
                <button
                  key={String(opt.val)}
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, minCustomerValue: opt.val }))}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                    filters.minCustomerValue === opt.val
                      ? "bg-amber-600 text-white border-amber-500"
                      : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={0}
              value={filters.minCustomerValue ?? ""}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  minCustomerValue: e.target.value ? Number(e.target.value) : null,
                }))
              }
              placeholder="Custom min value ₹..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
            />
          </div>

          {/* 3. PREVIOUS SERVICES (MULTI-SELECT) */}
          <div className="space-y-2 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80">
            <label className="text-[11px] font-bold text-zinc-300 block">
              Previous Service History (Multi)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "facial", label: "Facial" },
                  { id: "kanpeki", label: "Kanpeki" },
                  { id: "detan", label: "Detan" },
                  { id: "hair_spa", label: "Hair Spa" },
                  { id: "haircut", label: "Haircut" },
                ] as const
              ).map((svc) => {
                const active = filters.serviceTags.includes(svc.id);
                return (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => toggleServiceTag(svc.id)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-emerald-600 text-white border-emerald-500"
                        : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white"
                    }`}
                  >
                    {active ? "✓ " : ""}
                    {svc.label}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={filters.customServiceQuery}
              onChange={(e) =>
                setFilters((f) => ({ ...f, customServiceQuery: e.target.value }))
              }
              placeholder="Or type any service name..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-[11px] text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
            />
          </div>

          {/* 4. VISIT FREQUENCY & CUSTOMER TYPE (MULTI-SELECT) */}
          <div className="space-y-2 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80">
            <label className="text-[11px] font-bold text-zinc-300 block">
              Visit Frequency &amp; Customer Type
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "frequent", label: "Frequent (>1 Visit)" },
                  { id: "new", label: "New (≤1 Visit)" },
                  { id: "vip", label: "VIP (5+ Visits)" },
                ] as const
              ).map((seg) => {
                const active = filters.visitSegments.includes(seg.id);
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => toggleVisitSegment(seg.id)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-blue-600 text-white border-blue-500"
                        : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white"
                    }`}
                  >
                    {active ? "✓ " : ""}
                    {seg.label}
                  </button>
                );
              })}
            </div>
            <select
              value={filters.recentDaysOnly ?? ""}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  recentDaysOnly: e.target.value ? Number(e.target.value) : null,
                }))
              }
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-purple-500 cursor-pointer"
            >
              <option value="">Any Visit Timeframe</option>
              <option value="30">Visited in Last 30 Days</option>
              <option value="60">Visited in Last 60 Days</option>
              <option value="90">Visited in Last 90 Days</option>
            </select>
          </div>
        </div>

        {/* PERSISTED MESSAGE DELIVERY FILTER BAR (SENT / FAILED / NOT SENT) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950/80 border border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-zinc-300 mr-1">
              Campaign Status (Persisted):
            </span>
            {(
              [
                {
                  id: "not_sent" as const,
                  label: `Not Sent (${persistedCounts.notSent})`,
                  activeClass: "bg-zinc-700 text-white border-zinc-500",
                  idleClass: "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white",
                },
                {
                  id: "sent" as const,
                  label: `Sent (${persistedCounts.sent})`,
                  activeClass: "bg-emerald-600 text-white border-emerald-500",
                  idleClass: "bg-emerald-950/30 text-emerald-300 border-emerald-500/30 hover:bg-emerald-900/40",
                },
                {
                  id: "failed" as const,
                  label: `Failed (${persistedCounts.failed})`,
                  activeClass: "bg-rose-600 text-white border-rose-500",
                  idleClass: "bg-rose-950/30 text-rose-300 border-rose-500/30 hover:bg-rose-900/40",
                },
              ]
            ).map((pill) => {
              const active = filters.deliveryStatuses.includes(pill.id);
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => toggleDeliveryStatus(pill.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                    active ? pill.activeClass : pill.idleClass
                  }`}
                >
                  {active ? "✓ " : ""}
                  {pill.label}
                </button>
              );
            })}
          </div>

          {(persistedCounts.sent > 0 || persistedCounts.failed > 0) && (
            <button
              type="button"
              onClick={() => {
                if (
                  confirm(
                    "Reset all persisted Sent & Failed markers so all customers return to 'Not Sent'?"
                  )
                ) {
                  onResetDispatch();
                }
              }}
              className="text-[11px] text-zinc-400 hover:text-rose-400 font-semibold underline underline-offset-4 cursor-pointer self-start sm:self-auto"
            >
              Reset All Sent/Failed History
            </button>
          )}
        </div>

        {/* SEARCH + SORT TOOLBAR */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={filters.searchQuery}
              onChange={(e) =>
                setFilters((f) => ({ ...f, searchQuery: e.target.value }))
              }
              placeholder="Filter matching list by customer name or phone..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
            />
          </div>

          <div className="flex items-center gap-2">
            <ArrowUpDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
            <span className="text-xs text-zinc-400 shrink-0">Sort by:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as AudienceSortOption)}
              className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 cursor-pointer"
            >
              <option value="value_desc">Customer Value (Highest First)</option>
              <option value="bill_desc">Single Bill Amount (Highest First)</option>
              <option value="visits_desc">Visit Frequency (Most Visits First)</option>
              <option value="recent_desc">Last Visit (Newest First)</option>
              <option value="recent_asc">Last Visit (Oldest First)</option>
              <option value="name_asc">Name (A → Z)</option>
            </select>
          </div>
        </div>
      </Card>

      {/* =========================================================================
          MAIN SPLIT: FILTERED AUDIENCE TABLE (LEFT 7 COLS) + CAMPAIGN COMPOSER (RIGHT 5 COLS)
          ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT: FILTERED AUDIENCE LIST */}
        <Card className="lg:col-span-7 bg-zinc-900/90 border-zinc-800 p-4 sm:p-5 rounded-2xl shadow-xl space-y-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">
                Matching Customers ({filteredAudience.length})
              </h3>
              <span className="text-xs font-mono text-purple-300">
                • {selectedCustomers.length} Selected
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={selectAllFiltered}
                disabled={filteredAudience.length === 0 || isDispatching}
                className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-purple-300 text-[11px] font-bold cursor-pointer disabled:opacity-40"
              >
                Select All ({filteredAudience.length})
              </button>
              <button
                type="button"
                onClick={() => selectAllByPersistedStatus("not_sent")}
                disabled={filteredAudience.length === 0 || isDispatching}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                title="Select only filtered customers who have not been sent a message yet"
              >
                Only Not Sent
              </button>
              {persistedCounts.failed > 0 && (
                <button
                  type="button"
                  onClick={() => selectAllByPersistedStatus("failed")}
                  disabled={filteredAudience.length === 0 || isDispatching}
                  className="px-2.5 py-1 rounded-lg bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/30 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                  title="Select failed customers to retry"
                >
                  Retry Failed
                </button>
              )}
              <button
                type="button"
                onClick={() => selectTopN(10)}
                disabled={filteredAudience.length === 0 || isDispatching}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
              >
                Top 10
              </button>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  disabled={isDispatching}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:text-rose-400 text-zinc-400 text-[11px] font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {filteredAudience.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500 bg-zinc-950/50 rounded-xl border border-zinc-800">
              No customers match your active filters. Try clearing one or more filters above.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto border border-zinc-800/80 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-zinc-950 border-b border-zinc-800 z-10">
                  <tr className="text-[10px] text-zinc-500 uppercase tracking-wider">
                    <th className="py-2.5 px-3 w-8">
                      <input
                        type="checkbox"
                        checked={
                          filteredAudience.length > 0 &&
                          filteredAudience.every((c) => selectedIds.has(c.id))
                        }
                        onChange={(e) =>
                          e.target.checked ? selectAllFiltered() : clearSelection()
                        }
                        disabled={isDispatching}
                        className="accent-purple-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-2">Customer</th>
                    <th className="py-2.5 px-2">Segment</th>
                    <th className="py-2.5 px-2">Max Bill</th>
                    <th className="py-2.5 px-2">Total Value</th>
                    <th className="py-2.5 px-2">History</th>
                    <th className="py-2.5 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {filteredAudience.map((cust) => {
                    const isChecked = selectedIds.has(cust.id);
                    const resState = batchResults[cust.id];
                    return (
                      <tr
                        key={cust.id}
                        onClick={() => !isDispatching && toggleSelectCustomer(cust.id)}
                        className={`transition-colors cursor-pointer ${
                          isChecked ? "bg-purple-950/25" : "hover:bg-zinc-800/30"
                        }`}
                      >
                        <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={isDispatching}
                            onChange={() => toggleSelectCustomer(cust.id)}
                            className="accent-purple-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-bold text-white">{cust.name}</div>
                          <div className="font-mono text-[10px] text-zinc-400">
                            +91 {cust.phone}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <div className="flex flex-col gap-1">
                            <span
                              className={`inline-flex items-center w-fit px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                cust.isFrequentCustomer
                                  ? "bg-blue-500/15 text-blue-300 border border-blue-500/30"
                                  : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                              }`}
                            >
                              {cust.isFrequentCustomer
                                ? `Frequent (${cust.visitCount})`
                                : `New (${cust.visitCount || 1})`}
                            </span>
                            {cust.lastVisitDate && (
                              <span className="text-[10px] text-zinc-500">
                                {formatDate(cust.lastVisitDate)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-zinc-300 whitespace-nowrap">
                          {formatCurrency(cust.maxBillAmount, settings.currency_symbol)}
                        </td>
                        <td className="py-2.5 px-2 font-mono font-bold text-amber-300 whitespace-nowrap">
                          {formatCurrency(cust.totalSpent, settings.currency_symbol)}
                        </td>
                        <td className="py-2.5 px-2 max-w-[160px]">
                          <div className="flex flex-wrap gap-1">
                            {cust.didFacial && (
                              <span className="px-1.5 py-0.5 rounded bg-pink-500/15 text-pink-300 border border-pink-500/30 text-[9px] font-bold">
                                Facial
                              </span>
                            )}
                            {cust.servicesDone.slice(0, 2).map((svc, idx) => (
                              <span
                                key={idx}
                                className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[9px] truncate max-w-[110px]"
                              >
                                {svc}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {resState?.status === "sending" ? (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 font-bold">
                              <RefreshCw className="h-3 w-3 animate-spin" />
                              Sending
                            </span>
                          ) : (() => {
                            const persisted = dispatchMap[cust.phone];
                            if (!persisted) {
                              return (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-800/80 text-zinc-400 border border-zinc-700/60">
                                  {isChecked ? "Queued" : "Not Sent"}
                                </span>
                              );
                            }
                            if (persisted.status === "sent") {
                              return (
                                <div className="inline-flex flex-col items-end gap-0.5">
                                  <div className="inline-flex items-center gap-1">
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                      title={`Sent ${persisted.templateName || ""} (${persisted.deliveryState || "sent"}) on ${new Date(persisted.updatedAt).toLocaleString()}`}
                                    >
                                      <CheckCircle2 className="h-3 w-3" />
                                      Sent{persisted.deliveryState === "delivered" ? " ✓✓" : ""}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onResetDispatch([cust.phone])}
                                      title="Reset to Not Sent"
                                      className="text-[9px] text-zinc-500 hover:text-zinc-300 px-1 cursor-pointer"
                                    >
                                      ↺
                                    </button>
                                  </div>
                                  <span className="text-[9px] text-zinc-500 font-mono truncate max-w-[115px]">
                                    {persisted.templateName || "Sent"}
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <div className="inline-flex flex-col items-end gap-0.5">
                                <div className="inline-flex items-center gap-1">
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30"
                                    title={persisted.error || "Send failed"}
                                  >
                                    <AlertCircle className="h-3 w-3" />
                                    Failed
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onResetDispatch([cust.phone])}
                                    title="Reset to Not Sent"
                                    className="text-[9px] text-zinc-500 hover:text-zinc-300 px-1 cursor-pointer"
                                  >
                                    ↺
                                  </button>
                                </div>
                                {persisted.error && (
                                  <span
                                    className="text-[9px] text-rose-400/90 truncate max-w-[125px]"
                                    title={persisted.error}
                                  >
                                    {persisted.error}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* RIGHT: CAMPAIGN MESSAGE COMPOSER & API BATCH DISPATCH */}
        <Card className="lg:col-span-5 bg-zinc-900/90 border-zinc-800 p-4 sm:p-5 rounded-2xl shadow-xl space-y-4 h-fit">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-white">
                Send WhatsApp via API
              </h3>
              <p className="text-[11px] text-zinc-400">
                Gateway:{" "}
                <span className="font-bold text-purple-300 uppercase">
                  {config.provider === "mock" ? "Sandbox Simulator" : config.provider}
                </span>
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenConfig}
              className="border-zinc-700 text-zinc-300 hover:text-white text-[11px] h-7 cursor-pointer"
            >
              <Settings2 className="h-3 w-3 mr-1" />
              Provider
            </Button>
          </div>

          {/* MODE PICKER */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
            <button
              type="button"
              onClick={() => setSendMode("template")}
              className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                sendMode === "template"
                  ? "bg-purple-600 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Approved Meta Template
            </button>
            <button
              type="button"
              onClick={() => setSendMode("text")}
              className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                sendMode === "text"
                  ? "bg-purple-600 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Custom / Free-Form Text
            </button>
          </div>

          {sendMode === "template" ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-zinc-300">
                  Select Meta Approved Template
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isFetchingTemplates}
                  onClick={() => onFetchMetaTemplates()}
                  className="border-purple-500/40 bg-purple-950/30 hover:bg-purple-900/40 text-purple-200 text-[10px] font-bold h-7 cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 mr-1 ${isFetchingTemplates ? "animate-spin" : ""}`} />
                  Fetch Meta Templates
                </Button>
              </div>

              {templatesError && (
                <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-200 text-[11px] space-y-1.5">
                  <p className="font-bold">{templatesError.error}</p>
                  {templatesError.hint && (
                    <p className="text-[10px] text-rose-300">{templatesError.hint}</p>
                  )}
                  {templatesError.requiresWabaId && (
                    <div className="flex items-center gap-1.5 pt-1">
                      <input
                        type="text"
                        value={config.wabaId || ""}
                        onChange={(e) => onUpdateConfig({ ...config, wabaId: e.target.value })}
                        placeholder="Paste WABA ID..."
                        className="flex-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[10px] font-mono text-white"
                      />
                      <button
                        type="button"
                        onClick={() => onFetchMetaTemplates(config.wabaId)}
                        className="px-2 py-1 rounded bg-purple-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Load
                      </button>
                    </div>
                  )}
                </div>
              )}

              {metaTemplates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-zinc-950 border border-zinc-800">
                  {metaTemplates
                    .filter((t) => String(t.status).toUpperCase() === "APPROVED")
                    .map((tpl) => (
                      <button
                        key={tpl.id || `${tpl.name}-${tpl.language}`}
                        type="button"
                        onClick={() => applyFetchedTemplate(tpl)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-all cursor-pointer ${
                          templateName === tpl.name && templateLanguage === tpl.language
                            ? "bg-purple-600 text-white border-purple-500 font-bold"
                            : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-purple-500/50"
                        }`}
                      >
                        {tpl.name} ({tpl.language})
                      </button>
                    ))}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-[10px] font-bold text-zinc-400 block mb-1">
                    Template Name *
                  </label>
                  <input
                    type="text"
                    value={templateName}
                    onChange={(e) => {
                      const val = e.target.value.toLowerCase().trim();
                      setTemplateName(val);
                      if (val === "kanpeki_day") {
                        setTemplateLanguage("en");
                        setTemplateHeaderType("image");
                        setTemplateHeaderMediaUrl(
                          "https://belezia-salon-billing-app.vercel.app/images/kanpeki-day.jpg"
                        );
                        setTemplateVariables([]);
                      }
                    }}
                    placeholder="e.g. kanpeki_day"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-1">
                    Language *
                  </label>
                  <input
                    type="text"
                    value={templateLanguage}
                    onChange={(e) => setTemplateLanguage(e.target.value.trim())}
                    placeholder="en"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setTemplateName("kanpeki_day");
                  setTemplateLanguage("en");
                  setTemplateHeaderType("image");
                  setTemplateHeaderMediaUrl(
                    "https://belezia-salon-billing-app.vercel.app/images/kanpeki-day.jpg"
                  );
                  setTemplateVariables([]);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-600/20 hover:bg-purple-600/40 text-purple-300 border border-purple-500/40 text-[10px] font-mono font-bold cursor-pointer"
              >
                <Sparkles className="h-2.5 w-2.5 text-amber-300" />
                <span>Quick Fill: kanpeki_day (w/ Poster)</span>
              </button>

              {/* HEADER MEDIA */}
              <div className="space-y-1.5 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-zinc-300 flex items-center gap-1">
                    <ImageIcon className="h-3.5 w-3.5 text-purple-400" />
                    Header Media
                  </span>
                  <div className="flex gap-1">
                    {(["none", "image", "video", "document"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTemplateHeaderType(t)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase cursor-pointer ${
                          templateHeaderType === t
                            ? "bg-purple-600 text-white"
                            : "bg-zinc-800 text-zinc-400"
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                {templateHeaderType !== "none" && (
                  <input
                    type="url"
                    value={templateHeaderMediaUrl}
                    onChange={(e) => setTemplateHeaderMediaUrl(e.target.value)}
                    placeholder="https://belezia-salon-billing-app.vercel.app/images/kanpeki-day.jpg"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white"
                  />
                )}
              </div>

              {/* BODY VARIABLES */}
              <div className="space-y-1.5 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-zinc-300">
                    Body Variables ({templateVariables.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setTemplateVariables([...templateVariables, "{{name}}"])}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-300 hover:text-purple-200 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" /> Add Variable
                  </button>
                </div>
                {templateVariables.map((val, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono text-amber-400 w-9">
                      &#123;&#123;{idx + 1}&#125;&#125;
                    </span>
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => {
                        const next = [...templateVariables];
                        next[idx] = e.target.value;
                        setTemplateVariables(next);
                      }}
                      placeholder="{{name}} or offer text"
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[11px] font-mono text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setTemplateVariables(templateVariables.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              {config.provider === "meta" && (
                <div className="p-2.5 rounded-lg bg-amber-950/35 border border-amber-500/40 text-amber-200 text-[10px] leading-relaxed">
                  <strong>24-Hour Window Warning:</strong> Meta returns <code>200 OK (wamid)</code> for free-form text messages, then drops delivery asynchronously (<strong>#131047</strong>) unless the customer messaged your number in the last 24 hours. For outbound campaigns, use an <strong>Approved Meta Template</strong>.
                </div>
              )}
              <textarea
                rows={6}
                value={customTextMessage}
                onChange={(e) => setCustomTextMessage(e.target.value)}
                placeholder="Write message text... Use {{name}} for personalization."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-purple-500"
              />
              <p className="text-[10px] text-zinc-500">
                Supports <code className="text-purple-300">{"{{name}}"}</code> and{" "}
                <code className="text-purple-300">{"{{salon_name}}"}</code> personalization per recipient.
              </p>
            </div>
          )}

          {/* LIVE PROGRESS & DISPATCH BUTTON */}
          {dispatchProgress.total > 0 && (
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2 text-xs">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-zinc-300">
                  Progress: {dispatchProgress.done} / {dispatchProgress.total}
                </span>
                <span className="text-emerald-400">
                  {dispatchProgress.ok} OK •{" "}
                  <span className="text-rose-400">{dispatchProgress.fail} Failed</span>
                </span>
              </div>
              <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-purple-500 to-emerald-500 transition-all duration-300"
                  style={{
                    width: `${Math.round(
                      (dispatchProgress.done / dispatchProgress.total) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="pt-2 flex items-center gap-2">
            {isDispatching ? (
              <Button
                type="button"
                onClick={() => {
                  abortRef.current = true;
                }}
                className="w-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold py-2.5 rounded-xl cursor-pointer"
              >
                <StopCircle className="h-4 w-4 mr-1.5" />
                Stop Campaign ({dispatchProgress.done}/{dispatchProgress.total})
              </Button>
            ) : (
              <Button
                type="button"
                disabled={selectedCustomers.length === 0}
                onClick={handleStartBroadcast}
                className="w-full bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white text-xs font-bold py-2.5 rounded-xl shadow-lg shadow-emerald-600/30 cursor-pointer disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5 mr-1.5" />
                Send via API to {selectedCustomers.length} Selected Customer
                {selectedCustomers.length === 1 ? "" : "s"}
              </Button>
            )}
          </div>

          {lastBatchError && (
            <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold text-rose-200">
                    Failed for {lastBatchError.customerName} (+91 {lastBatchError.phone}): {lastBatchError.error}
                  </p>
                  {lastBatchError.hint && (
                    <p className="text-[11px] text-amber-200 bg-black/40 border border-rose-500/30 p-2 rounded-lg leading-relaxed">
                      <strong>💡 Root Cause &amp; Solution:</strong> {lastBatchError.hint}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {(lastBatchError.error.includes("190") ||
                      lastBatchError.error.includes("131037") ||
                      lastBatchError.error.toLowerCase().includes("credentials")) && (
                      <button
                        type="button"
                        onClick={onOpenConfig}
                        className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Update Credentials in API Settings →
                      </button>
                    )}
                    {(lastBatchError.error.includes("132012") ||
                      lastBatchError.hint?.includes("Format mismatch")) && (
                      <button
                        type="button"
                        onClick={() => setTemplateHeaderType("image")}
                        className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Enable Image Header →
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 text-[10px] text-zinc-500 pt-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Production sends log every request to the Audit History &amp; automatically check Meta Webhook delivery receipts.
            </span>
          </div>
        </Card>
      </div>
    </div>
  );
}
