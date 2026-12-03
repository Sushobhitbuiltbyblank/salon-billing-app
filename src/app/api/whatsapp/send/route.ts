import { NextResponse } from "next/server";
import { cleanPhoneNumber } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

export interface SendWhatsAppRequest {
  phone: string;
  message?: string;
  customerName?: string;
  provider?: "mock" | "meta" | "custom_webhook";
  templateName?: string;
  templateLanguage?: string;
  templateComponents?: any[];
  config?: {
    apiToken?: string;
    phoneNumberId?: string;
    apiUrl?: string;
    customHeaders?: Record<string, string>;
  };
}

function parseMetaErrorMessage(metaData: any, status: number): { error: string; hint: string } {
  const err = metaData?.error;
  const code = err?.code;
  const rawMsg = err?.message || `Meta API returned HTTP status ${status}`;

  if (code === 131047) {
    return {
      error: "WhatsApp 24-Hour Policy Window Restriction (#131047)",
      hint: "Meta prohibits sending free-form text messages to customers who have not messaged your number in the last 24 hours. Outside this window, you must send an approved WhatsApp Template message, or have the customer send a message to your business number first.",
    };
  }

  if (code === 190) {
    return {
      error: "WhatsApp Access Token Expired or Invalid (#190)",
      hint: "Your temporary Graph API token has expired. In Meta Business Manager, create a System User and generate a permanent access token with whatsapp_business_messaging permissions.",
    };
  }

  if (code === 131030) {
    return {
      error: "Recipient Phone Number Not in Allowed List (#131030)",
      hint: "Your Meta App is in Development/Test mode. You can only send messages to verified test numbers added in App Dashboard > WhatsApp > API Setup > Step 1, or you must switch your Meta App to Live mode.",
    };
  }

  if (code === 131031) {
    return {
      error: "WhatsApp Business Account Inactive or Payment Required (#131031)",
      hint: "Meta requires a payment method attached to your WhatsApp Business Account to deliver live messages. Visit Business Settings > Payments and add a card.",
    };
  }

  if (code === 131037) {
    return {
      error: "WhatsApp Display Name Needs Approval (#131037)",
      hint: "Error #131037 ('WhatsApp provided number needs display name approval') means the selected Phone Number ID is either Meta's free +1-555 WhatsApp-provided number with an unapproved display name, or your real number's certificate isn't bound yet. Open API Settings > '1. Check Status' & 'List WABA Numbers' to confirm your Phone Number ID points to your LIVE approved number and run 'Register & Sync'.",
    };
  }

  if (code === 131056) {
    return {
      error: "Phone Number Not Registered on Cloud API (#131056)",
      hint: "The Phone Number ID is not yet registered or active on the WhatsApp Business Platform. Complete Step 5 (register phone number) in the Meta dashboard.",
    };
  }

  if (code === 131058) {
    return {
      error: "Hello World Template Restricted to Meta Test Numbers (#131058)",
      hint: "Meta does not allow the sample 'hello_world' template to be sent from real registered business numbers. Since you are using your live salon phone number, you must enter the exact name of one of your own approved custom templates from WhatsApp Manager > Message Templates.",
    };
  }

  if (code === 131062) {
    return {
      error: "BSUID Recipient Not Supported for This Message (#131062)",
      hint: "Business-scoped User ID (BSUID) recipients cannot be used with dynamic pricing (bid_spec) or authentication templates. Please provide the recipient's 10-digit mobile phone number instead.",
    };
  }

  if (code === 131063) {
    return {
      error: "Marketing Templates Disabled for /messages Endpoint (#131063)",
      hint: "Your WhatsApp Business Account has migrated to the Marketing Messages API. Outbound marketing templates must be routed to the /marketing_messages endpoint. The API will automatically attempt fallback.",
    };
  }

  if (code === 132000 || code === 132001) {
    const details = err?.error_data?.details || "";
    if (details.includes("localizable_params") || rawMsg.includes("parameters does not match")) {
      return {
        error: "Template Parameter Count Mismatch (#132000)",
        hint: `Meta error: ${details}. Your approved template in WhatsApp Manager does not have this number of variable placeholders (e.g. expected 0 params, but 1 was sent). Remove all variables under Body Parameters to send as a static template.`,
      };
    }
    return {
      error: "Template Name or Language Not Found (#132000)",
      hint: "The specified message template does not exist or has not been approved in your WhatsApp Manager yet.",
    };
  }

  if (code === 132012 || err?.error_data?.details?.includes("Format mismatch")) {
    const details = err?.error_data?.details || rawMsg;
    return {
      error: "Template Header Media Required (#132012)",
      hint: `Meta error: ${details}. This template was approved with a Media Header (e.g. an Image). Under 'Header Media Type', select 'Image URL' and enter a public https:// image link before dispatching.`,
    };
  }

  return {
    error: rawMsg,
    hint: err?.error_user_msg || err?.error_data?.details || "Check your Meta Business Manager credentials.",
  };
}

export async function POST(request: Request) {
  const startTime = Date.now();
  try {
    const body: SendWhatsAppRequest = await request.json();
    const {
      phone,
      message,
      customerName,
      provider = "mock",
      templateName,
      templateLanguage,
      templateComponents,
      config,
    } = body;

    if (!phone) {
      return NextResponse.json(
        { success: false, error: "Phone number is required." },
        { status: 400 }
      );
    }

    const cleanPhone = cleanPhoneNumber(phone);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid phone number (+91 ${phone}). Please enter a valid 10-digit Indian mobile number.`,
        },
        { status: 400 }
      );
    }

    const cleanMessage = (message || "").trim();
    const isTemplate = Boolean(templateName && templateName.trim());
    if (!isTemplate && !cleanMessage) {
      return NextResponse.json(
        { success: false, error: "Message content or templateName is required." },
        { status: 400 }
      );
    }

    const formattedRecipient = `91${cleanPhone}`;
    const clickToChatUrl = `https://wa.me/${formattedRecipient}?text=${encodeURIComponent(
      cleanMessage
    )}`;

    // 1. META WHATSAPP CLOUD API PROVIDER
    if (provider === "meta") {
      const apiToken =
        config?.apiToken?.trim() || process.env.WHATSAPP_API_TOKEN?.trim();
      const phoneNumberId =
        config?.phoneNumberId?.trim() ||
        process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

      if (!apiToken || !phoneNumberId) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Missing Meta WhatsApp credentials. Please provide Access Token and Phone Number ID in configuration or environment variables.",
            hint: "You can switch to Sandbox / Simulator mode to test without live credentials.",
          },
          { status: 400 }
        );
      }

      const metaUrl = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
      const metaPayload: any = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formattedRecipient,
      };

      if (isTemplate) {
        metaPayload.type = "template";
        metaPayload.template = {
          name: templateName?.trim(),
          language: { code: templateLanguage?.trim() || "en_US" },
          ...(templateComponents && templateComponents.length > 0
            ? { components: templateComponents }
            : {}),
        };
      } else {
        metaPayload.type = "text";
        metaPayload.text = {
          preview_url: true,
          body: (message || "").trim(),
        };
      }

      try {
        const metaRes = await fetch(metaUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(metaPayload),
        });

        const metaData = await metaRes.json();
        const duration = Date.now() - startTime;

        // Auto-fallback: If Cloud API /messages rejected marketing template with #131063, route to /marketing_messages
        if (!metaRes.ok && metaData?.error?.code === 131063 && isTemplate) {
          try {
            const mmUrl = `https://graph.facebook.com/v21.0/${phoneNumberId}/marketing_messages`;
            const mmRes = await fetch(mmUrl, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${apiToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(metaPayload),
            });
            const mmData = await mmRes.json();
            if (mmRes.ok) {
              const messageId = mmData?.messages?.[0]?.id || `wamid.${Date.now()}`;
              return NextResponse.json({
                success: true,
                provider: "meta",
                endpoint: "marketing_messages",
                mode: "live",
                messageId,
                phone: cleanPhone,
                recipient: `+91 ${cleanPhone}`,
                customerName: customerName || "Customer",
                message: (message || "").trim(),
                durationMs: Date.now() - startTime,
                timestamp: new Date().toISOString(),
                responsePayload: mmData,
                clickToChatUrl,
              });
            }
          } catch {}
        }

        if (!metaRes.ok) {
          const { error: diagnosticError, hint: diagnosticHint } = parseMetaErrorMessage(
            metaData,
            metaRes.status
          );
          return NextResponse.json(
            {
              success: false,
              provider: "meta",
              error: diagnosticError,
              hint: diagnosticHint,
              details: metaData,
              durationMs: duration,
              clickToChatUrl,
            },
            { status: metaRes.status >= 500 ? 502 : 400 }
          );
        }

        const messageId = metaData?.messages?.[0]?.id || `wamid.${Date.now()}`;
        return NextResponse.json({
          success: true,
          provider: "meta",
          mode: "live",
          messageId,
          phone: cleanPhone,
          recipient: `+91 ${cleanPhone}`,
          customerName: customerName || "Customer",
          message: (message || "").trim(),
          durationMs: duration,
          timestamp: new Date().toISOString(),
          responsePayload: metaData,
          clickToChatUrl,
        });
      } catch (err: any) {
        return NextResponse.json(
          {
            success: false,
            provider: "meta",
            error: err?.message || "Failed to connect to Meta WhatsApp Cloud API.",
            durationMs: Date.now() - startTime,
            clickToChatUrl,
          },
          { status: 502 }
        );
      }
    }

    // 2. CUSTOM WEBHOOK / SMS GATEWAY PROVIDER
    if (provider === "custom_webhook") {
      const apiUrl =
        config?.apiUrl?.trim() || process.env.WHATSAPP_WEBHOOK_URL?.trim();

      if (!apiUrl) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Missing Custom Webhook URL. Please enter the endpoint URL in API configuration.",
          },
          { status: 400 }
        );
      }

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          ...(config?.customHeaders || {}),
        };
        if (config?.apiToken) {
          headers["Authorization"] = `Bearer ${config.apiToken}`;
        }

        const webhookRes = await fetch(apiUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({
            phone: cleanPhone,
            full_phone: formattedRecipient,
            customer_name: customerName || "Customer",
            message: (message || "").trim(),
            timestamp: new Date().toISOString(),
          }),
        });

        const webhookData = await webhookRes.json().catch(() => null);
        const duration = Date.now() - startTime;

        if (!webhookRes.ok) {
          return NextResponse.json(
            {
              success: false,
              provider: "custom_webhook",
              error: `Webhook returned HTTP ${webhookRes.status}`,
              details: webhookData,
              durationMs: duration,
              clickToChatUrl,
            },
            { status: 502 }
          );
        }

        return NextResponse.json({
          success: true,
          provider: "custom_webhook",
          mode: "live",
          messageId: webhookData?.id || `msg-${Date.now()}`,
          phone: cleanPhone,
          recipient: `+91 ${cleanPhone}`,
          customerName: customerName || "Customer",
          message: cleanMessage,
          durationMs: duration,
          timestamp: new Date().toISOString(),
          responsePayload: webhookData || { status: "accepted" },
          clickToChatUrl,
        });
      } catch (err: any) {
        return NextResponse.json(
          {
            success: false,
            provider: "custom_webhook",
            error: err?.message || "Failed to dispatch request to custom webhook.",
            durationMs: Date.now() - startTime,
            clickToChatUrl,
          },
          { status: 502 }
        );
      }
    }

    // 3. MOCK / SANDBOX SIMULATOR (DEFAULT FOR TESTING)
    // Simulates realistic network round-trip and generates valid response structure
    await new Promise((resolve) => setTimeout(resolve, 280));
    const simulatedMsgId = `wamid.HBgMOTE3MjkwODI4NjgwdA${Math.random()
      .toString(36)
      .substring(2, 9)
      .toUpperCase()}AA==`;

    return NextResponse.json({
      success: true,
      provider: "mock",
      mode: "sandbox",
      messageId: simulatedMsgId,
      phone: cleanPhone,
      recipient: `+91 ${cleanPhone}`,
      customerName: customerName || "Customer",
      message: cleanMessage,
      charCount: cleanMessage.length,
      durationMs: Date.now() - startTime,
      timestamp: new Date().toISOString(),
      note: "Dispatched in Simulator / Sandbox Mode. Switch to Meta Cloud API or Custom Gateway when your live credentials are ready.",
      responsePayload: {
        messaging_product: "whatsapp",
        contacts: [{ input: formattedRecipient, wa_id: formattedRecipient }],
        messages: [{ id: simulatedMsgId, message_status: "accepted" }],
      },
      clickToChatUrl,
    });
  } catch (error: any) {
    console.error("POST /api/whatsapp/send error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Internal server error occurred while sending message.",
      },
      { status: 500 }
    );
  }
}
