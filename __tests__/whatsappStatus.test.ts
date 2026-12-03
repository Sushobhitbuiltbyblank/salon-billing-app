import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { POST } from "@/app/api/whatsapp/status/route";

describe("WhatsApp Phone Status & Registration API (/api/whatsapp/status)", () => {
  const originalFetch = global.fetch;
  const originalPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const originalToken = process.env.WHATSAPP_API_TOKEN;

  beforeEach(() => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_API_TOKEN;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalPhoneId) process.env.WHATSAPP_PHONE_NUMBER_ID = originalPhoneId;
    else delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    if (originalToken) process.env.WHATSAPP_API_TOKEN = originalToken;
    else delete process.env.WHATSAPP_API_TOKEN;
  });

  it("returns 400 when Phone Number ID or Access Token is missing", async () => {
    const req = new Request("http://localhost/api/whatsapp/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "check" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error).toContain("Missing Meta credentials");
  });

  it("queries Meta Graph API for display name and verification status on check", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        id: "109827364512345",
        display_phone_number: "+91 72908 28680",
        verified_name: "Belezia Salon Laxmi Nagar",
        name_status: "APPROVED",
        code_verification_status: "VERIFIED",
        status: "CONNECTED",
      }),
    });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "check",
        phoneNumberId: "109827364512345",
        apiToken: "test-token",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.name_status).toBe("APPROVED");
    expect(json.data.verified_name).toBe("Belezia Salon Laxmi Nagar");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toContain("https://graph.facebook.com/v21.0/109827364512345?fields=");
  });

  it("rejects non-6-digit PINs when registering a phone number", async () => {
    const req = new Request("http://localhost/api/whatsapp/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register",
        phoneNumberId: "109827364512345",
        apiToken: "test-token",
        pin: "123",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error).toContain("Invalid 6-digit PIN");
  });

  it("calls Meta POST /register with 6-digit PIN and returns success", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register",
        phoneNumberId: "109827364512345",
        apiToken: "test-token",
        pin: "123456",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe("https://graph.facebook.com/v21.0/109827364512345/register");
    const fetchOpts = mockFetch.mock.calls[0][1] as RequestInit;
    expect(fetchOpts.method).toBe("POST");
    expect(JSON.parse(fetchOpts.body as string)).toEqual({
      messaging_product: "whatsapp",
      pin: "123456",
    });
  });

  it("surfaces #133005 diagnostic hint when Meta rejects an incorrect PIN", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          code: 133005,
          message: "Two step verification PIN mismatch",
        },
      }),
    });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register",
        phoneNumberId: "109827364512345",
        apiToken: "test-token",
        pin: "000000",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.hint).toContain("#133005");
  });

  it("lists all phone numbers under a WABA with account_mode and name_status", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          {
            id: "1001",
            display_phone_number: "+1 555-123-4567",
            verified_name: "Test Number",
            name_status: "NONE",
            account_mode: "SANDBOX",
          },
          {
            id: "1002",
            display_phone_number: "+91 72908 28680",
            verified_name: "Belezia Salon Laxmi Nagar",
            name_status: "APPROVED",
            account_mode: "LIVE",
          },
        ],
      }),
    });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "list_numbers",
        wabaId: "999888777",
        apiToken: "test-token",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.numbers).toHaveLength(2);
    expect(json.numbers[1].name_status).toBe("APPROVED");
    expect(json.numbers[1].account_mode).toBe("LIVE");
  });

  it("subscribes app webhooks to a WABA when action is subscribe_webhooks", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    });
    global.fetch = mockFetch as any;

    const req = new Request("http://localhost/api/whatsapp/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "subscribe_webhooks",
        wabaId: "999888777",
        apiToken: "test-token",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(mockFetch.mock.calls[0][0]).toBe("https://graph.facebook.com/v21.0/999888777/subscribed_apps");
    expect((mockFetch.mock.calls[0][1] as RequestInit).method).toBe("POST");
  });
});
