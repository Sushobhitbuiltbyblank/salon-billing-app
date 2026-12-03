import { NextResponse } from "next/server";
import {
  WhatsAppDispatchRecord,
  loadCloudDispatchMap,
  removeCloudDispatchPhones,
  upsertCloudDispatchRecords,
} from "@/lib/whatsappDispatchStore";

export const dynamic = "force-dynamic";

const NO_CACHE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function GET() {
  try {
    const records = await loadCloudDispatchMap();
    return NextResponse.json({ success: true, records }, { headers: NO_CACHE });
  } catch (error: any) {
    console.error("GET /api/whatsapp/dispatch-history error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load dispatch history" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const records: WhatsAppDispatchRecord[] = Array.isArray(body?.records)
      ? body.records
      : body?.record
      ? [body.record]
      : [];

    if (records.length === 0) {
      return NextResponse.json(
        { success: false, error: "Expected 'records' array or 'record' object." },
        { status: 400 }
      );
    }

    const updatedMap = await upsertCloudDispatchRecords(records);
    return NextResponse.json({ success: true, records: updatedMap }, { headers: NO_CACHE });
  } catch (error: any) {
    console.error("POST /api/whatsapp/dispatch-history error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to persist dispatch history" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const phoneParam = searchParams.get("phone");
    const phonesParam = searchParams.get("phones");
    const clearAll = searchParams.get("all") === "1";

    if (clearAll) {
      const records = await removeCloudDispatchPhones();
      return NextResponse.json({ success: true, records }, { headers: NO_CACHE });
    }

    const targets: string[] = [];
    if (phoneParam) targets.push(phoneParam);
    if (phonesParam) targets.push(...phonesParam.split(",").filter(Boolean));

    if (targets.length === 0) {
      return NextResponse.json(
        { success: false, error: "Specify ?phone=... or ?all=1 to clear records." },
        { status: 400 }
      );
    }

    const records = await removeCloudDispatchPhones(targets);
    return NextResponse.json({ success: true, records }, { headers: NO_CACHE });
  } catch (error: any) {
    console.error("DELETE /api/whatsapp/dispatch-history error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to reset dispatch history" },
      { status: 500 }
    );
  }
}
