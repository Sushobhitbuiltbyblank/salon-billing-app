import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface StatusActionRequest {
  action: "check" | "register" | "list_numbers" | "subscribe_webhooks";
  phoneNumberId?: string;
  wabaId?: string;
  apiToken?: string;
  pin?: string;
}

export async function POST(request: Request) {
  try {
    const body: StatusActionRequest = await request.json();
    const { action, pin } = body;

    const phoneNumberId =
      body.phoneNumberId?.trim() || process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    const wabaId =
      body.wabaId?.trim() || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
    const apiToken =
      body.apiToken?.trim() || process.env.WHATSAPP_API_TOKEN?.trim();

    if (action === "list_numbers") {
      if (!wabaId || !apiToken) {
        return NextResponse.json(
          {
            success: false,
            error: "Missing WABA ID or Access Token.",
            hint: "Enter your WhatsApp Business Account ID (WABA ID) and Access Token in API Settings to list all phone numbers.",
          },
          { status: 400 }
        );
      }

      const fields = [
        "id",
        "display_phone_number",
        "verified_name",
        "name_status",
        "code_verification_status",
        "quality_rating",
        "status",
        "account_mode",
      ].join(",");

      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
        wabaId
      )}/phone_numbers?fields=${fields}`;

      const metaRes = await fetch(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiToken}` },
      });
      const metaData = await metaRes.json();

      if (!metaRes.ok) {
        return NextResponse.json(
          {
            success: false,
            error:
              metaData?.error?.message ||
              `Meta Graph API returned HTTP ${metaRes.status}`,
            hint:
              metaData?.error?.error_user_msg ||
              "Verify your WABA ID and ensure your token includes whatsapp_business_management.",
            details: metaData,
          },
          { status: metaRes.status >= 500 ? 502 : 400 }
        );
      }

      return NextResponse.json({
        success: true,
        action: "list_numbers",
        numbers: Array.isArray(metaData?.data) ? metaData.data : [],
      });
    }

    if (action === "subscribe_webhooks") {
      if (!wabaId || !apiToken) {
        return NextResponse.json(
          {
            success: false,
            error: "Missing WABA ID or Access Token.",
            hint: "Enter your WhatsApp Business Account ID (WABA ID) and Access Token in API Settings before subscribing webhooks.",
          },
          { status: 400 }
        );
      }

      const subUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(wabaId)}/subscribed_apps`;
      const subRes = await fetch(subUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiToken}` },
      });
      const subData = await subRes.json();

      if (!subRes.ok) {
        return NextResponse.json(
          {
            success: false,
            error: subData?.error?.message || `Meta returned HTTP ${subRes.status}`,
            hint:
              subData?.error?.error_user_msg ||
              "Verify your Callback URL and Verify Token in Meta App Dashboard > WhatsApp > Configuration first.",
            details: subData,
          },
          { status: subRes.status >= 500 ? 502 : 400 }
        );
      }

      return NextResponse.json({
        success: true,
        action: "subscribe_webhooks",
        message: "Webhook subscription active! Your WABA will now push delivery receipts & failures to this app.",
        data: subData,
      });
    }

    if (!phoneNumberId || !apiToken) {
      return NextResponse.json(
        {
          success: false,
          error: "Missing Meta credentials.",
          hint: "Please enter both Phone Number ID and Access Token in API Settings before checking status or registering.",
        },
        { status: 400 }
      );
    }

    if (action === "check") {
      const fields = [
        "id",
        "display_phone_number",
        "verified_name",
        "name_status",
        "code_verification_status",
        "quality_rating",
        "status",
        "account_mode",
      ].join(",");

      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
        phoneNumberId
      )}?fields=${fields}`;

      const metaRes = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiToken}`,
        },
      });

      const metaData = await metaRes.json();

      if (!metaRes.ok) {
        return NextResponse.json(
          {
            success: false,
            error:
              metaData?.error?.message ||
              `Meta Graph API returned HTTP ${metaRes.status}`,
            hint:
              metaData?.error?.error_user_msg ||
              metaData?.error?.error_data?.details ||
              "Verify your Phone Number ID and Access Token permissions (whatsapp_business_management).",
            details: metaData,
          },
          { status: metaRes.status >= 500 ? 502 : 400 }
        );
      }

      let wabaHealth: any = null;
      let subscribedApps: any[] | null = null;
      if (wabaId) {
        try {
          const [wabaRes, subRes] = await Promise.all([
            fetch(
              `https://graph.facebook.com/v21.0/${encodeURIComponent(
                wabaId
              )}?fields=id,name,account_review_status,business_verification_status,currency`,
              { headers: { Authorization: `Bearer ${apiToken}` } }
            ),
            fetch(
              `https://graph.facebook.com/v21.0/${encodeURIComponent(wabaId)}/subscribed_apps`,
              { headers: { Authorization: `Bearer ${apiToken}` } }
            ),
          ]);
          if (wabaRes.ok) {
            wabaHealth = await wabaRes.json();
          }
          if (subRes.ok) {
            const subJson = await subRes.json();
            subscribedApps = Array.isArray(subJson?.data) ? subJson.data : [];
          }
        } catch {}
      }

      return NextResponse.json({
        success: true,
        action: "check",
        data: metaData,
        ...(wabaHealth ? { wabaHealth } : {}),
        ...(subscribedApps !== null ? { subscribedApps } : {}),
      });
    }

    if (action === "register") {
      const cleanPin = (pin || "").trim();
      if (!/^\d{6}$/.test(cleanPin)) {
        return NextResponse.json(
          {
            success: false,
            error: "Invalid 6-digit PIN.",
            hint: "Enter your existing 6-digit Two-Step Verification PIN for this WhatsApp Business number (or choose any 6 digits like 123456 if not set yet).",
          },
          { status: 400 }
        );
      }

      const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
        phoneNumberId
      )}/register`;

      const metaRes = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          pin: cleanPin,
        }),
      });

      const metaData = await metaRes.json();

      if (!metaRes.ok) {
        const errCode = metaData?.error?.code;
        let hint =
          metaData?.error?.error_user_msg ||
          metaData?.error?.error_data?.details ||
          "Check your 6-digit PIN and verify your Display Name is approved in WhatsApp Manager.";

        if (errCode === 131037) {
          hint =
            "Meta's runtime API still sees the display name as unapproved for this Phone Number ID. Double-check that your Phone Number ID matches your approved salon number (not a duplicate or test number), or raise a support ticket with the fbtrace_id.";
        } else if (errCode === 133005) {
          hint =
            "Incorrect Two-Step Verification PIN (#133005). Enter the exact 6-digit PIN you previously configured for this number, or reset/disable Two-Step Verification in WhatsApp Manager > Phone Numbers > Settings.";
        }

        return NextResponse.json(
          {
            success: false,
            error:
              metaData?.error?.message ||
              `Meta register endpoint returned HTTP ${metaRes.status}`,
            hint,
            details: metaData,
          },
          { status: metaRes.status >= 500 ? 502 : 400 }
        );
      }

      return NextResponse.json({
        success: true,
        action: "register",
        message:
          "Phone number registered and display name certificate synced with Meta Cloud API!",
        data: metaData,
      });
    }

    return NextResponse.json(
      { success: false, error: "Unsupported action. Expected 'check' or 'register'." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("POST /api/whatsapp/status error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Internal server error" },
      { status: 500 }
    );
  }
}
