import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/whatsapp/webhook/route";

const DEFAULT_VERIFY_TOKEN = "belezia_whatsapp_webhook_2026";

describe("WhatsApp Webhook Endpoint (/api/whatsapp/webhook)", () => {
  const originalEnv = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;

  beforeEach(() => {
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  });

  afterEach(() => {
    if (originalEnv) {
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = originalEnv;
    } else {
      delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    }
  });

  describe("GET Verification", () => {
    it("successfully verifies challenge with default token", async () => {
      const challenge = "1158201444";
      const url = `https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${DEFAULT_VERIFY_TOKEN}&hub.challenge=${challenge}`;
      const req = new NextRequest(url, { method: "GET" });

      const res = await GET(req);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toBe(challenge);
    });

    it("successfully verifies challenge with custom env token", async () => {
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = "custom_secret_token_123";
      const challenge = "99887766";
      const url = `https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=custom_secret_token_123&hub.challenge=${challenge}`;
      const req = new NextRequest(url, { method: "GET" });

      const res = await GET(req);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toBe(challenge);
    });

    it("rejects verification when token does not match", async () => {
      const url = `https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong_token&hub.challenge=123`;
      const req = new NextRequest(url, { method: "GET" });

      const res = await GET(req);
      expect(res.status).toBe(403);
    });

    it("rejects verification when hub.mode is not subscribe", async () => {
      const url = `https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook?hub.mode=other&hub.verify_token=${DEFAULT_VERIFY_TOKEN}&hub.challenge=123`;
      const req = new NextRequest(url, { method: "GET" });

      const res = await GET(req);
      expect(res.status).toBe(403);
    });
  });

  describe("POST Notifications", () => {
    it("accepts incoming message event and responds 200 OK", async () => {
      const payload = {
        object: "whatsapp_business_account",
        entry: [
          {
            id: "102290129340398",
            changes: [
              {
                value: {
                  messaging_product: "whatsapp",
                  metadata: {
                    display_phone_number: "15550783881",
                    phone_number_id: "106540352242922",
                  },
                  contacts: [
                    {
                      profile: { name: "Sheena Nelson" },
                      wa_id: "16505551234",
                      user_id: "US.13491208655302741918",
                    },
                  ],
                  messages: [
                    {
                      from: "16505551234",
                      from_user_id: "US.13491208655302741918",
                      id: "wamid.HBgLMTY1MDM4Nzk0MzkVAgASGBQzQTRBNjU5OUFFRTAzODEwMTQ0RgA=",
                      timestamp: "1749416383",
                      type: "text",
                      text: { body: "Hello Belezia Salon!" },
                    },
                  ],
                },
                field: "messages",
              },
            ],
          },
        ],
      };

      const req = new NextRequest("https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.status).toBe("success");
    });

    it("records failed status webhook errors (#131042) with diagnostic hint and exposes via ?recent=1", async () => {
      const payload = {
        object: "whatsapp_business_account",
        entry: [
          {
            id: "102290129340398",
            changes: [
              {
                value: {
                  messaging_product: "whatsapp",
                  statuses: [
                    {
                      id: "wamid.HBgMOTE4ODAyODA5Njc5",
                      status: "failed",
                      timestamp: "1764743600",
                      recipient_id: "918802809679",
                      errors: [
                        {
                          code: 131042,
                          title: "Business eligibility payment issue",
                        },
                      ],
                    },
                  ],
                },
                field: "messages",
              },
            ],
          },
        ],
      };

      const postReq = new NextRequest("https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      });

      const postRes = await POST(postReq);
      expect(postRes.status).toBe(200);

      const getReq = new NextRequest("https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook?recent=1", {
        method: "GET",
      });
      const getRes = await GET(getReq);
      expect(getRes.status).toBe(200);
      const getJson = await getRes.json();
      expect(getJson.success).toBe(true);
      const latestFailed = getJson.events.find((e: any) => e.messageId === "wamid.HBgMOTE4ODAyODA5Njc5");
      expect(latestFailed).toBeDefined();
      expect(latestFailed.status).toBe("failed");
      expect(latestFailed.errors[0].code).toBe(131042);
      expect(latestFailed.errors[0].hint).toContain("Payment method missing");
    });

    it("surfaces #131047 24-hour window async hint for post-200 free-form text failures", async () => {
      const payload = {
        object: "whatsapp_business_account",
        entry: [
          {
            id: "102290129340398",
            changes: [
              {
                value: {
                  messaging_product: "whatsapp",
                  statuses: [
                    {
                      id: "wamid.HBgMOTE5ODk5NjA4NTAz",
                      status: "failed",
                      timestamp: "1764743650",
                      recipient_id: "919899608503",
                      errors: [
                        {
                          code: 131047,
                          title: "Re-engagement message",
                        },
                      ],
                    },
                  ],
                },
                field: "messages",
              },
            ],
          },
        ],
      };

      const postReq = new NextRequest("https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      });
      const postRes = await POST(postReq);
      expect(postRes.status).toBe(200);

      const getRes = await GET(
        new NextRequest("https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook?recent=1")
      );
      const getJson = await getRes.json();
      const ev = getJson.events.find((e: any) => e.messageId === "wamid.HBgMOTE5ODk5NjA4NTAz");
      expect(ev).toBeDefined();
      expect(ev.errors[0].code).toBe(131047);
      expect(ev.errors[0].hint).toContain("Approved Meta Template");
    });

    it("returns 404 for unknown object type", async () => {
      const req = new NextRequest("https://belezia-salon-billing-app.vercel.app/api/whatsapp/webhook", {
        method: "POST",
        body: JSON.stringify({ object: "instagram" }),
        headers: { "Content-Type": "application/json" },
      });

      const res = await POST(req);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.status).toBe("ignored");
    });
  });
});
