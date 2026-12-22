// @ts-nocheck — Deno Supabase Edge Function runtime
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatIstYmd(date: Date = new Date()): string {
  // Format current calendar date in Asia/Kolkata (UTC+5:30)
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatReadableDate(dateStr?: string | null): string {
  if (!dateStr) return "N/A";
  const parts = String(dateStr).slice(0, 10).split("-").map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(isNaN)) return String(dateStr);
  const [y, m, d] = parts;
  return `${String(d).padStart(2, "0")} ${MONTH_SHORT[m - 1] || "Jan"} ${y}`;
}

function diffDays(fromYmd: string, toYmd: string): number {
  const p1 = fromYmd.slice(0, 10).split("-").map((n) => parseInt(n, 10));
  const p2 = toYmd.slice(0, 10).split("-").map((n) => parseInt(n, 10));
  if (p1.length !== 3 || p2.length !== 3 || p1.some(isNaN) || p2.some(isNaN)) return -999;
  return Math.round((Date.UTC(p2[0], p2[1] - 1, p2[2]) - Date.UTC(p1[0], p1[1] - 1, p1[2])) / 86400000);
}

function normalizePhoneForMeta(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const digits = String(rawPhone).replace(/\D/g, "");
  if (digits.length < 10) return null;
  const last10 = digits.slice(-10);
  return `91${last10}`;
}

async function sendMetaTemplate(params: {
  accessToken: string;
  phoneNumberId: string;
  to: string;
  templateName: string;
  languageCode: string;
  bodyParams: string[];
}): Promise<{ ok: boolean; messageId: string | null; error?: string }> {
  const url = `https://graph.facebook.com/v21.0/${params.phoneNumberId}/messages`;
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: params.to,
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
        Authorization: `Bearer ${params.accessToken}`,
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
  } catch (err) {
    return {
      ok: false,
      messageId: null,
      error: err instanceof Error ? err.message : "Network error calling Meta Graph API",
    };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const accessToken =
      Deno.env.get("META_ACCESS_TOKEN")?.trim() ||
      Deno.env.get("WHATSAPP_API_TOKEN")?.trim() ||
      "";
    const phoneNumberId =
      Deno.env.get("META_PHONE_NUMBER_ID")?.trim() ||
      Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim() ||
      "";
    const templateLang = Deno.env.get("META_TEMPLATE_LANG")?.trim() || "en_US";

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ success: false, error: "Supabase service credentials not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!accessToken || !phoneNumberId) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Missing META_ACCESS_TOKEN or META_PHONE_NUMBER_ID Edge Function secrets",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json().catch(() => ({}));
    const mode = body.mode || "expiry_sweep";

    // =========================================================================
    // MODE 1: BILL SUMMARY (POST-INVOICE LOYALTY NOTIFICATION)
    // Template: belezia_loyalty_bill
    // Params: {{customer_name}}, {{points_earned}}, {{points_used}}, {{discount_inr}}, {{balance}}, {{expiry_date}}
    // =========================================================================
    if (mode === "bill_summary") {
      const customerId = body.customer_id;
      const invoiceId = body.invoice_id || null;
      const phone = normalizePhoneForMeta(body.phone);
      const customerName = String(body.customer_name || "Valued Guest").trim();
      const pointsEarned = String(Math.max(0, Math.round(Number(body.points_earned) || 0)));
      const pointsUsed = String(Math.max(0, Math.round(Number(body.points_used) || 0)));
      const discountInr = String(Number(body.discount_inr || 0).toFixed(2));
      const balance = Math.max(0, Math.round(Number(body.balance) || 0));
      const expiryRaw = body.expiry_date ? String(body.expiry_date).slice(0, 10) : null;
      const expiryFormatted = formatReadableDate(expiryRaw);

      if (!phone) {
        return new Response(
          JSON.stringify({ success: false, error: "Valid 10-digit customer phone is required" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const sendResult = await sendMetaTemplate({
        accessToken,
        phoneNumberId,
        to: phone,
        templateName: "belezia_loyalty_bill",
        languageCode: templateLang,
        bodyParams: [customerName, pointsEarned, pointsUsed, discountInr, String(balance), expiryFormatted],
      });

      if (customerId) {
        await supabase.from("whatsapp_reminder_logs").insert({
          customer_id: customerId,
          reminder_type: "bill_summary",
          invoice_id: invoiceId,
          points_snapshot: balance,
          expiry_date_snapshot: expiryRaw,
          status: sendResult.ok ? "sent" : "failed",
          meta_message_id: sendResult.messageId,
        });
      }

      return new Response(
        JSON.stringify({
          success: sendResult.ok,
          mode,
          messageId: sendResult.messageId,
          error: sendResult.error,
        }),
        { status: sendResult.ok ? 200 : 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // MODE 2: MANUAL EXPIRY RESEND FOR A SINGLE CUSTOMER
    // =========================================================================
    if (mode === "expiry_manual") {
      const customerId = body.customer_id;
      if (!customerId) {
        return new Response(
          JSON.stringify({ success: false, error: "customer_id is required" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const [{ data: settingsRow }, { data: loyaltyRow }, { data: custRow }] = await Promise.all([
        supabase.from("loyalty_settings").select("*").limit(1).maybeSingle(),
        supabase.from("customer_loyalty").select("*").eq("customer_id", customerId).maybeSingle(),
        supabase.from("customers").select("id, name, phone").eq("id", customerId).maybeSingle(),
      ]);

      const pointValue = Number(settingsRow?.point_value_inr ?? 0.05);
      const phone = normalizePhoneForMeta(custRow?.phone);
      if (!phone || !loyaltyRow) {
        return new Response(
          JSON.stringify({ success: false, error: "Customer phone or loyalty record not found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const todayIst = formatIstYmd();
      const expiryRaw = loyaltyRow.expiry_date ? String(loyaltyRow.expiry_date).slice(0, 10) : null;
      const daysLeft = expiryRaw ? Math.max(0, diffDays(todayIst, expiryRaw)) : 0;
      const reminderType =
        body.reminder_type ||
        (daysLeft <= 1 ? "expiry_1d" : daysLeft <= 7 ? "expiry_7d" : "expiry_15d");
      const balance = Math.max(0, Math.round(Number(loyaltyRow.points_balance) || 0));
      const rupeeValue = (balance * pointValue).toFixed(2);

      const sendResult = await sendMetaTemplate({
        accessToken,
        phoneNumberId,
        to: phone,
        templateName: "belezia_loyalty_expiry",
        languageCode: templateLang,
        bodyParams: [
          String(custRow?.name || "Valued Guest").trim(),
          String(balance),
          rupeeValue,
          String(daysLeft),
          formatReadableDate(expiryRaw),
        ],
      });

      await supabase.from("whatsapp_reminder_logs").insert({
        customer_id: customerId,
        reminder_type: reminderType,
        invoice_id: null,
        points_snapshot: balance,
        expiry_date_snapshot: expiryRaw,
        status: sendResult.ok ? "sent" : "failed",
        meta_message_id: sendResult.messageId,
      });

      return new Response(
        JSON.stringify({
          success: sendResult.ok,
          mode,
          reminder_type: reminderType,
          messageId: sendResult.messageId,
          error: sendResult.error,
        }),
        { status: sendResult.ok ? 200 : 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // MODE 3: DAILY AUTOMATED EXPIRY SWEEP (15d, 7d, 1d milestones)
    // Template: belezia_loyalty_expiry
    // Params: {{customer_name}}, {{points_balance}}, {{rupee_value}}, {{days_left}}, {{expiry_date}}
    // =========================================================================
    const { data: settingsRow } = await supabase.from("loyalty_settings").select("*").limit(1).maybeSingle();
    if (settingsRow && settingsRow.is_active === false) {
      return new Response(
        JSON.stringify({ success: true, mode: "expiry_sweep", skipped: "Program inactive", sent: 0 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const minPoints = Math.max(0, Math.round(Number(settingsRow?.min_points_for_reminder ?? 100)));
    const pointValue = Math.max(0, Number(settingsRow?.point_value_inr ?? 0.05));
    const todayIst = formatIstYmd();

    const { data: candidates, error: candErr } = await supabase
      .from("customer_loyalty")
      .select("customer_id, points_balance, expiry_date, customers(id, name, phone)")
      .gte("points_balance", minPoints)
      .not("expiry_date", "is", null);

    if (candErr) {
      return new Response(
        JSON.stringify({ success: false, error: candErr.message }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const matched: Array<{
      customer_id: string;
      name: string;
      phone: string;
      points_balance: number;
      expiry_date: string;
      days_left: number;
      reminder_type: "expiry_15d" | "expiry_7d" | "expiry_1d";
    }> = [];

    for (const row of candidates || []) {
      const expiryRaw = String(row.expiry_date).slice(0, 10);
      const daysLeft = diffDays(todayIst, expiryRaw);
      if (daysLeft !== 15 && daysLeft !== 7 && daysLeft !== 1) continue;

      const cust = Array.isArray(row.customers) ? row.customers[0] : row.customers;
      const phone = normalizePhoneForMeta(cust?.phone);
      if (!phone) continue;

      const reminderType = daysLeft === 15 ? "expiry_15d" : daysLeft === 7 ? "expiry_7d" : "expiry_1d";
      matched.push({
        customer_id: row.customer_id,
        name: String(cust?.name || "Valued Guest").trim(),
        phone,
        points_balance: Math.round(Number(row.points_balance) || 0),
        expiry_date: expiryRaw,
        days_left: daysLeft,
        reminder_type: reminderType,
      });
    }

    let sentCount = 0;
    let skippedDuplicates = 0;
    let failedCount = 0;

    for (const item of matched) {
      // Deduplicate: check if this customer already received this milestone for this expiry_date_snapshot
      const { data: existingLog } = await supabase
        .from("whatsapp_reminder_logs")
        .select("id")
        .eq("customer_id", item.customer_id)
        .eq("reminder_type", item.reminder_type)
        .eq("expiry_date_snapshot", item.expiry_date)
        .eq("status", "sent")
        .limit(1);

      if (existingLog && existingLog.length > 0) {
        skippedDuplicates += 1;
        continue;
      }

      const rupeeValue = (item.points_balance * pointValue).toFixed(2);
      const sendResult = await sendMetaTemplate({
        accessToken,
        phoneNumberId,
        to: item.phone,
        templateName: "belezia_loyalty_expiry",
        languageCode: templateLang,
        bodyParams: [
          item.name,
          String(item.points_balance),
          rupeeValue,
          String(item.days_left),
          formatReadableDate(item.expiry_date),
        ],
      });

      await supabase.from("whatsapp_reminder_logs").insert({
        customer_id: item.customer_id,
        reminder_type: item.reminder_type,
        invoice_id: null,
        points_snapshot: item.points_balance,
        expiry_date_snapshot: item.expiry_date,
        status: sendResult.ok ? "sent" : "failed",
        meta_message_id: sendResult.messageId,
      });

      if (sendResult.ok) sentCount += 1;
      else failedCount += 1;
    }

    return new Response(
      JSON.stringify({
        success: true,
        mode: "expiry_sweep",
        todayIst,
        minPoints,
        candidatesMatched: matched.length,
        sentCount,
        skippedDuplicates,
        failedCount,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : "Unhandled loyalty-whatsapp error",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
