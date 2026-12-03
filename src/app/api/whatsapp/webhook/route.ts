import { NextRequest, NextResponse } from "next/server";
import {
  StoredWebhookEvent,
  appendRecentWebhookEvents,
  loadRecentWebhookEvents,
  updateCloudDispatchFromWebhook,
} from "@/lib/whatsappDispatchStore";

export const dynamic = "force-dynamic";

const DEFAULT_VERIFY_TOKEN = "belezia_whatsapp_webhook_2026";

export type WebhookEventRecord = StoredWebhookEvent;

const recentWebhookEvents: WebhookEventRecord[] = [];

function getAsyncDeliveryHint(code?: number): string | undefined {
  switch (code) {
    case 131047:
      return "24-Hour Customer Care Window closed (#131047): You sent a free-form text message to a recipient who has not messaged your business within the past 24 hours. Meta returns 200 OK synchronously then drops the message. Use an Approved Meta Template instead.";
    case 131042:
      return "Payment method missing or billing issue on your WhatsApp Business Account (WABA). Add a valid card in Meta Business Settings > Billing Hub & assign it to your WhatsApp Account.";
    case 131049:
      return "Meta Per-User Marketing Limit reached for this recipient. Meta blocks repeated marketing messages to protect ecosystem health. Wait 24h or test a different WhatsApp number.";
    case 131026:
      return "Message undeliverable: Recipient number is not on WhatsApp, outdated WhatsApp app, or recipient blocked business chats.";
    case 131053:
      return "Media upload/download error: Meta could not fetch the header image/media URL. Ensure the URL is publicly accessible over HTTPS without redirects or auth.";
    case 131031:
      return "WhatsApp Business Account locked or restricted (#131031). Check Meta Business Support Home and Account Quality.";
    case 131051:
      return "Unsupported message type (#131051). Verify the payload/template structure matches Meta Cloud API v21.0.";
    case 131000:
      return "Meta generic internal delivery failure (#131000). Retry sending or check Meta App Dashboard > WhatsApp > Configuration.";
    default:
      return undefined;
  }
}

function recordWebhookEvent(event: WebhookEventRecord) {
  recentWebhookEvents.unshift(event);
  if (recentWebhookEvents.length > 30) {
    recentWebhookEvents.length = 30;
  }
}

/**
 * Verification endpoint for Meta WhatsApp Business Platform webhooks
 * Meta sends: GET /api/whatsapp/webhook?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=...
 * Also serves recent webhook events for admin troubleshooting via ?recent=1
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.get("recent") === "1") {
      const persisted = await loadRecentWebhookEvents();
      const byId = new Map<string, WebhookEventRecord>();
      for (const ev of [...recentWebhookEvents, ...persisted]) {
        if (ev?.id && !byId.has(ev.id)) byId.set(ev.id, ev);
      }
      const events = Array.from(byId.values())
        .sort((a, b) => new Date(b.receivedAt || 0).getTime() - new Date(a.receivedAt || 0).getTime())
        .slice(0, 30);

      return NextResponse.json(
        {
          success: true,
          events,
        },
        {
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
          },
        }
      );
    }

    const mode = searchParams.get("hub.mode");
    const token = searchParams.get("hub.verify_token");
    const challenge = searchParams.get("hub.challenge");

    const expectedToken =
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() || DEFAULT_VERIFY_TOKEN;

    if (mode === "subscribe" && token === expectedToken) {
      console.log("[WhatsApp Webhook GET] Verification successful. Challenge:", challenge);
      // Meta expects the plain text challenge returned with HTTP 200
      return new NextResponse(challenge || "", {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }

    console.warn("[WhatsApp Webhook GET] Verification failed. Invalid mode or token mismatch:", {
      mode,
      receivedToken: token,
      expectedToken,
    });
    return new NextResponse("Forbidden", { status: 403 });
  } catch (error) {
    console.error("[WhatsApp Webhook GET] Internal Error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

/**
 * Event notification receiver for Meta WhatsApp Business Platform
 * Receives incoming messages, delivery statuses, BSUID events, template updates, etc.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Verify payload object type
    if (body.object === "whatsapp_business_account") {
      const batchToPersist: WebhookEventRecord[] = [];
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          const value = change.value;
          const field = change.field;

          console.log(`[WhatsApp Webhook POST] Received event for field: ${field}`);

          if (field === "messages") {
            // 1. Incoming messages from customers
            const messages = value.messages || [];
            for (const msg of messages) {
              const from = msg.from;
              const bsuid = msg.from_user_id || value.contacts?.[0]?.user_id;
              const msgType = msg.type;
              const textBody = msg.text?.body;
              console.log("[WhatsApp Webhook Message]", {
                from,
                bsuid,
                type: msgType,
                text: textBody,
                timestamp: msg.timestamp,
              });
              const ev: WebhookEventRecord = {
                id: msg.id || `msg-${Date.now()}`,
                receivedAt: new Date().toISOString(),
                type: "message",
                from,
                text: textBody,
              };
              recordWebhookEvent(ev);
              batchToPersist.push(ev);
            }

            // 2. Outgoing message status receipts (sent, delivered, read, failed)
            const statuses = value.statuses || [];
            for (const st of statuses) {
              const enrichedErrors = Array.isArray(st.errors)
                ? st.errors.map((e: any) => ({
                    ...e,
                    hint: getAsyncDeliveryHint(e?.code),
                  }))
                : undefined;

              const statusPayload = {
                messageId: st.id,
                recipientId: st.recipient_id,
                status: st.status,
                errors: enrichedErrors,
                pricingCategory: st.pricing?.category,
                conversationOrigin: st.conversation?.origin?.type,
                timestamp: st.timestamp,
              };

              if (st.status === "failed" || (enrichedErrors && enrichedErrors.length > 0)) {
                console.error("[WhatsApp Webhook FAILED]", JSON.stringify(statusPayload));
              } else {
                console.log("[WhatsApp Webhook Status]", statusPayload);
              }

              const ev: WebhookEventRecord = {
                id: `${st.id || "st"}-${st.status || "unknown"}-${Date.now()}`,
                receivedAt: new Date().toISOString(),
                type: "status",
                messageId: st.id,
                recipientId: st.recipient_id,
                status: st.status,
                errors: enrichedErrors,
                pricingCategory: st.pricing?.category,
                conversationOrigin: st.conversation?.origin?.type,
              };
              recordWebhookEvent(ev);
              batchToPersist.push(ev);

              try {
                const firstErr = enrichedErrors?.[0];
                const errSummary = firstErr
                  ? `#${firstErr.code || "ERR"} ${firstErr.title || firstErr.message || ""}`.trim()
                  : undefined;
                await updateCloudDispatchFromWebhook({
                  recipientId: st.recipient_id,
                  messageId: st.id,
                  status: st.status,
                  errorText: errSummary,
                });
              } catch {}
            }
          } else {
            // Capture WABA alerts (account_alerts, account_update, message_template_status_update, etc.)
            const ev: WebhookEventRecord = {
              id: `alert-${field}-${Date.now()}`,
              receivedAt: new Date().toISOString(),
              type: "alert",
              field,
              status: value?.event || value?.ban_info?.waba_ban_state || field,
              text: JSON.stringify(value).slice(0, 300),
            };
            recordWebhookEvent(ev);
            batchToPersist.push(ev);
          }
        }
      }

      if (batchToPersist.length > 0) {
        await appendRecentWebhookEvents(batchToPersist).catch(() => {});
      }

      // Meta requires immediate HTTP 200 acknowledgment to avoid 7-day retry storms
      return NextResponse.json({ status: "success" }, { status: 200 });
    }

    return NextResponse.json({ status: "ignored" }, { status: 404 });
  } catch (error) {
    console.error("[WhatsApp Webhook POST] Error processing payload:", error);
    // Return 200 so Meta does not continuously retry malformed packets
    return NextResponse.json(
      { status: "error", message: "Processed with error" },
      { status: 200 }
    );
  }
}
