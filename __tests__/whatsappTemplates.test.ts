import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { POST } from "@/app/api/whatsapp/templates/route";

describe("WhatsApp Fetch Templates API (/api/whatsapp/templates)", () => {
  const originalFetch = global.fetch;
  const originalToken = process.env.WHATSAPP_API_TOKEN;
  const originalWabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;

  beforeEach(() => {
    delete process.env.WHATSAPP_API_TOKEN;
    delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalToken) process.env.WHATSAPP_API_TOKEN = originalToken;
    else delete process.env.WHATSAPP_API_TOKEN;
    if (originalWabaId) process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = originalWabaId;
    else delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  });

  it("returns 400 when access token is missing", async () => {
    const req = new Request("http://localhost/api/whatsapp/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wabaId: "12345" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error).toContain("Missing Meta Access Token");
  });

  it("fetches message templates directly when wabaId is provided", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          {
            id: "1",
            name: "kanpeki_day",
            status: "APPROVED",
            category: "MARKETING",
            language: "en",
            components: [{ type: "HEADER", format: "IMAGE" }],
          },
          {
            id: "2",
            name: "draft_promo",
            status: "PENDING",
            category: "MARKETING",
            language: "en",
          },
        ],
      }),
    });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wabaId: "999888777", apiToken: "tok-123" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.wabaId).toBe("999888777");
    expect(json.total).toBe(2);
    expect(json.approvedCount).toBe(1);
    expect(json.approvedTemplates[0].name).toBe("kanpeki_day");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://graph.facebook.com/v21.0/999888777/message_templates?limit=100",
      expect.objectContaining({ method: "GET" })
    );
  });

  it("auto-discovers WABA ID via /me/businesses matching phoneNumberId when wabaId is omitted", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: "biz-1",
              owned_whatsapp_business_accounts: {
                data: [
                  {
                    id: "waba-discovered-123",
                    phone_numbers: { data: [{ id: "phone-555" }] },
                  },
                ],
              },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: "tpl-1",
              name: "kanpeki_day",
              status: "APPROVED",
              category: "MARKETING",
              language: "en",
            },
          ],
        }),
      });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phoneNumberId: "phone-555", apiToken: "tok-123" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.wabaId).toBe("waba-discovered-123");
    expect(json.approvedCount).toBe(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("prompts for WABA ID cleanly when auto-discovery finds no businesses", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: { message: "Permission missing" } }),
    });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phoneNumberId: "phone-555", apiToken: "tok-123" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.requiresWabaId).toBe(true);
  });
});
