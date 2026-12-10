import { NextResponse } from "next/server";
import {
  WheelInventoryItem,
  DEFAULT_WHEEL_INVENTORY,
  DEFAULT_KANPEKI_INVENTORY,
  DEFAULT_KANPEKI_CONFIG,
  BrandPreset,
} from "@/types/rewards";
import {
  loadCloudWheelInventory,
  saveCloudWheelInventory,
  sanitizeWheelInventory,
  loadCloudSpinSettings,
  saveCloudSpinSettings,
  saveCloudCustomBrand,
  deleteCloudCustomBrand,
  decrementCloudWheelInventory,
} from "@/lib/spinCloudStore";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function isFacewashItem(item: { id?: string; title?: string } | null | undefined): boolean {
  if (!item) return false;
  if (
    item.id === "00000000-0000-0000-0000-000000000202" ||
    item.id === "prize-loreal-facewash" ||
    item.id?.includes("facewash")
  ) {
    return true;
  }
  const clean = (item.title || "").toLowerCase().replace(/[\s\-_]/g, "");
  return clean.includes("facewash") || clean.includes("facecleaner");
}

// GET: Fetch current wheel pool stocks inventory (central source of truth across all devices)
export async function GET() {
  try {
    const [items, spinSettings] = await Promise.all([
      loadCloudWheelInventory(),
      loadCloudSpinSettings(),
    ]);
    const isSpinActive = Boolean(spinSettings.is_spin_active);
    const brandConfig = {
      ...(spinSettings.brand_config || DEFAULT_KANPEKI_CONFIG),
      isSpinActive,
    };
    if (brandConfig.eventDate && brandConfig.eventDate.includes("November 28")) {
      brandConfig.eventDate = "Saturday, December 5, 2026";
    }
    return NextResponse.json(
      {
        success: true,
        items,
        count: items.length,
        is_spin_active: isSpinActive,
        brand_config: brandConfig,
        custom_brands: spinSettings.custom_brands || [],
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/wheel-inventory error:", err);
    return NextResponse.json(
      {
        success: false,
        items: DEFAULT_KANPEKI_INVENTORY,
        count: DEFAULT_KANPEKI_INVENTORY.length,
        is_spin_active: false,
        brand_config: { ...DEFAULT_KANPEKI_CONFIG, isSpinActive: false },
        custom_brands: [],
      },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

// POST: Upsert a single item, update spin status, update brand config, or replace entire pool stock inventory
export async function POST(request: Request) {
  try {
    const body = await request.json();

    // 00. Create / update / delete custom brand preset
    if (body.action === "save_custom_brand" && body.brand && typeof body.brand === "object") {
      const brand: BrandPreset = body.brand;
      const customBrands = await saveCloudCustomBrand(brand);
      return NextResponse.json(
        { success: true, brand, custom_brands: customBrands },
        { headers: NO_CACHE_HEADERS }
      );
    }

    if (body.action === "delete_custom_brand" && body.brandId) {
      const customBrands = await deleteCloudCustomBrand(String(body.brandId));
      return NextResponse.json(
        { success: true, custom_brands: customBrands },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // 0. Update brand configuration & rules
    if (body.brand_config && typeof body.brand_config === "object") {
      const nextActive =
        typeof body.is_spin_active === "boolean"
          ? body.is_spin_active
          : typeof body.brand_config.isSpinActive === "boolean"
          ? body.brand_config.isSpinActive
          : undefined;
      const normalizedBrand =
        nextActive !== undefined
          ? { ...body.brand_config, isSpinActive: nextActive }
          : body.brand_config;

      await saveCloudSpinSettings({
        brand_config: normalizedBrand,
        is_spin_active: nextActive,
        custom_brands: Array.isArray(body.custom_brands) ? body.custom_brands : undefined,
      });

      // If items were also sent with brand config, save them as well
      let savedItems: WheelInventoryItem[] | undefined;
      if (Array.isArray(body.items)) {
        const sanitized = sanitizeWheelInventory(body.items);
        savedItems = await saveCloudWheelInventory(sanitized);
      }

      return NextResponse.json(
        {
          success: true,
          brand_config: normalizedBrand,
          is_spin_active: nextActive,
          items: savedItems,
        },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // 0b. Direct stock decrement
    if (body.action === "decrement" && body.itemId) {
      const updated = await decrementCloudWheelInventory(body.itemId);
      return NextResponse.json(
        { success: Boolean(updated), item: updated },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // 0c. Update public spin the wheel game active status
    if (typeof body.is_spin_active === "boolean") {
      await saveCloudSpinSettings({ is_spin_active: body.is_spin_active });
      return NextResponse.json(
        { success: true, is_spin_active: body.is_spin_active },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // 1. Bulk replace (e.g. reset to default or batch update)
    if (Array.isArray(body.items)) {
      const sanitized = sanitizeWheelInventory(body.items);
      const saved = await saveCloudWheelInventory(sanitized);
      return NextResponse.json({ success: true, items: saved }, { headers: NO_CACHE_HEADERS });
    }

    // 2. Single item upsert
    if (body.item && typeof body.item === "object") {
      const target: WheelInventoryItem = body.item;
      if (isFacewashItem(target)) {
        // Reject saving facewash
        const current = await loadCloudWheelInventory();
        return NextResponse.json({ success: true, items: current }, { headers: NO_CACHE_HEADERS });
      }

      const current = await loadCloudWheelInventory();
      const idx = current.findIndex((i) => i.id === target.id);
      if (idx >= 0) {
        current[idx] = { ...current[idx], ...target };
      } else {
        current.push(target);
      }

      const saved = await saveCloudWheelInventory(current);
      return NextResponse.json({ success: true, items: saved }, { headers: NO_CACHE_HEADERS });
    }

    return NextResponse.json(
      { success: false, error: "Invalid payload" },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/wheel-inventory error:", err);
    return NextResponse.json(
      { success: false, error: "Server error" },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

// DELETE: Delete an item from pool stock inventory by ID or title
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const title = searchParams.get("title");

    let payloadId = id;
    if (!payloadId) {
      try {
        const body = await request.json();
        payloadId = body.id;
      } catch {}
    }

    const current = await loadCloudWheelInventory();
    const remaining = current.filter((it) => {
      if (payloadId && it.id === payloadId) return false;
      if (title && it.title.toLowerCase().trim() === title.toLowerCase().trim()) return false;
      if (isFacewashItem(it)) return false;
      return true;
    });

    const saved = await saveCloudWheelInventory(remaining);
    return NextResponse.json(
      { success: true, items: saved, remainingCount: saved.length },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (err) {
    console.error("DELETE /api/wheel-inventory error:", err);
    return NextResponse.json(
      { success: false, error: "Failed to delete item" },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

