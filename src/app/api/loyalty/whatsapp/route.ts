import { NextResponse } from "next/server";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";
import { cleanPhoneNumber } from "@/lib/whatsapp";
import { formatLoyaltyDate, diffCalendarDays } from "@/lib/loyaltyUtils";
import { getTodayDateString } from "@/lib/membershipUtils";
import { loadLoyaltyData, logWhatsAppReminderStore } from "@/lib/loyaltyStore";
import { WhatsAppReminderType } from "@/types";

export const dynamic = "force-dynamic";

async function dispatchMetaTemplateDirect(params: {
  phone: string;
  templateName: string;
  languageCode: string;
  bodyParams: string[];
}): Promise<{ ok: boolean; messageId: string | null; error?: string }> {
  const apiToken =
    process.env.META_ACCESS_TOKEN?.trim() ||
    process.env.WHATSAPP_API_TOKEN?.trim() ||
    "";
  const phoneNumberId =
    process.env.META_PHONE_NUMBER_ID?.trim() ||
    process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() ||
    "";

  if (!apiToken || !phoneNumberId) {
    return {
      ok: false,
      messageId: null,
      error: "Meta WhatsApp Cloud API credentials (META_ACCESS_TOKEN / WHATSAPP_API_TOKEN) are not configured.",
    };
  }

  const clean = cleanPhoneNumber(params.phone);
  if (!clean || clean.length !== 10) {
    return { ok: false, messageId: null, error: "Invalid 10-digit mobile number." };
  }

  const url = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: `91${clean}`,
    type: "template",
    template: {
      name: params.templateName,
      language: { code: params.languageCode },
      components: [
        {
          type: "body",
          parameters: params.bodyParams.map((text) => ({ type: "text", text: String(text) })),
        },
      ],
    },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        messageId: null,
        error: data?.error?.message || `Meta API HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      messageId: data?.messages?.[0]?.id || null,
    };
  } catch (err: any) {
    return {
      ok: false,
      messageId: null,
      error: err?.message || "Failed to reach Meta Graph API",
    };
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const mode = body.mode || "bill_summary";
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const edgeKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      "";

    // 1. Try invoking Supabase Edge Function (`loyalty-whatsapp`) first
    if (supabaseUrl && edgeKey) {
      try {
        const edgeRes = await fetch(`${supabaseUrl}/functions/v1/loyalty-whatsapp`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${edgeKey}`,
          },
          body: JSON.stringify(body),
        });

        if (edgeRes.ok) {
          const edgeJson = await edgeRes.json();
          const refreshed = await loadLoyaltyData();
          return NextResponse.json({ ...edgeJson, via: "edge_function", ...refreshed });
        }
      } catch {
        // Fallback to direct Next.js Meta Cloud API handler below
      }
    }

    // 2. Fallback: Direct Meta Cloud API dispatch + Supabase reminder log
    const templateLang = process.env.META_TEMPLATE_LANG?.trim() || "en_US";

    if (mode === "bill_summary") {
      const customerId = body.customer_id;
      const clean = cleanPhoneNumber(body.phone);
      if (!clean || clean.length !== 10) {
        return NextResponse.json(
          { success: false, error: "Valid 10-digit phone number is required" },
          { status: 400 }
        );
      }

      const balance = Math.max(0, Math.round(Number(body.balance) || 0));
      const expiryRaw = body.expiry_date ? String(body.expiry_date).slice(0, 10) : null;

      const sendRes = await dispatchMetaTemplateDirect({
        phone: clean,
        templateName: "belezia_loyalty_bill",
        languageCode: templateLang,
        bodyParams: [
          String(body.customer_name || "Valued Guest").trim(),
          String(Math.max(0, Math.round(Number(body.points_earned) || 0))),
          String(Math.max(0, Math.round(Number(body.points_used) || 0))),
          String(Number(body.discount_inr || 0).toFixed(2)),
          String(balance),
          formatLoyaltyDate(expiryRaw) || "N/A",
        ],
      });

      if (customerId) {
        await logWhatsAppReminderStore({
          customer_id: customerId,
          reminder_type: "bill_summary",
          invoice_id: body.invoice_id || null,
          points_snapshot: balance,
          expiry_date_snapshot: expiryRaw,
          status: sendRes.ok ? "sent" : "failed",
          meta_message_id: sendRes.messageId,
        });
      }

      const refreshed = await loadLoyaltyData();
      return NextResponse.json(
        {
          success: sendRes.ok,
          via: "nextjs_meta_api",
          messageId: sendRes.messageId,
          error: sendRes.error,
          ...refreshed,
        },
        { status: sendRes.ok ? 200 : 400 }
      );
    }

    if (mode === "expiry_manual") {
      const customerId = body.customer_id;
      const loyaltyData = await loadLoyaltyData();
      const loyaltyRow = loyaltyData.customerLoyalty.find((c) => c.customer_id === customerId);

      let custName = String(body.customer_name || "Valued Guest");
      let custPhone = String(body.phone || "");

      if ((!custPhone || !custName) && isSupabaseConfigured() && supabase && customerId) {
        const { data: cust } = await supabase
          .from("customers")
          .select("name, phone")
          .eq("id", customerId)
          .maybeSingle();
        if (cust) {
          custName = cust.name || custName;
          custPhone = cust.phone || custPhone;
        }
      }

      const todayStr = getTodayDateString();
      const expiryRaw = loyaltyRow?.expiry_date || (body.expiry_date ? String(body.expiry_date).slice(0, 10) : null);
      const daysLeft = expiryRaw ? Math.max(0, diffCalendarDays(todayStr, expiryRaw)) : 0;
      const reminderType: WhatsAppReminderType =
        body.reminder_type ||
        (daysLeft <= 1 ? "expiry_1d" : daysLeft <= 7 ? "expiry_7d" : "expiry_15d");
      const balance = Math.max(0, Math.round(Number(loyaltyRow?.points_balance ?? body.points_balance) || 0));
      const rupeeValue = (balance * (loyaltyData.settings.point_value_inr || 0.05)).toFixed(2);

      const sendRes = await dispatchMetaTemplateDirect({
        phone: custPhone,
        templateName: "belezia_loyalty_expiry",
        languageCode: templateLang,
        bodyParams: [
          custName.trim(),
          String(balance),
          rupeeValue,
          String(daysLeft),
          formatLoyaltyDate(expiryRaw) || "N/A",
        ],
      });

      if (customerId) {
        await logWhatsAppReminderStore({
          customer_id: customerId,
          reminder_type: reminderType,
          invoice_id: null,
          points_snapshot: balance,
          expiry_date_snapshot: expiryRaw,
          status: sendRes.ok ? "sent" : "failed",
          meta_message_id: sendRes.messageId,
        });
      }

      const refreshed = await loadLoyaltyData();
      return NextResponse.json(
        {
          success: sendRes.ok,
          via: "nextjs_meta_api",
          reminder_type: reminderType,
          messageId: sendRes.messageId,
          error: sendRes.error,
          ...refreshed,
        },
        { status: sendRes.ok ? 200 : 400 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: "Edge function loyalty-whatsapp unavailable for automated expiry_sweep fallback.",
      },
      { status: 400 }
    );
  } catch (err: any) {
    console.error("POST /api/loyalty/whatsapp error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to send loyalty WhatsApp notification" },
      { status: 500 }
    );
  }
}
