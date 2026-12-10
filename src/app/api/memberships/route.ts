import { NextResponse } from "next/server";
import {
  DuplicateMembershipError,
  createOrRenewMembershipStore,
  deleteMembershipRuleStore,
  deleteMembershipStore,
  loadMembershipData,
  saveMembershipSettingsStore,
  upsertMembershipRuleStore,
} from "@/lib/membershipStore";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET() {
  try {
    const data = await loadMembershipData();
    return NextResponse.json({ success: true, ...data }, { headers: NO_CACHE_HEADERS });
  } catch (err) {
    console.error("GET /api/memberships error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to load membership data" },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (body.action === "save_settings" && body.settings) {
      const settings = await saveMembershipSettingsStore(body.settings);
      return NextResponse.json({ success: true, settings }, { headers: NO_CACHE_HEADERS });
    }

    if (body.action === "upsert_rule" && body.rule?.service_id) {
      const rules = await upsertMembershipRuleStore(body.rule);
      return NextResponse.json({ success: true, rules }, { headers: NO_CACHE_HEADERS });
    }

    if (body.action === "delete_rule" && (body.service_id || body.id)) {
      const rules = await deleteMembershipRuleStore(body.service_id || body.id);
      return NextResponse.json({ success: true, rules }, { headers: NO_CACHE_HEADERS });
    }

    if (body.action === "allot_membership" && body.membership?.customer_id) {
      const res = await createOrRenewMembershipStore(body.membership);
      return NextResponse.json({ success: true, ...res }, { headers: NO_CACHE_HEADERS });
    }

    if (body.action === "delete_membership" && body.id) {
      const memberships = await deleteMembershipStore(body.id);
      return NextResponse.json({ success: true, memberships }, { headers: NO_CACHE_HEADERS });
    }

    return NextResponse.json(
      { success: false, error: "Invalid action" },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  } catch (err) {
    if (err instanceof DuplicateMembershipError) {
      return NextResponse.json(
        {
          success: false,
          error: err.message,
          existingMembership: err.existingMembership,
        },
        { status: 409, headers: NO_CACHE_HEADERS }
      );
    }
    console.error("POST /api/memberships error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to save membership update" },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}
