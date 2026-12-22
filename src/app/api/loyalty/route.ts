import { NextResponse } from "next/server";
import {
  loadLoyaltyData,
  recordInvoiceLoyaltyStore,
  reverseAndReapplyInvoiceLoyaltyStore,
  reverseInvoiceLoyaltyStore,
  saveLoyaltySettingsStore,
} from "@/lib/loyaltyStore";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET() {
  try {
    const data = await loadLoyaltyData();
    return NextResponse.json({ success: true, ...data }, { headers: NO_CACHE_HEADERS });
  } catch (err) {
    console.error("GET /api/loyalty error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load loyalty data" },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (body.action === "save_settings" && body.settings) {
      const settings = await saveLoyaltySettingsStore(body.settings);
      return NextResponse.json({ success: true, settings }, { headers: NO_CACHE_HEADERS });
    }

    if (body.action === "record_invoice" && body.invoice) {
      const result = await recordInvoiceLoyaltyStore({
        invoice: body.invoice,
        todayStr: body.todayStr,
      });
      const data = await loadLoyaltyData();
      return NextResponse.json({ success: true, ...result, ...data }, { headers: NO_CACHE_HEADERS });
    }

    if (body.action === "reverse_and_reapply_invoice" && body.invoice) {
      const result = await reverseAndReapplyInvoiceLoyaltyStore({
        invoice: body.invoice,
        todayStr: body.todayStr,
      });
      const data = await loadLoyaltyData();
      return NextResponse.json({ success: true, ...result, ...data }, { headers: NO_CACHE_HEADERS });
    }

    if (body.action === "reverse_invoice" && body.invoiceId) {
      const result = await reverseInvoiceLoyaltyStore({
        invoiceId: body.invoiceId,
        invoiceNumber: body.invoiceNumber,
        customerId: body.customerId,
        pointValueSnapshot: body.pointValueSnapshot,
        reason: body.reason,
      });
      const data = await loadLoyaltyData();
      return NextResponse.json({ success: true, ...result, ...data }, { headers: NO_CACHE_HEADERS });
    }

    return NextResponse.json(
      { success: false, error: "Invalid loyalty action" },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/loyalty error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to process loyalty update" },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
