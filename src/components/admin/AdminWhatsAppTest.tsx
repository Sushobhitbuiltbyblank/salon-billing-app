"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import { useApp } from "@/context/AppContext";
import { Customer } from "@/types";
import { cleanPhoneNumber, SALON_EVENT_DATE, SALON_EVENT_VENUE, LOREAL_EVENT_TERMS_SHORT } from "@/lib/whatsapp";
import { formatCurrency, formatDate } from "@/lib/utils";
import { deduplicateCustomerArray } from "@/lib/customerUtils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { WhatsAppProductionCampaign } from "@/components/admin/WhatsAppProductionCampaign";
import {
  WhatsAppDispatchMap,
  WhatsAppDispatchRecord,
  mergeDispatchMaps,
} from "@/lib/whatsappDispatchTypes";
import {
  MessageSquare,
  Send,
  Search,
  User,
  Phone,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Clock,
  Settings2,
  RefreshCw,
  Copy,
  Check,
  RotateCcw,
  ShieldCheck,
  ChevronRight,
  ArrowLeft,
  X,
  FileText,
  Calendar,
  Smartphone,
  Eye,
  Sliders,
  Terminal,
  Zap,
  Plus,
  Trash2,
  Image as ImageIcon,
  Users,
} from "lucide-react";

export interface WhatsAppApiConfig {
  provider: "mock" | "meta" | "custom_webhook";
  apiToken: string;
  phoneNumberId: string;
  wabaId?: string;
  apiUrl: string;
}

const DEFAULT_CONFIG: WhatsAppApiConfig = {
  provider: "mock",
  apiToken: "",
  phoneNumberId: "",
  wabaId: "",
  apiUrl: "",
};

export interface MetaTemplateItem {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  components?: Array<{
    type: string;
    format?: string;
    text?: string;
    buttons?: Array<{ type: string; text: string; url?: string; phone_number?: string }>;
  }>;
}

export interface MessageLogEntry {
  id: string;
  timestamp: string;
  phone: string;
  customerName: string;
  message: string;
  provider: string;
  mode: "sandbox" | "live";
  status: "success" | "error";
  durationMs?: number;
  messageId?: string;
  error?: string;
  responsePayload?: any;
  clickToChatUrl?: string;
}

const CONFIG_STORAGE_KEY = "belezia_whatsapp_api_config_v1";
const LOGS_STORAGE_KEY = "belezia_whatsapp_test_logs_v1";
const DISPATCH_STORAGE_KEY = "belezia_whatsapp_dispatch_history_v1";

interface AdminWhatsAppTestProps {
  standalone?: boolean;
}

export function AdminWhatsAppTest({ standalone = false }: AdminWhatsAppTestProps) {
  const { customers, invoices, settings } = useApp();

  // Console section toggle: Single Testing vs Production Filter & Broadcast
  const [consoleSection, setConsoleSection] = useState<"single" | "production">("production");

  // Search & Selected Customer State
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customPhone, setCustomPhone] = useState("");
  const [customName, setCustomName] = useState("");
  const [useCustomNumber, setUseCustomNumber] = useState(false);

  // Message Composer State
  const [messageText, setMessageText] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState<string>("spin_invite");

  // Dispatch State
  const [isSending, setIsSending] = useState(false);
  const [lastResult, setLastResult] = useState<{
    success: boolean;
    message?: string;
    error?: string;
    messageId?: string;
    durationMs?: number;
    clickToChatUrl?: string;
    responsePayload?: any;
  } | null>(null);

  // API Config State
  const [config, setConfig] = useState<WhatsAppApiConfig>(DEFAULT_CONFIG);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Logs History State
  const [logs, setLogs] = useState<MessageLogEntry[]>([]);
  const [inspectLog, setInspectLog] = useState<MessageLogEntry | null>(null);

  // Template Sending Mode State
  const [sendMode, setSendMode] = useState<"text" | "template">("text");
  const [templateName, setTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("en_US");
  const [templateHeaderType, setTemplateHeaderType] = useState<"none" | "image" | "video" | "document">("none");
  const [templateHeaderMediaUrl, setTemplateHeaderMediaUrl] = useState("");
  const [templateVariables, setTemplateVariables] = useState<string[]>([]);

  // Meta Phone Number Status & Registration Diagnostics State
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [phoneStatusData, setPhoneStatusData] = useState<{
    success: boolean;
    data?: {
      id?: string;
      display_phone_number?: string;
      verified_name?: string;
      name_status?: string;
      code_verification_status?: string;
      quality_rating?: string;
      status?: string;
      account_mode?: string;
    };
    subscribedApps?: any[];
    wabaHealth?: any;
    error?: string;
    hint?: string;
  } | null>(null);
  const [wabaNumbers, setWabaNumbers] = useState<any[]>([]);
  const [wabaNumbersError, setWabaNumbersError] = useState<string | null>(null);
  const [isListingNumbers, setIsListingNumbers] = useState(false);
  const [isSubscribingWebhooks, setIsSubscribingWebhooks] = useState(false);
  const [registerPin, setRegisterPin] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [registerResult, setRegisterResult] = useState<{
    success: boolean;
    message?: string;
    subscribedApps?: any[];
    wabaHealth?: any;
    error?: string;
    hint?: string;
  } | null>(null);

  // Live Webhook Delivery Receipts State
  const [webhookEvents, setWebhookEvents] = useState<any[]>([]);
  const [isLoadingWebhooks, setIsLoadingWebhooks] = useState(false);

  // Persisted Per-Customer Dispatch History State (sent / failed / not_sent)
  const [dispatchMap, setDispatchMap] = useState<WhatsAppDispatchMap>({});

  // Meta Approved Templates Sync State
  const [metaTemplates, setMetaTemplates] = useState<MetaTemplateItem[]>([]);
  const [isFetchingTemplates, setIsFetchingTemplates] = useState(false);
  const [templatesError, setTemplatesError] = useState<{
    error: string;
    hint?: string;
    requiresWabaId?: boolean;
  } | null>(null);
  const [selectedMetaTemplate, setSelectedMetaTemplate] = useState<MetaTemplateItem | null>(null);

  const messageTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Load saved config, logs & persisted dispatch map on mount (localStorage + cloud Supabase sync)
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const savedCfg = localStorage.getItem(CONFIG_STORAGE_KEY);
        if (savedCfg) setConfig(JSON.parse(savedCfg));
        const savedLogs = localStorage.getItem(LOGS_STORAGE_KEY);
        if (savedLogs) setLogs(JSON.parse(savedLogs));
        const savedDispatch = localStorage.getItem(DISPATCH_STORAGE_KEY);
        if (savedDispatch) setDispatchMap(JSON.parse(savedDispatch));
      } catch {}
    }

    // Hydrate from server/cloud store so history persists across devices
    fetch("/api/whatsapp/dispatch-history")
      .then((res) => res.json())
      .then((data) => {
        if (data?.success && data?.records) {
          setDispatchMap((prev) => {
            const merged = mergeDispatchMaps(prev, data.records);
            if (typeof window !== "undefined") {
              try {
                localStorage.setItem(DISPATCH_STORAGE_KEY, JSON.stringify(merged));
              } catch {}
            }
            return merged;
          });
        }
      })
      .catch(() => {});
  }, []);

  const persistDispatchRecord = async (record: Omit<WhatsAppDispatchRecord, "attempts" | "updatedAt">) => {
    const cleanPhone = cleanPhoneNumber(record.phone);
    if (!cleanPhone || cleanPhone.length !== 10) return;

    const nowIso = new Date().toISOString();
    let stamped: WhatsAppDispatchRecord = {
      ...record,
      phone: cleanPhone,
      updatedAt: nowIso,
      attempts: 1,
    };

    setDispatchMap((prev) => {
      const existing = prev[cleanPhone];
      stamped = {
        ...existing,
        ...record,
        phone: cleanPhone,
        updatedAt: nowIso,
        attempts: (existing?.attempts || 0) + 1,
      };
      const next = { ...prev, [cleanPhone]: stamped };
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(DISPATCH_STORAGE_KEY, JSON.stringify(next));
        } catch {}
      }
      return next;
    });

    try {
      await fetch("/api/whatsapp/dispatch-history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ record: stamped }),
      });
    } catch {}
  };

  const resetDispatchRecords = async (phones?: string[]) => {
    if (!phones || phones.length === 0) {
      setDispatchMap({});
      if (typeof window !== "undefined") {
        localStorage.removeItem(DISPATCH_STORAGE_KEY);
      }
      try {
        await fetch("/api/whatsapp/dispatch-history?all=1", { method: "DELETE" });
      } catch {}
      return;
    }

    const cleanTargets = phones.map((p) => cleanPhoneNumber(p)).filter(Boolean);
    setDispatchMap((prev) => {
      const next = { ...prev };
      for (const p of cleanTargets) delete next[p];
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(DISPATCH_STORAGE_KEY, JSON.stringify(next));
        } catch {}
      }
      return next;
    });
    try {
      await fetch(
        `/api/whatsapp/dispatch-history?phones=${encodeURIComponent(cleanTargets.join(","))}`,
        { method: "DELETE" }
      );
    } catch {}
  };

  const saveConfig = (newCfg: WhatsAppApiConfig) => {
    setConfig(newCfg);
    if (typeof window !== "undefined") {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(newCfg));
    }
  };

  const addLog = (entry: MessageLogEntry) => {
    setLogs((prev) => {
      const updated = [entry, ...prev.slice(0, 49)];
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(updated));
        } catch {}
      }
      return updated;
    });
  };

  const clearLogs = () => {
    if (confirm("Are you sure you want to clear the WhatsApp test dispatch log?")) {
      setLogs([]);
      if (typeof window !== "undefined") {
        localStorage.removeItem(LOGS_STORAGE_KEY);
      }
    }
  };

  // Deduplicate and enrich customers from DB
  const unifiedCustomers = useMemo(() => {
    const list = deduplicateCustomerArray(customers || []);
    return list.sort((a, b) => (b.total_spent || 0) - (a.total_spent || 0));
  }, [customers]);

  // Filtered customer list for search
  const filteredCustomers = useMemo(() => {
    if (!searchQuery.trim()) {
      return unifiedCustomers.slice(0, 8); // Top 8 by spend when not searching
    }
    const q = searchQuery.toLowerCase().trim();
    const cleanQ = cleanPhoneNumber(q);
    return unifiedCustomers
      .filter((c) => {
        const nameMatch = (c.name || "").toLowerCase().includes(q);
        const phoneMatch = cleanPhoneNumber(c.phone).includes(cleanQ || q);
        return nameMatch || phoneMatch;
      })
      .slice(0, 15);
  }, [unifiedCustomers, searchQuery]);

  // Active recipient info
  const activeRecipient = useMemo(() => {
    if (useCustomNumber) {
      return {
        name: customName.trim() || "Guest Customer",
        phone: cleanPhoneNumber(customPhone),
        displayPhone: customPhone,
      };
    }
    if (selectedCustomer) {
      return {
        name: selectedCustomer.name || "Customer",
        phone: cleanPhoneNumber(selectedCustomer.phone),
        displayPhone: selectedCustomer.phone,
      };
    }
    return null;
  }, [useCustomNumber, customName, customPhone, selectedCustomer]);

  // Pre-built Message Templates
  const applyTemplate = (templateKey: string) => {
    setSelectedTemplate(templateKey);
    const custName = activeRecipient?.name || "{{name}}";
    const salonName = settings.salon_name || "Belezia Salon";
    const bookingPhone = settings.phone || "+91-7290828680";

    switch (templateKey) {
      case "spin_invite":
        setMessageText(
          `✨ *Thank You for Making L'Oréal Professional Day a Grand Success!* ✨\n\nDear ${custName},\n\nA huge thank you from *${salonName} Laxmi Nagar* for celebrating our *L'Oréal Day & Consultation Event* with us! The event was great and a wonderful success.\n\n🚀 We will launch more such exciting events, expert hair consultations & lucky giveaways in the future!\n\n📸 *Follow us on Instagram for future event updates & offers:*\nhttps://www.instagram.com/beleziasalonlaxminagar/\n\n🔗 *Event Page & Updates:*\nhttps://belezia-offers.vercel.app/?phone=${activeRecipient?.phone || ""}\n\n📍 *Venue:* ${SALON_EVENT_VENUE}\n📞 *Call/WhatsApp:* ${bookingPhone}\n\nWe look forward to seeing you again!\n— *${salonName} Team* 💇‍♀️✨`
        );
        break;

      case "bill_link":
        setMessageText(
          `🧾 *Digital Invoice from ${salonName}*\n\nDear ${custName},\n\nThank you for visiting us today! Your digital GST invoice is ready to view & download:\n\n🔗 *View Receipt:* https://belezia-salon-billing-app.vercel.app/receipt/latest\n\nNeed assistance or want to rebook? Contact us at ${bookingPhone}.\n\nHave a wonderful day! ✨`
        );
        break;

      case "special_offer":
        setMessageText(
          `💖 *Special Compliments from ${salonName}* 💖\n\nHi ${custName},\n\nWe appreciate your loyalty! Enjoy a *Complimentary Face De-Tan Treatment* on your next visit of ₹799 or more.\n\n📞 *Book Your Slot:* Call/WhatsApp ${bookingPhone}\n📍 *Location:* ${settings.address || "Belezia Salon, Laxmi Nagar, Delhi"}\n\n_Valid for the next 7 days only. Show this message at reception to redeem._`
        );
        break;

      case "appointment_reminder":
        setMessageText(
          `⏰ *Appointment Reminder — ${salonName}*\n\nHello ${custName},\n\nThis is a friendly reminder for your upcoming salon session scheduled at *${salonName}*.\n\n📅 *Date:* Today\n📍 *Address:* ${settings.address || "Laxmi Nagar, Delhi"}\n\nIf you need to reschedule or have special preferences, please reply directly or call ${bookingPhone}.\n\nSee you soon! ✂️`
        );
        break;

      case "ping_test":
        setMessageText(
          `🧪 *Belezia Salon WhatsApp API Test*\n\nHello ${custName},\nThis is an automated test message dispatched from the Belezia Salon POS administrative console.\n\nTimestamp: ${new Date().toLocaleTimeString()} • Status: Active ✅`
        );
        break;

      default:
        break;
    }
  };

  // Auto-apply default template if message is blank
  useEffect(() => {
    if (!messageText) {
      applyTemplate("spin_invite");
    }
  }, [activeRecipient?.name]);

  // Insert variable tag at cursor
  const insertTag = (tag: string) => {
    if (!messageTextareaRef.current) return;
    const textarea = messageTextareaRef.current;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newText = messageText.substring(0, start) + tag + messageText.substring(end);
    setMessageText(newText);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + tag.length, start + tag.length);
    }, 50);
  };

  // Resolved message preview with placeholder tags replaced
  const resolvedMessage = useMemo(() => {
    let msg = messageText;
    const name = activeRecipient?.name || "Valued Customer";
    const phone = activeRecipient?.phone || "98XXXXXXXX";
    const salonName = settings.salon_name || "Belezia Salon";
    msg = msg.replace(/{{name}}/g, name);
    msg = msg.replace(/{{phone}}/g, phone);
    msg = msg.replace(/{{salon_name}}/g, salonName);
    msg = msg.replace(/{{date}}/g, new Date().toLocaleDateString("en-IN"));
    return msg;
  }, [messageText, activeRecipient, settings.salon_name]);

  // Build Meta template components array shared between payload preview and dispatch
  const builtTemplateComponents = useMemo(() => {
    const components: any[] = [];
    if (templateHeaderType !== "none" && templateHeaderMediaUrl.trim()) {
      components.push({
        type: "header",
        parameters: [
          {
            type: templateHeaderType,
            [templateHeaderType]: {
              link: templateHeaderMediaUrl.trim(),
            },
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
          text: val
            .replace(/{{name}}/g, activeRecipient?.name || "Customer")
            .replace(/{{salon_name}}/g, settings.salon_name || "Belezia Salon")
            .replace(/{{phone}}/g, activeRecipient?.phone || ""),
        })),
      });
    }
    return components;
  }, [templateHeaderType, templateHeaderMediaUrl, templateVariables, activeRecipient, settings.salon_name]);

  // Execute WhatsApp API Send
  const handleSendMessage = async () => {
    if (!activeRecipient?.phone || activeRecipient.phone.length !== 10) {
      alert("Please select a customer or enter a valid 10-digit mobile number.");
      return;
    }
    if (sendMode === "text" && !resolvedMessage.trim()) {
      alert("Please enter message content.");
      return;
    }
    if (sendMode === "template" && !templateName.trim()) {
      alert("Please enter the approved Meta template name (e.g. 'kanpeki_day').");
      return;
    }
    if (
      sendMode === "template" &&
      templateHeaderType !== "none" &&
      !/^https?:\/\/.+/i.test(templateHeaderMediaUrl.trim())
    ) {
      alert(`Please enter a valid public https:// ${templateHeaderType} URL for the template header.`);
      return;
    }

    setIsSending(true);
    setLastResult(null);

    try {
      const logMsgText =
        sendMode === "template"
          ? `[Meta Template: ${templateName.trim()} (${templateLanguage})]`
          : resolvedMessage;

      const payload: any = {
        phone: activeRecipient.phone,
        customerName: activeRecipient.name,
        provider: config.provider,
        config: {
          apiToken: config.apiToken,
          phoneNumberId: config.phoneNumberId,
          apiUrl: config.apiUrl,
        },
      };

      if (sendMode === "template") {
        payload.templateName = templateName.trim();
        payload.templateLanguage = templateLanguage.trim() || "en_US";
        if (builtTemplateComponents.length > 0) {
          payload.templateComponents = builtTemplateComponents;
        }
        payload.message = logMsgText;
      } else {
        payload.message = resolvedMessage;
      }

      const res = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        setLastResult({
          success: true,
          message:
            sendMode === "template"
              ? `Template '${templateName.trim()}' dispatched successfully to +91 ${activeRecipient.phone}`
              : `Message dispatched successfully to +91 ${activeRecipient.phone}`,
          messageId: data.messageId,
          durationMs: data.durationMs,
          clickToChatUrl: data.clickToChatUrl,
          responsePayload: data.responsePayload,
        });

        addLog({
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          phone: activeRecipient.phone,
          customerName: activeRecipient.name,
          message: logMsgText,
          provider: config.provider,
          mode: data.mode || (config.provider === "mock" ? "sandbox" : "live"),
          status: "success",
          durationMs: data.durationMs,
          messageId: data.messageId,
          responsePayload: data.responsePayload,
          clickToChatUrl: data.clickToChatUrl,
        });

        persistDispatchRecord({
          phone: activeRecipient.phone,
          customerName: activeRecipient.name,
          status: "sent",
          templateName: sendMode === "template" ? templateName.trim() : "Free-Form Text",
          provider: config.provider,
          messageId: data.messageId,
          deliveryState: config.provider === "meta" ? "accepted" : "sent",
        });

        // Automatically fetch async webhook delivery status after 3.5s for live Meta sends
        if (config.provider === "meta") {
          setTimeout(() => {
            fetchWebhookEvents();
          }, 3500);
        }
      } else {
        setLastResult({
          success: false,
          error: data.error || `Failed to send message (HTTP ${res.status})`,
          hint: data.hint,
          clickToChatUrl: data.clickToChatUrl,
          responsePayload: data.details || data,
        } as any);

        addLog({
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          phone: activeRecipient.phone,
          customerName: activeRecipient.name,
          message: logMsgText,
          provider: config.provider,
          mode: config.provider === "mock" ? "sandbox" : "live",
          status: "error",
          error: data.error || "API returned error",
          responsePayload: data.details || data,
          clickToChatUrl: data.clickToChatUrl,
        });

        persistDispatchRecord({
          phone: activeRecipient.phone,
          customerName: activeRecipient.name,
          status: "failed",
          templateName: sendMode === "template" ? templateName.trim() : "Free-Form Text",
          provider: config.provider,
          error: data.error || `HTTP ${res.status}`,
          deliveryState: "failed",
        });
      }
    } catch (err: any) {
      setLastResult({
        success: false,
        error: err?.message || "Network exception while contacting WhatsApp API server.",
      });

      addLog({
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        phone: activeRecipient.phone,
        customerName: activeRecipient.name,
        message: resolvedMessage,
        provider: config.provider,
        mode: config.provider === "mock" ? "sandbox" : "live",
        status: "error",
        error: err?.message || "Network failure",
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleCheckPhoneStatus = async () => {
    setIsCheckingStatus(true);
    setPhoneStatusData(null);
    try {
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check",
          phoneNumberId: config.phoneNumberId,
          wabaId: config.wabaId,
          apiToken: config.apiToken,
        }),
      });
      const data = await res.json();
      setPhoneStatusData(data);
    } catch (err: any) {
      setPhoneStatusData({
        success: false,
        error: err?.message || "Network error checking Meta status",
      });
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const handleSubscribeWebhooks = async () => {
    setIsSubscribingWebhooks(true);
    try {
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "subscribe_webhooks",
          wabaId: config.wabaId,
          apiToken: config.apiToken,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await handleCheckPhoneStatus();
      } else {
        setWabaNumbersError(data.hint || data.error || "Failed to subscribe app webhooks");
      }
    } catch (err: any) {
      setWabaNumbersError(err?.message || "Network error subscribing webhooks");
    } finally {
      setIsSubscribingWebhooks(false);
    }
  };

  const handleListWabaNumbers = async () => {
    setIsListingNumbers(true);
    setWabaNumbersError(null);
    try {
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "list_numbers",
          wabaId: config.wabaId,
          apiToken: config.apiToken,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setWabaNumbers(data.numbers || []);
      } else {
        setWabaNumbersError(data.hint || data.error || "Failed to list WABA phone numbers");
      }
    } catch (err: any) {
      setWabaNumbersError(err?.message || "Network error listing WABA numbers");
    } finally {
      setIsListingNumbers(false);
    }
  };

  const handleRegisterPhoneNumber = async () => {
    if (!/^\d{6}$/.test(registerPin.trim())) {
      setRegisterResult({
        success: false,
        error: "Please enter a valid 6-digit numeric PIN.",
      });
      return;
    }
    setIsRegistering(true);
    setRegisterResult(null);
    try {
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          phoneNumberId: config.phoneNumberId,
          apiToken: config.apiToken,
          pin: registerPin.trim(),
        }),
      });
      const data = await res.json();
      setRegisterResult(data);
      if (data.success) {
        // Refresh status automatically to confirm updated certificate / connection state
        handleCheckPhoneStatus();
      }
    } catch (err: any) {
      setRegisterResult({
        success: false,
        error: err?.message || "Network error during phone registration",
      });
    } finally {
      setIsRegistering(false);
    }
  };

  const applyMetaTemplateToEditor = (tpl: MetaTemplateItem) => {
    setSelectedMetaTemplate(tpl);
    setTemplateName(tpl.name);
    setTemplateLanguage(tpl.language || "en_US");

    const headerComp = (tpl.components || []).find(
      (c) => String(c.type || "").toUpperCase() === "HEADER"
    );
    const fmt = String(headerComp?.format || "").toUpperCase();
    if (fmt === "IMAGE" || fmt === "VIDEO" || fmt === "DOCUMENT") {
      const nextHeaderType = fmt.toLowerCase() as "image" | "video" | "document";
      setTemplateHeaderType(nextHeaderType);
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
    const bodyText = bodyComp?.text || "";
    const matches = Array.from(bodyText.matchAll(/\{\{(\d+)\}\}/g)).map((m) =>
      Number(m[1])
    );
    const maxParam = matches.length > 0 ? Math.max(...matches) : 0;

    if (maxParam === 0) {
      setTemplateVariables([]);
    } else {
      const nextVars = Array.from({ length: maxParam }, (_, i) =>
        i === 0 ? "{{name}}" : ""
      );
      setTemplateVariables(nextVars);
    }
  };

  const handleFetchMetaTemplates = async (overrideWabaId?: string) => {
    setIsFetchingTemplates(true);
    setTemplatesError(null);
    try {
      const res = await fetch("/api/whatsapp/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wabaId: overrideWabaId ?? config.wabaId,
          phoneNumberId: config.phoneNumberId,
          apiToken: config.apiToken,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const sorted = [...(data.templates || [])].sort((a, b) => {
          const aApp = String(a.status).toUpperCase() === "APPROVED" ? 0 : 1;
          const bApp = String(b.status).toUpperCase() === "APPROVED" ? 0 : 1;
          return aApp - bApp;
        });
        setMetaTemplates(sorted);
        if (data.wabaId && !config.wabaId) {
          saveConfig({ ...config, wabaId: data.wabaId });
        }
      } else {
        setTemplatesError({
          error: data.error || "Failed to fetch templates from Meta",
          hint: data.hint,
          requiresWabaId: Boolean(data.requiresWabaId),
        });
      }
    } catch (err: any) {
      setTemplatesError({
        error: err?.message || "Network error fetching Meta templates",
      });
    } finally {
      setIsFetchingTemplates(false);
    }
  };

  const fetchWebhookEvents = async () => {
    setIsLoadingWebhooks(true);
    try {
      const [whRes, dhRes] = await Promise.all([
        fetch("/api/whatsapp/webhook?recent=1"),
        fetch("/api/whatsapp/dispatch-history"),
      ]);
      const whData = await whRes.json();
      if (whRes.ok && Array.isArray(whData.events)) {
        setWebhookEvents(whData.events);
      }
      const dhData = await dhRes.json();
      if (dhRes.ok && dhData?.success && dhData?.records) {
        setDispatchMap((prev) => {
          const merged = mergeDispatchMaps(prev, dhData.records);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(DISPATCH_STORAGE_KEY, JSON.stringify(merged));
            } catch {}
          }
          return merged;
        });
      }
    } catch {
    } finally {
      setIsLoadingWebhooks(false);
    }
  };

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  };

  return (
    <div className="space-y-6">
      {/* TOP HEADER & CONTROLS */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-zinc-900 via-zinc-900/90 to-purple-950/30 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-zinc-800 shadow-xl">
        <div className="flex items-center gap-3.5">
          <div className="h-12 w-12 rounded-2xl bg-gradient-to-tr from-emerald-500 to-green-600 flex items-center justify-center text-white shadow-lg shadow-emerald-600/30 shrink-0">
            <MessageSquare className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                WhatsApp API Testing Console
              </h1>
              <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[10px] font-mono">
                {config.provider === "mock" ? "SANDBOX SIMULATOR" : config.provider.toUpperCase()}
              </Badge>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Select contacts from your client database, compose customized messages, and test automated WhatsApp API message triggers.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsConfigOpen(true)}
            className="border-zinc-700 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 text-xs font-bold gap-1.5 rounded-xl cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5 text-purple-400" />
            <span>API Settings</span>
          </Button>

          {!standalone && (
            <Link
              href="/admin/whatsapp-test"
              target="_blank"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-purple-300 text-xs font-bold transition-all cursor-pointer"
              title="Open full page in standalone tab"
            >
              <span>Full Page</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* SECTION SWITCHER: WHATSAPP PRODUCTION CAMPAIGN vs SINGLE TEST */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-zinc-900/90 border border-zinc-800 w-fit">
        <button
          type="button"
          onClick={() => setConsoleSection("production")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            consoleSection === "production"
              ? "bg-gradient-to-r from-emerald-600 to-green-600 text-white shadow-md shadow-emerald-600/20"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>WhatsApp Production (Filter, Sort &amp; Send)</span>
        </button>
        <button
          type="button"
          onClick={() => setConsoleSection("single")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            consoleSection === "single"
              ? "bg-purple-600 text-white shadow-md shadow-purple-600/20"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          <Zap className="h-3.5 w-3.5" />
          <span>Single Send &amp; API Diagnostics</span>
        </button>
      </div>

      {consoleSection === "production" ? (
        <WhatsAppProductionCampaign
          customers={customers || []}
          invoices={invoices || []}
          settings={settings}
          config={config}
          metaTemplates={metaTemplates}
          isFetchingTemplates={isFetchingTemplates}
          templatesError={templatesError}
          dispatchMap={dispatchMap}
          onPersistDispatch={persistDispatchRecord}
          onResetDispatch={resetDispatchRecords}
          onFetchMetaTemplates={(wabaOverride) => handleFetchMetaTemplates(wabaOverride)}
          onUpdateConfig={saveConfig}
          onOpenConfig={() => setIsConfigOpen(true)}
          onAddLog={addLog}
          onRefreshWebhooks={fetchWebhookEvents}
        />
      ) : (
        /* MAIN 2-COLUMN LAYOUT: CONTACT SELECTOR (LEFT) + MESSAGE COMPOSER & PREVIEW (RIGHT) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* =========================================================================
            LEFT COLUMN (5 COLS): CLIENT PICKER & RECIPIENT SETUP
            ========================================================================= */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="bg-zinc-900/90 border-zinc-800 p-4 sm:p-5 rounded-2xl shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-purple-400" />
                <h2 className="text-sm font-bold text-white">1. Select Recipient</h2>
              </div>
              <button
                onClick={() => {
                  setUseCustomNumber(!useCustomNumber);
                  setSelectedCustomer(null);
                }}
                className="text-xs text-purple-400 hover:text-purple-300 font-semibold underline underline-offset-4 cursor-pointer"
              >
                {useCustomNumber ? "← Search Client Database" : "+ Custom Test Number"}
              </button>
            </div>

            {/* CUSTOM NUMBER MODE */}
            {useCustomNumber ? (
              <div className="space-y-3 p-3.5 rounded-xl bg-zinc-950/80 border border-purple-500/30 animate-in fade-in duration-150">
                <div className="flex items-center gap-2 text-xs font-bold text-purple-300">
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Manual Test Number (Not in DB)</span>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-zinc-400 block mb-1">
                    Customer Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="e.g. John Doe / My Test Phone"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-zinc-400 block mb-1">
                    WhatsApp Mobile Number (10 digits) *
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-zinc-400 bg-zinc-900 border border-zinc-800 px-2.5 py-2 rounded-lg">
                      +91
                    </span>
                    <input
                      type="tel"
                      value={customPhone}
                      onChange={(e) => setCustomPhone(e.target.value)}
                      placeholder="9876543210"
                      maxLength={10}
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* DATABASE CLIENT SEARCH MODE */
              <div className="space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search client by name or phone..."
                    className="w-full bg-zinc-950/90 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
                  />
                </div>

                {/* SELECTED CUSTOMER CHIP */}
                {selectedCustomer && (
                  <div className="p-3 rounded-xl bg-purple-950/40 border border-purple-500/40 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-xl bg-purple-600/30 border border-purple-500/40 flex items-center justify-center font-bold text-sm text-purple-300">
                        {(selectedCustomer.name || "C").charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span>{selectedCustomer.name}</span>
                          <span className="text-[10px] text-zinc-400 font-mono">
                            (+91 {cleanPhoneNumber(selectedCustomer.phone)})
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-400 flex items-center gap-2 mt-0.5">
                          <span>Visits: {selectedCustomer.total_visits || 1}</span>
                          <span>•</span>
                          <span>Spent: {formatCurrency(selectedCustomer.total_spent || 0)}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => setSelectedCustomer(null)}
                      className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-800 cursor-pointer"
                      title="Clear selection"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {/* CLIENTS LIST */}
                <div className="max-h-[320px] overflow-y-auto space-y-1.5 pr-1">
                  <div className="text-[10px] uppercase font-bold text-zinc-500 px-1 py-0.5">
                    {searchQuery ? `Search Results (${filteredCustomers.length})` : "Top Clients in Database"}
                  </div>
                  {filteredCustomers.length === 0 ? (
                    <div className="text-center py-6 text-zinc-500 text-xs">
                      No customers found matching &quot;{searchQuery}&quot;.
                    </div>
                  ) : (
                    filteredCustomers.map((cust) => {
                      const clean = cleanPhoneNumber(cust.phone);
                      const isSelected = selectedCustomer?.id === cust.id;
                      return (
                        <div
                          key={cust.id}
                          onClick={() => {
                            setSelectedCustomer(cust);
                            setUseCustomNumber(false);
                          }}
                          className={`flex items-center justify-between p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                            isSelected
                              ? "bg-purple-600/20 border-purple-500/60 shadow-sm"
                              : "bg-zinc-950/60 border-zinc-800/80 hover:bg-zinc-800/60 hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-7 w-7 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center text-xs font-bold text-zinc-300 shrink-0">
                              {(cust.name || "C").charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{cust.name}</p>
                              <p className="text-[10px] text-zinc-400 font-mono">+91 {clean}</p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-[10px] font-mono font-bold text-purple-300">
                              {formatCurrency(cust.total_spent || 0)}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* ACTIVE RECIPIENT SUMMARY BADGE */}
            {activeRecipient ? (
              <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-xs">
                <span className="text-zinc-400">Target Number:</span>
                <span className="font-mono font-bold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  +91 {activeRecipient.phone}
                </span>
              </div>
            ) : (
              <div className="pt-2 border-t border-zinc-800/80 text-center text-xs text-amber-400/90 font-medium">
                ⚠️ Select a client above to enable sending
              </div>
            )}
          </Card>

          {/* QUICK TEMPLATES PICKER */}
          <Card className="bg-zinc-900/90 border-zinc-800 p-4 rounded-2xl shadow-xl space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                Quick Message Templates
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { id: "spin_invite", label: "🎟️ Lucky Wheel Invite" },
                { id: "bill_link", label: "🧾 Digital Bill Link" },
                { id: "special_offer", label: "✨ De-Tan Promo Offer" },
                { id: "appointment_reminder", label: "⏰ Booking Reminder" },
                { id: "ping_test", label: "🧪 2-Line API Ping" },
              ].map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => applyTemplate(tpl.id)}
                  className={`text-left p-2.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    selectedTemplate === tpl.id
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-300 font-bold"
                      : "bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:bg-zinc-800/60"
                  }`}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </Card>
        </div>

        {/* =========================================================================
            RIGHT COLUMN (7 COLS): MESSAGE COMPOSER & LIVE WHATSAPP PREVIEW
            ========================================================================= */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="bg-zinc-900/90 border-zinc-800 p-4 sm:p-5 rounded-2xl shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-purple-400" />
                <h2 className="text-sm font-bold text-white">2. Message Editor</h2>
              </div>

              {/* MODE SWITCHER */}
              <div className="flex items-center gap-1 p-1 bg-zinc-950 border border-zinc-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSendMode("text")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    sendMode === "text"
                      ? "bg-purple-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Free-Form Text
                </button>
                <button
                  type="button"
                  onClick={() => setSendMode("template")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    sendMode === "template"
                      ? "bg-purple-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  <Sparkles className="h-3 w-3 text-amber-300" />
                  Meta Approved Template
                </button>
              </div>
            </div>

            {/* SEND MODE = TEXT */}
            {sendMode === "text" && (
              <>
                {/* VARIABLE INSERT TAGS */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold mr-1">Insert Tags:</span>
                  {[
                    { tag: "{{name}}", label: "Client Name" },
                    { tag: "{{phone}}", label: "Phone" },
                    { tag: "{{salon_name}}", label: "Salon Name" },
                    { tag: "{{date}}", label: "Today's Date" },
                  ].map((item) => (
                    <button
                      key={item.tag}
                      type="button"
                      onClick={() => insertTag(item.tag)}
                      className="px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-purple-600/30 text-purple-300 border border-zinc-700 hover:border-purple-500/40 text-[10px] font-mono transition-all cursor-pointer"
                    >
                      +{item.tag}
                    </button>
                  ))}
                </div>

                {/* TEXTAREA INPUT */}
                <div>
                  <textarea
                    ref={messageTextareaRef}
                    rows={7}
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Write message text here... Supports WhatsApp formatting like *bold*, _italics_, ~strikethrough~"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500 font-sans leading-relaxed resize-y"
                  />
                  <p className="text-[10px] text-zinc-500 mt-1">
                    Tip: Free-form text can only be sent to users who messaged your number in the last 24h. For outbound offers, switch to <strong>Approved Template</strong>.
                  </p>
                </div>

                {/* LIVE WHATSAPP CHAT BUBBLE PREVIEW */}
                <div className="rounded-2xl bg-[#0b141a] border border-zinc-800 p-3.5 shadow-inner">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-zinc-800/80 text-[10px] text-zinc-400">
                    <div className="flex items-center gap-1.5 font-bold text-zinc-300">
                      <div className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>WhatsApp Live Phone Preview</span>
                    </div>
                    <span>To: {activeRecipient?.displayPhone || "Client"}</span>
                  </div>

                  <div className="max-w-[92%] ml-auto bg-[#005c4b] text-[#e9edef] rounded-2xl rounded-tr-sm p-3 text-xs shadow-md leading-relaxed whitespace-pre-wrap select-text">
                    {resolvedMessage || <span className="text-zinc-400 italic">Message preview will appear here...</span>}
                    <div className="text-[9px] text-[#8696a0] text-right mt-1.5 flex items-center justify-end gap-1">
                      <span>{new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                      <span className="text-[#53bdeb] font-bold">✓✓</span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* SEND MODE = TEMPLATE */}
            {sendMode === "template" && (
              <div className="space-y-4">
                {/* FETCH APPROVED TEMPLATES FROM META GRAPH API */}
                <div className="p-3.5 rounded-xl bg-purple-950/30 border border-purple-500/30 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="h-4 w-4 text-purple-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-xs text-purple-200">
                          Fetch Approved Templates from Facebook / Meta
                        </p>
                        <p className="text-[10px] text-zinc-400 mt-0.5">
                          Automatically loads your approved templates, language, header type, and exact parameter count.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isFetchingTemplates}
                      onClick={() => handleFetchMetaTemplates()}
                      className="shrink-0 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold h-8 px-3 cursor-pointer"
                    >
                      {isFetchingTemplates ? (
                        <>
                          <RefreshCw className="h-3 w-3 animate-spin mr-1.5" />
                          Fetching...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-3 w-3 mr-1.5" />
                          Fetch Meta Templates
                        </>
                      )}
                    </Button>
                  </div>

                  {/* Optional Inline WABA ID Input (shown if missing or requested by API) */}
                  {(!config.wabaId || templatesError?.requiresWabaId) && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-purple-500/20">
                      <input
                        type="text"
                        value={config.wabaId || ""}
                        onChange={(e) => saveConfig({ ...config, wabaId: e.target.value })}
                        placeholder="WhatsApp Business Account ID (WABA ID — from Meta API Setup)"
                        className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-[11px] font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isFetchingTemplates || !config.wabaId?.trim()}
                        onClick={() => handleFetchMetaTemplates(config.wabaId)}
                        className="border-purple-500/40 text-purple-200 hover:bg-purple-900/40 text-[11px] font-bold h-8 cursor-pointer"
                      >
                        Load Using WABA ID
                      </Button>
                    </div>
                  )}

                  {templatesError && (
                    <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-200 text-[11px] space-y-1">
                      <p className="font-bold">{templatesError.error}</p>
                      {templatesError.hint && (
                        <p className="text-[10px] text-rose-300">{templatesError.hint}</p>
                      )}
                    </div>
                  )}

                  {metaTemplates.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-[10px] text-zinc-400">
                        <span className="font-bold uppercase tracking-wider text-purple-300">
                          Click a Template to Auto-Configure ({metaTemplates.length} loaded):
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                        {metaTemplates.map((tpl) => {
                          const isSelected =
                            templateName === tpl.name && templateLanguage === tpl.language;
                          const isApproved = String(tpl.status).toUpperCase() === "APPROVED";
                          const headerComp = (tpl.components || []).find(
                            (c) => String(c.type).toUpperCase() === "HEADER"
                          );
                          const bodyComp = (tpl.components || []).find(
                            (c) => String(c.type).toUpperCase() === "BODY"
                          );
                          const paramMatches = Array.from(
                            (bodyComp?.text || "").matchAll(/\{\{(\d+)\}\}/g)
                          );

                          return (
                            <button
                              key={tpl.id || `${tpl.name}-${tpl.language}`}
                              type="button"
                              onClick={() => applyMetaTemplateToEditor(tpl)}
                              className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer space-y-1 ${
                                isSelected
                                  ? "bg-purple-600/25 border-purple-400 shadow-sm"
                                  : "bg-zinc-950/80 border-zinc-800 hover:border-zinc-700"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-mono font-bold text-xs text-white truncate">
                                  {tpl.name}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                                    isApproved
                                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                      : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                                  }`}
                                >
                                  {tpl.status}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400 font-mono">
                                <span className="bg-zinc-900 px-1.5 py-0.5 rounded">
                                  {tpl.language}
                                </span>
                                <span className="bg-zinc-900 px-1.5 py-0.5 rounded">
                                  {tpl.category}
                                </span>
                                {headerComp?.format && (
                                  <span className="bg-purple-950/80 text-purple-300 px-1.5 py-0.5 rounded">
                                    {headerComp.format} HEADER
                                  </span>
                                )}
                                <span className="text-zinc-500">
                                  {paramMatches.length} vars
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {selectedMetaTemplate && (
                    <div className="p-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                        Meta Template Text Preview ({selectedMetaTemplate.name})
                      </span>
                      {(selectedMetaTemplate.components || []).map((c, idx) =>
                        c.text ? (
                          <p key={idx} className="text-zinc-300 whitespace-pre-wrap leading-relaxed">
                            <span className="text-[9px] font-mono uppercase text-purple-400 mr-1.5">
                              [{c.type}]
                            </span>
                            {c.text}
                          </p>
                        ) : null
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-bold text-zinc-300 block">
                      Template Name (Exact lowercase name in Meta)*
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
                      placeholder="Enter or click Fetch Meta Templates above"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                    />
                    <div className="flex flex-wrap items-center gap-2 mt-1">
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
                        <span>Preset: kanpeki_day (w/ Poster)</span>
                      </button>
                      <span className="text-[10px] text-zinc-500">
                        (Do not use <code className="text-zinc-400">hello_world</code> on real numbers)
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-zinc-300 block">
                      Language Code*
                    </label>
                    <select
                      value={templateLanguage}
                      onChange={(e) => setTemplateLanguage(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 cursor-pointer"
                    >
                      <option value="en_US">en_US (English US)</option>
                      <option value="en">en (English)</option>
                      <option value="hi">hi (Hindi)</option>
                      <option value="en_GB">en_GB (English UK)</option>
                      {!["en_US", "en", "hi", "en_GB"].includes(templateLanguage) && (
                        <option value={templateLanguage}>{templateLanguage}</option>
                      )}
                    </select>
                    <p className="text-[10px] text-zinc-500">Must match template creation language.</p>
                  </div>
                </div>

                {/* TEMPLATE HEADER MEDIA (IMAGE / VIDEO / DOCUMENT) */}
                <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
                        <ImageIcon className="h-3.5 w-3.5 text-purple-400" />
                        <span>Header Media (Required if template has Image / Video header)</span>
                      </label>
                      <span className="text-[10px] text-zinc-500">
                        {templateHeaderType === "none"
                          ? "Text-only or no header"
                          : `Will attach a public ${templateHeaderType.toUpperCase()} link to the template header`}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-zinc-950 border border-zinc-800 rounded-lg">
                      {(
                        [
                          { id: "none", label: "None" },
                          { id: "image", label: "Image" },
                          { id: "video", label: "Video" },
                          { id: "document", label: "Doc" },
                        ] as const
                      ).map((ht) => (
                        <button
                          key={ht.id}
                          type="button"
                          onClick={() => setTemplateHeaderType(ht.id)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-all cursor-pointer ${
                            templateHeaderType === ht.id
                              ? "bg-purple-600 text-white"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          {ht.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {templateHeaderType !== "none" && (
                    <div className="space-y-2 p-3 rounded-xl bg-zinc-950/80 border border-zinc-800">
                      <label className="text-[11px] font-semibold text-zinc-300 block">
                        Public HTTPS {templateHeaderType.toUpperCase()} URL *
                      </label>
                      <input
                        type="url"
                        value={templateHeaderMediaUrl}
                        onChange={(e) => setTemplateHeaderMediaUrl(e.target.value)}
                        placeholder={`https://belezia-salon-billing-app.vercel.app/images/products/dtan-service.jpg`}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                      />

                      {templateHeaderType === "image" && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-zinc-500 mr-1">Salon assets:</span>
                          {[
                            {
                              label: "Kanpeki Day Poster",
                              url: "https://belezia-salon-billing-app.vercel.app/images/kanpeki-day.jpg",
                            },
                            {
                              label: "De-Tan Offer",
                              url: "https://belezia-salon-billing-app.vercel.app/images/products/dtan-service.jpg",
                            },
                            {
                              label: "Haircut Promo",
                              url: "https://belezia-salon-billing-app.vercel.app/images/products/haircut-service.jpg",
                            },
                            {
                              label: "Headwash Spa",
                              url: "https://belezia-salon-billing-app.vercel.app/images/products/headwash-service.jpg",
                            },
                          ].map((asset) => (
                            <button
                              key={asset.url}
                              type="button"
                              onClick={() => setTemplateHeaderMediaUrl(asset.url)}
                              className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-purple-600/30 text-purple-300 border border-zinc-700 text-[10px] font-medium cursor-pointer"
                            >
                              {asset.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {templateHeaderType === "image" &&
                        /^https?:\/\/.+/i.test(templateHeaderMediaUrl.trim()) && (
                          <div className="mt-2 flex items-center gap-3 p-2 rounded-lg bg-zinc-900 border border-zinc-800">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={templateHeaderMediaUrl.trim()}
                              alt="Header preview"
                              className="h-14 w-14 rounded-lg object-cover border border-zinc-700 bg-zinc-950"
                            />
                            <div className="text-[10px] text-zinc-400 truncate">
                              <span className="text-emerald-400 font-bold block">Header Image Ready</span>
                              {templateHeaderMediaUrl.trim()}
                            </div>
                          </div>
                        )}
                    </div>
                  )}
                </div>

                {/* TEMPLATE BODY PARAMETERS / VARIABLES */}
                <div className="space-y-2 pt-2 border-t border-zinc-800/80">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
                        <span>Body Parameters (Variables &#123;&#123;1&#125;&#125;, &#123;&#123;2&#125;&#125;...)</span>
                      </label>
                      <span className="text-[10px] text-zinc-500">
                        {templateVariables.length === 0
                          ? "0 parameters will be sent (for static templates without variables)"
                          : `${templateVariables.length} parameter${templateVariables.length > 1 ? "s" : ""} will be sent`}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {templateVariables.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTemplateVariables([])}
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                        >
                          Clear (0 Params)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTemplateVariables([...templateVariables, ""])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600/20 text-purple-300 border border-purple-500/30 text-[11px] font-bold hover:bg-purple-600/30 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        Add Variable
                      </button>
                    </div>
                  </div>

                  {templateVariables.length === 0 ? (
                    <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>
                        <strong>Zero Variables Selected:</strong> Perfect for static templates with no <code className="bg-emerald-950 px-1 py-0.5 rounded">&#123;&#123;1&#125;&#125;</code> placeholders. Meta expects exactly 0 params.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {templateVariables.map((val, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <span className="w-12 text-[11px] font-mono font-bold text-amber-400 shrink-0">
                            &#123;&#123;{idx + 1}&#125;&#125; =
                          </span>
                          <input
                            type="text"
                            value={val}
                            onChange={(e) => {
                              const updated = [...templateVariables];
                              updated[idx] = e.target.value;
                              setTemplateVariables(updated);
                            }}
                            placeholder={`Value for {{${idx + 1}}} (e.g. {{name}} or Free De-Tan)`}
                            className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500 font-mono"
                          />
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const updated = [...templateVariables];
                                updated[idx] = updated[idx] ? `${updated[idx]} {{name}}` : "{{name}}";
                                setTemplateVariables(updated);
                              }}
                              className="px-1.5 py-1 text-[10px] bg-zinc-800 text-purple-300 rounded hover:bg-zinc-750 cursor-pointer"
                              title="Insert customer name"
                            >
                              +Name
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const updated = templateVariables.filter((_, i) => i !== idx);
                                setTemplateVariables(updated);
                              }}
                              className="p-1.5 text-zinc-500 hover:text-rose-400 rounded cursor-pointer"
                              title="Delete variable"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* TEMPLATE PAYLOAD PREVIEW */}
                <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-1.5 text-xs">
                  <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                    Dispatched Meta Graph API Payload Preview
                  </div>
                  <pre className="text-[11px] font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap leading-relaxed">
{JSON.stringify(
  {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: `91${activeRecipient?.phone || "XXXXXXXXXX"}`,
    type: "template",
    template: {
      name: templateName || "<template_name>",
      language: { code: templateLanguage },
      ...(builtTemplateComponents.length > 0
        ? { components: builtTemplateComponents }
        : {}),
    },
  },
  null,
  2
)}
                  </pre>
                </div>
              </div>
            )}

            {/* DISPATCH ACTION BAR */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-zinc-400">
                Provider:{" "}
                <span className="font-bold text-white capitalize">
                  {config.provider === "mock" ? "Sandbox Simulator" : config.provider}
                </span>
                {sendMode === "template" && (
                  <span className="ml-2 px-2 py-0.5 rounded text-[10px] font-semibold bg-purple-900/60 text-purple-300 border border-purple-500/30">
                    Template Mode
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {/* FALLBACK DIRECT CLICK-TO-CHAT BUTTON */}
                {activeRecipient?.phone && (
                  <a
                    href={`https://wa.me/91${activeRecipient.phone}?text=${encodeURIComponent(
                      resolvedMessage
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-xs font-bold transition-all cursor-pointer"
                    title="Open in real WhatsApp Web as fallback"
                  >
                    <span>Open in Web</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}

                {/* MAIN SEND VIA API BUTTON */}
                <Button
                  onClick={handleSendMessage}
                  disabled={
                    isSending ||
                    !activeRecipient?.phone ||
                    (sendMode === "text" ? !resolvedMessage.trim() : !templateName.trim())
                  }
                  className="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/30 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSending ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>
                        {sendMode === "template"
                          ? `Dispatch Template (${templateName || "..."})`
                          : "Send Message Now"}
                      </span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* REAL-TIME SEND RESULT BANNER */}
            {lastResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs animate-in fade-in duration-200 ${
                  lastResult.success
                    ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                    : "bg-rose-950/40 border-rose-500/40 text-rose-200"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {lastResult.success ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-bold">
                      {lastResult.success ? lastResult.message : lastResult.error}
                    </p>
                    {!lastResult.success && (lastResult as any).hint && (
                      <div className="mt-2 p-2.5 rounded-lg bg-black/50 border border-rose-500/30 text-rose-300 text-[11px] leading-relaxed space-y-2">
                        <div>
                          <span className="font-extrabold text-amber-300">💡 Root Cause & Solution:</span> {(lastResult as any).hint}
                        </div>
                        {(lastResult.error?.includes("131037") ||
                          JSON.stringify(lastResult.responsePayload || "").includes("131037")) && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsConfigOpen(true);
                              handleCheckPhoneStatus();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold transition-all cursor-pointer"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Check Display Name Status & Sync Certificate →</span>
                          </button>
                        )}
                        {(lastResult.error?.includes("132012") ||
                          (lastResult as any).hint?.includes("Format mismatch")) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSendMode("template");
                              setTemplateHeaderType("image");
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold transition-all cursor-pointer"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            <span>Enable Image Header Field Above →</span>
                          </button>
                        )}
                      </div>
                    )}
                    {lastResult.messageId && (
                      <p className="font-mono text-[10px] text-zinc-400 mt-0.5 truncate">
                        Message ID: {lastResult.messageId} • Duration: {lastResult.durationMs}ms
                      </p>
                    )}
                    {lastResult.success &&
                      (config.provider === "meta" ||
                        lastResult.responsePayload?.messages?.[0]?.message_status === "accepted" ||
                        Boolean(lastResult.responsePayload?.messages?.[0]?.id)) && (
                        <div className="mt-2 p-2.5 rounded-lg bg-amber-950/30 border border-amber-500/30 text-amber-200 text-[11px] leading-relaxed space-y-1.5">
                          <p>
                            <strong>Note (API Accepted &ne; Delivered):</strong> Meta returned a{" "}
                            <code>wamid</code> synchronously and queued it for delivery. If the phone does not receive it within 10s, Meta rejects it asynchronously via Webhook — most commonly{" "}
                            <strong>#131047 (Free-form text sent outside 24h window — use a Template instead)</strong>,{" "}
                            <strong>#131042 (Missing Payment Method on WABA)</strong>, or{" "}
                            <strong>#131049 (Marketing Limit)</strong>.
                          </p>
                          <button
                            type="button"
                            onClick={fetchWebhookEvents}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-[10px] font-bold cursor-pointer"
                          >
                            <RefreshCw className={`h-3 w-3 ${isLoadingWebhooks ? "animate-spin" : ""}`} />
                            <span>Check Webhook Delivery Status</span>
                          </button>
                        </div>
                      )}
                    {lastResult.clickToChatUrl && (
                      <a
                        href={lastResult.clickToChatUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:underline mt-1.5 font-bold"
                      >
                        Verify in WhatsApp Web →
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
      )}

      {/* =========================================================================
          DISPATCH AUDIT LOG / TESTING HISTORY TABLE
          ========================================================================= */}
      <Card className="bg-zinc-900/90 border-zinc-800 p-4 sm:p-5 rounded-2xl shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-purple-400" />
            <h3 className="text-sm font-bold text-white">Live Testing Dispatch History</h3>
            <span className="text-xs text-zinc-500">({logs.length} attempts recorded)</span>
          </div>
          {logs.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={clearLogs}
              className="border-zinc-800 text-zinc-400 hover:text-rose-400 text-xs h-7 cursor-pointer"
            >
              Clear Log
            </Button>
          )}
        </div>

        {logs.length === 0 ? (
          <div className="text-center py-8 text-zinc-500 text-xs bg-zinc-950/40 rounded-xl border border-zinc-800/60">
            No API test messages sent yet in this session. Trigger a send above to view live audit traces.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-[11px] text-zinc-500 uppercase tracking-wider">
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3">Recipient</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Message Excerpt</th>
                  <th className="py-2.5 px-3">Provider</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-bold text-white text-xs">{entry.customerName}</div>
                      <div className="font-mono text-[10px] text-zinc-400">+91 {entry.phone}</div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {entry.status === "success" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="h-3 w-3" />
                          {entry.provider === "meta"
                            ? "Accepted (Queued)"
                            : "Delivered"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                          <AlertCircle className="h-3 w-3" />
                          Failed
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 max-w-[320px]">
                      <p className="truncate text-zinc-300">{entry.message}</p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono text-[10px] uppercase text-zinc-400 bg-zinc-800 px-1.5 py-0.5 rounded">
                        {entry.provider} ({entry.mode})
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => setInspectLog(entry)}
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-bold cursor-pointer"
                        title="Inspect full JSON payload"
                      >
                        JSON
                      </button>
                      {entry.clickToChatUrl && (
                        <a
                          href={entry.clickToChatUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 rounded bg-emerald-950/60 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold inline-flex items-center gap-1"
                        >
                          wa.me ↗
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* =========================================================================
          WEBHOOK DELIVERY RECEIPTS & ASYNC ERROR INSPECTOR
          ========================================================================= */}
      <Card className="bg-zinc-900/90 border-zinc-800 p-4 sm:p-5 rounded-2xl shadow-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-bold text-white">Live Webhook Delivery Receipts</h3>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Shows asynchronous delivery statuses (<code>sent</code>, <code>delivered</code>, <code>read</code>, or <code>failed</code>) pushed by Meta to <code>/api/whatsapp/webhook</code>.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchWebhookEvents}
            disabled={isLoadingWebhooks}
            className="border-zinc-700 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 text-xs h-8 cursor-pointer shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoadingWebhooks ? "animate-spin" : ""}`} />
            Refresh Receipts
          </Button>
        </div>

        {webhookEvents.length === 0 ? (
          <div className="text-center py-5 px-4 text-zinc-500 text-xs bg-zinc-950/40 rounded-xl border border-zinc-800/60 space-y-1">
            <p>No recent webhook receipts cached in this server instance yet.</p>
            <p className="text-[10px] text-zinc-500">
              Tip: Ensure Webhook field <strong>messages</strong> is subscribed in Meta App Dashboard, then send a test or check <strong>Vercel Dashboard &gt; Logs</strong> for <code>[WhatsApp Webhook FAILED]</code>.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {webhookEvents.map((ev) => (
              <div
                key={ev.id}
                className={`p-3 rounded-xl border text-xs ${
                  ev.status === "failed" || (ev.errors && ev.errors.length > 0)
                    ? "bg-rose-950/30 border-rose-500/40 text-rose-200"
                    : "bg-zinc-950/70 border-zinc-800 text-zinc-300"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="font-bold uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-white">
                      {ev.type === "message" ? "INCOMING MSG" : ev.status || "STATUS"}
                    </span>
                    <span className="text-zinc-400">To/From: {ev.recipientId || ev.from}</span>
                  </div>
                  <span className="text-[10px] text-zinc-500 font-mono">
                    {new Date(ev.receivedAt).toLocaleTimeString()}
                  </span>
                </div>
                {ev.errors && ev.errors.length > 0 && (
                  <div className="mt-2 space-y-1 text-[11px]">
                    {ev.errors.map((err: any, i: number) => (
                      <div key={i} className="p-2 rounded bg-black/40 border border-rose-500/30">
                        <p className="font-bold text-rose-300">
                          Error #{err.code}: {err.title || err.message}
                        </p>
                        {err.error_data?.details && (
                          <p className="text-zinc-400 text-[10px] mt-0.5">{err.error_data.details}</p>
                        )}
                        {err.hint && (
                          <p className="text-amber-300 text-[10px] mt-1 font-medium">
                            💡 {err.hint}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* =========================================================================
          MODAL: API CREDENTIALS & PROVIDER CONFIGURATION
          ========================================================================= */}
      <Dialog open={isConfigOpen} onOpenChange={setIsConfigOpen} maxWidth="lg">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
            <Sliders className="h-4 w-4 text-purple-400" />
            WhatsApp API Provider Setup
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-400">
            Configure your WhatsApp Business Cloud API or custom SMS gateway credentials.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs my-4">
          {/* PROVIDER PICKER */}
          <div>
            <label className="font-bold text-zinc-300 block mb-1.5">Choose Gateway / Provider</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "mock", label: "Sandbox Simulator", sub: "Safe Testing" },
                { id: "meta", label: "Meta Cloud API", sub: "Official WhatsApp" },
                { id: "custom_webhook", label: "Custom Webhook", sub: "SMS / HTTP" },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setConfig({ ...config, provider: p.id as any })}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    config.provider === p.id
                      ? "bg-purple-600/20 border-purple-500 text-white font-bold shadow-sm"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-850"
                  }`}
                >
                  <div className="text-xs">{p.label}</div>
                  <div className="text-[10px] text-zinc-500">{p.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* META PROVIDER FIELDS */}
          {config.provider === "meta" && (
            <div className="space-y-3 p-3 rounded-xl bg-zinc-950/80 border border-zinc-800">
              <div>
                <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                  Phone Number ID *
                </label>
                <input
                  type="text"
                  value={config.phoneNumberId}
                  onChange={(e) => setConfig({ ...config, phoneNumberId: e.target.value })}
                  placeholder="e.g. 109827364512345"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                  WhatsApp Business Account ID (WABA ID) <span className="text-zinc-500 font-normal">(for fetching templates)</span>
                </label>
                <input
                  type="text"
                  value={config.wabaId || ""}
                  onChange={(e) => setConfig({ ...config, wabaId: e.target.value })}
                  placeholder="e.g. 102290129340398 (found beside Phone Number ID in API Setup)"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                  Permanent Access Token / API Key *
                </label>
                <input
                  type="password"
                  value={config.apiToken}
                  onChange={(e) => setConfig({ ...config, apiToken: e.target.value })}
                  placeholder="EAAGm0PX4ZC..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              {/* PART 1: DISPLAY NAME STATUS CHECK & CERTIFICATE REGISTRATION */}
              <div className="pt-3 mt-3 border-t border-zinc-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold text-purple-300 flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-purple-400" />
                      <span>Verify Status &amp; Bind Approved Certificate (#131037 Fix)</span>
                    </p>
                    <p className="text-[10px] text-zinc-400 mt-0.5">
                      Check if Meta sees your Display Name as Approved, then run Registration to sync the certificate.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isListingNumbers}
                      onClick={handleListWabaNumbers}
                      className="border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-[10px] font-bold h-7 cursor-pointer"
                      title="List all phone numbers in your WABA to verify which ID is Live & Approved"
                    >
                      {isListingNumbers ? "Listing..." : "List Numbers"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isCheckingStatus}
                      onClick={handleCheckPhoneStatus}
                      className="border-purple-500/40 bg-purple-950/30 hover:bg-purple-900/50 text-purple-200 text-[11px] font-bold h-7 cursor-pointer"
                    >
                      {isCheckingStatus ? (
                        <>
                          <RefreshCw className="h-3 w-3 animate-spin mr-1" />
                          Checking...
                        </>
                      ) : (
                        "1. Check Status"
                      )}
                    </Button>
                  </div>
                </div>

                {/* WABA Numbers Switcher List */}
                {wabaNumbersError && (
                  <p className="text-[10px] text-rose-300 bg-rose-950/40 border border-rose-500/30 p-2 rounded">
                    {wabaNumbersError}
                  </p>
                )}
                {wabaNumbers.length > 0 && (
                  <div className="p-2 rounded-lg bg-zinc-900 border border-zinc-700 space-y-1.5">
                    <div className="text-[10px] font-bold text-zinc-400 uppercase">
                      Phone Numbers in Your WABA (Click to Use):
                    </div>
                    {wabaNumbers.map((num: any) => {
                      const isCurrent = config.phoneNumberId === String(num.id);
                      return (
                        <div
                          key={num.id}
                          className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-[10px] font-mono ${
                            isCurrent
                              ? "bg-purple-950/50 border-purple-500 text-white"
                              : "bg-zinc-950 border-zinc-800 text-zinc-300"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white">
                              {num.display_phone_number} • {num.verified_name || "No Verified Name"}
                            </div>
                            <div className="text-[9px] text-zinc-400">
                              ID: {num.id} • Name:{" "}
                              <span
                                className={
                                  num.name_status === "APPROVED"
                                    ? "text-emerald-400 font-bold"
                                    : "text-amber-300 font-bold"
                                }
                              >
                                {num.name_status || "UNKNOWN"}
                              </span>{" "}
                              • Mode: {num.account_mode || "—"}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              saveConfig({ ...config, phoneNumberId: String(num.id) });
                              setPhoneStatusData({ success: true, data: num });
                            }}
                            className="shrink-0 px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white font-bold cursor-pointer"
                          >
                            {isCurrent ? "Active" : "Use ID"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Live Phone Number Status Output */}
                {phoneStatusData && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] space-y-1.5 ${
                      phoneStatusData.success
                        ? "bg-zinc-900 border-zinc-700 text-zinc-200"
                        : "bg-rose-950/40 border-rose-500/40 text-rose-200"
                    }`}
                  >
                    {phoneStatusData.success && phoneStatusData.data ? (
                      <>
                        <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                          <div>
                            <span className="text-zinc-500 block">Phone Number</span>
                            <span className="font-bold text-white">
                              {phoneStatusData.data.display_phone_number || "N/A"}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500 block">Verified Name</span>
                            <span className="font-bold text-white">
                              {phoneStatusData.data.verified_name || "N/A"}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500 block">Name Status</span>
                            <span
                              className={`font-bold ${
                                phoneStatusData.data.name_status === "APPROVED" ||
                                phoneStatusData.data.name_status === "AVAILABLE_WITHOUT_REVIEW"
                                  ? "text-emerald-400"
                                  : "text-amber-300"
                              }`}
                            >
                              {phoneStatusData.data.name_status || "UNKNOWN"}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500 block">Mode / Verification</span>
                            <span className="font-bold text-zinc-200">
                              {phoneStatusData.data.account_mode || phoneStatusData.data.status || "—"} / {phoneStatusData.data.code_verification_status || "—"}
                            </span>
                          </div>
                        </div>
                        {phoneStatusData.data.display_phone_number?.includes("1555") ||
                        phoneStatusData.data.display_phone_number?.includes("1 555") ? (
                          <p className="text-[10px] text-amber-300 bg-amber-950/40 border border-amber-500/30 p-1.5 rounded">
                            ⚠️ This Phone Number ID is Meta&apos;s +1 555 test number, not your real salon number. Select your real salon Phone Number ID from Meta API Setup Step 1.
                          </p>
                        ) : null}
                        {Array.isArray(phoneStatusData.subscribedApps) && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-800 text-[10px]">
                            <span className="text-zinc-400">
                              App Webhook Subscribed:{" "}
                              <strong
                                className={
                                  phoneStatusData.subscribedApps.length > 0
                                    ? "text-emerald-400"
                                    : "text-amber-300"
                                }
                              >
                                {phoneStatusData.subscribedApps.length > 0
                                  ? `YES (${phoneStatusData.subscribedApps.length} app)`
                                  : "NO — delivery failures won't reach logs"}
                              </strong>
                            </span>
                            {phoneStatusData.subscribedApps.length === 0 && (
                              <button
                                type="button"
                                disabled={isSubscribingWebhooks}
                                onClick={handleSubscribeWebhooks}
                                className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer disabled:opacity-50"
                              >
                                {isSubscribingWebhooks ? "Subscribing..." : "Subscribe Webhooks"}
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <div>
                        <p className="font-bold">{phoneStatusData.error}</p>
                        {phoneStatusData.hint && (
                          <p className="text-[10px] text-rose-300 mt-0.5">{phoneStatusData.hint}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Step 2: 6-digit PIN Register */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-zinc-400 block">
                    2. Sync Certificate via Cloud API Register (6-Digit Two-Step Verification PIN)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={registerPin}
                      onChange={(e) => setRegisterPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="6-digit PIN (e.g. 123456)"
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={isRegistering || registerPin.length !== 6}
                      onClick={handleRegisterPhoneNumber}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold h-8 px-3 cursor-pointer disabled:opacity-50"
                    >
                      {isRegistering ? (
                        <>
                          <RefreshCw className="h-3 w-3 animate-spin mr-1" />
                          Syncing...
                        </>
                      ) : (
                        "Register & Sync"
                      )}
                    </Button>
                  </div>
                  {registerResult && (
                    <div
                      className={`p-2 rounded-lg border text-[11px] ${
                        registerResult.success
                          ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                          : "bg-rose-950/40 border-rose-500/40 text-rose-300"
                      }`}
                    >
                      <p className="font-bold">
                        {registerResult.success ? registerResult.message : registerResult.error}
                      </p>
                      {registerResult.hint && (
                        <p className="text-[10px] mt-0.5 opacity-90">{registerResult.hint}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* CUSTOM WEBHOOK FIELDS */}
          {config.provider === "custom_webhook" && (
            <div className="space-y-3 p-3 rounded-xl bg-zinc-950/80 border border-zinc-800">
              <div>
                <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                  Endpoint URL *
                </label>
                <input
                  type="url"
                  value={config.apiUrl}
                  onChange={(e) => setConfig({ ...config, apiUrl: e.target.value })}
                  placeholder="https://api.sms-gateway.com/v1/send"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                  Bearer Token / API Secret
                </label>
                <input
                  type="password"
                  value={config.apiToken}
                  onChange={(e) => setConfig({ ...config, apiToken: e.target.value })}
                  placeholder="Bearer token if required"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>
          )}

          {/* SANDBOX MODE EXPLANATION */}
          {config.provider === "mock" && (
            <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-emerald-200 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Sandbox / Simulator Mode Active
              </p>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Test full request formatting, phone normalization, character count, and message delivery flows without spending WhatsApp message credits or needing live Meta API keys.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsConfigOpen(false)}
            className="border-zinc-800 text-zinc-400 hover:text-white text-xs cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => {
              saveConfig(config);
              setIsConfigOpen(false);
            }}
            className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
          >
            Save Settings
          </Button>
        </DialogFooter>
      </Dialog>

      {/* =========================================================================
          MODAL: INSPECT RAW JSON PAYLOAD
          ========================================================================= */}
      {inspectLog && (
        <Dialog
          open={!!inspectLog}
          onOpenChange={(open) => !open && setInspectLog(null)}
          maxWidth="xl"
        >
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white flex items-center gap-2">
              <Terminal className="h-4 w-4 text-emerald-400" />
              API Response Inspector
            </DialogTitle>
          </DialogHeader>

          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 max-h-[360px] overflow-auto my-3">
            <pre className="text-[11px] font-mono text-emerald-300 whitespace-pre-wrap leading-relaxed">
              {JSON.stringify(inspectLog.responsePayload || inspectLog, null, 2)}
            </pre>
          </div>

          <DialogFooter className="flex justify-end pt-3 border-t border-zinc-800">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setInspectLog(null)}
              className="border-zinc-800 text-zinc-300 text-xs cursor-pointer"
            >
              Close
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
}
