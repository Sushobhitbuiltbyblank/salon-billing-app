import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface FetchTemplatesRequest {
  wabaId?: string;
  phoneNumberId?: string;
  apiToken?: string;
}

async function discoverWabaId(
  apiToken: string,
  targetPhoneNumberId?: string
): Promise<string | null> {
  try {
    const fields =
      "id,name,owned_whatsapp_business_accounts{id,name,phone_numbers{id}},client_whatsapp_business_accounts{id,name,phone_numbers{id}}";
    const url = `https://graph.facebook.com/v21.0/me/businesses?fields=${encodeURIComponent(
      fields
    )}`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    if (!res.ok) return null;

    const json = await res.json();
    const businesses = json?.data || [];
    const candidateWabas: Array<{ id: string; phoneIds: string[] }> = [];

    for (const biz of businesses) {
      const owned = biz?.owned_whatsapp_business_accounts?.data || [];
      const client = biz?.client_whatsapp_business_accounts?.data || [];
      for (const waba of [...owned, ...client]) {
        if (!waba?.id) continue;
        const phones = (waba?.phone_numbers?.data || []).map((p: any) => String(p.id));
        candidateWabas.push({ id: String(waba.id), phoneIds: phones });
      }
    }

    if (targetPhoneNumberId) {
      const matched = candidateWabas.find((w) =>
        w.phoneIds.includes(targetPhoneNumberId.trim())
      );
      if (matched) return matched.id;
    }

    return candidateWabas[0]?.id || null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body: FetchTemplatesRequest = await request.json();

    const apiToken =
      body.apiToken?.trim() || process.env.WHATSAPP_API_TOKEN?.trim();
    const phoneNumberId =
      body.phoneNumberId?.trim() || process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    let wabaId =
      body.wabaId?.trim() || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();

    if (!apiToken) {
      return NextResponse.json(
        {
          success: false,
          error: "Missing Meta Access Token.",
          hint: "Enter your Permanent Access Token in API Settings before fetching templates.",
        },
        { status: 400 }
      );
    }

    if (!wabaId) {
      const discovered = await discoverWabaId(apiToken, phoneNumberId);
      if (discovered) {
        wabaId = discovered;
      }
    }

    if (!wabaId) {
      return NextResponse.json(
        {
          success: false,
          requiresWabaId: true,
          error: "WhatsApp Business Account ID (WABA ID) is required.",
          hint: "Copy your 'WhatsApp Business Account ID' from Meta App Dashboard > WhatsApp > API Setup (located right next to Phone Number ID) and paste it into API Settings.",
        },
        { status: 400 }
      );
    }

    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(
      wabaId
    )}/message_templates?limit=100`;

    const metaRes = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiToken}`,
      },
    });

    const metaData = await metaRes.json();

    if (!metaRes.ok) {
      const err = metaData?.error;
      return NextResponse.json(
        {
          success: false,
          error: err?.message || `Meta Graph API returned HTTP ${metaRes.status}`,
          hint:
            err?.code === 190
              ? "Your Meta Access Token is expired or invalid. Generate a new System User token."
              : err?.error_user_msg ||
                "Verify your WABA ID and ensure your token includes whatsapp_business_management permission.",
          details: metaData,
        },
        { status: metaRes.status >= 500 ? 502 : 400 }
      );
    }

    const templates = Array.isArray(metaData?.data) ? metaData.data : [];
    const approvedTemplates = templates.filter(
      (t: any) => String(t.status || "").toUpperCase() === "APPROVED"
    );

    return NextResponse.json({
      success: true,
      wabaId,
      templates,
      approvedTemplates,
      total: templates.length,
      approvedCount: approvedTemplates.length,
    });
  } catch (error: any) {
    console.error("POST /api/whatsapp/templates error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Internal server error" },
      { status: 500 }
    );
  }
}
