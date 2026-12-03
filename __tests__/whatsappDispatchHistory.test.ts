import { describe, it, expect, beforeEach } from "vitest";
import { GET, POST, DELETE } from "@/app/api/whatsapp/dispatch-history/route";
import { mergeDispatchMaps } from "@/lib/whatsappDispatchTypes";

describe("WhatsApp Dispatch History Persistence (/api/whatsapp/dispatch-history)", () => {
  beforeEach(async () => {
    await DELETE(new Request("http://localhost/api/whatsapp/dispatch-history?all=1", { method: "DELETE" }));
  });

  it("merges dispatch maps keeping newer timestamp records", () => {
    const older = {
      "9811111111": {
        phone: "9811111111",
        status: "failed" as const,
        error: "Temp failure",
        updatedAt: "2026-12-03T10:00:00Z",
        attempts: 1,
      },
    };
    const newer = [
      {
        phone: "+91 98111-11111",
        status: "sent" as const,
        templateName: "kanpeki_day",
        updatedAt: "2026-12-03T11:00:00Z",
        attempts: 2,
      },
    ];
    const merged = mergeDispatchMaps(older, newer);
    expect(merged["9811111111"].status).toBe("sent");
    expect(merged["9811111111"].attempts).toBe(2);
    expect(merged["9811111111"].templateName).toBe("kanpeki_day");
  });

  it("persists sent and failed customer records and retrieves them via GET", async () => {
    const postReq = new Request("http://localhost/api/whatsapp/dispatch-history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        records: [
          {
            phone: "9811111111",
            customerName: "Aarav Sharma",
            status: "sent",
            templateName: "kanpeki_day",
            provider: "meta",
            updatedAt: "2026-12-03T12:00:00Z",
            attempts: 1,
          },
          {
            phone: "9822222222",
            customerName: "Priya Verma",
            status: "failed",
            error: "#131042 Business eligibility payment issue",
            updatedAt: "2026-12-03T12:01:00Z",
            attempts: 1,
          },
        ],
      }),
    });

    const postRes = await POST(postReq);
    expect(postRes.status).toBe(200);

    const getRes = await GET();
    expect(getRes.status).toBe(200);
    const json = await getRes.json();
    expect(json.success).toBe(true);
    expect(json.records["9811111111"].status).toBe("sent");
    expect(json.records["9822222222"].status).toBe("failed");
    expect(json.records["9822222222"].error).toContain("131042");
  });

  it("resets individual phone back to not_sent while keeping others intact", async () => {
    await POST(
      new Request("http://localhost/api/whatsapp/dispatch-history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          records: [
            {
              phone: "9811111111",
              status: "sent",
              updatedAt: "2026-12-03T12:00:00Z",
              attempts: 1,
            },
            {
              phone: "9822222222",
              status: "failed",
              updatedAt: "2026-12-03T12:00:00Z",
              attempts: 1,
            },
          ],
        }),
      })
    );

    const delRes = await DELETE(
      new Request("http://localhost/api/whatsapp/dispatch-history?phone=9822222222", {
        method: "DELETE",
      })
    );
    expect(delRes.status).toBe(200);
    const json = await delRes.json();
    expect(json.records["9811111111"]?.status).toBe("sent");
    expect(json.records["9822222222"]).toBeUndefined();
  });
});
