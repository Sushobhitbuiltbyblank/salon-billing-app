import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEFAULT_VERIFY_TOKEN = "belezia_whatsapp_webhook_2026";

/**
 * Verification endpoint for Meta WhatsApp Business Platform webhooks
 * Meta sends: GET /api/whatsapp/webhook?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=...
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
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
            }

            // 2. Outgoing message status receipts (sent, delivered, read)
            const statuses = value.statuses || [];
            for (const st of statuses) {
              console.log("[WhatsApp Webhook Status]", {
                messageId: st.id,
                recipientId: st.recipient_id,
                status: st.status,
                pricingCategory: st.pricing?.category,
                conversationOrigin: st.conversation?.origin?.type,
                timestamp: st.timestamp,
              });
            }
          }
        }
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
