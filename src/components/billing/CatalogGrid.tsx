"use client";

import React, { useState, useMemo } from "react";
import { useApp } from "@/context/AppContext";
import { CatalogItem } from "@/types";
import {
  Search,
  Sparkles,
  Clock,
  Package as PackageIcon,
  Plus,
  Scissors,
  Palette,
  Hand,
  UserCheck,
  Droplets,
  Check,
  Layers,
  AlertTriangle,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { unifyCustomerList } from "@/lib/customerUtils";
import {
  checkMembershipPurchaseEligibility,
  formatMembershipDate,
  isSalonMembershipItem,
} from "@/lib/membershipUtils";

export function CatalogGrid() {
  const {
    catalog,
    categories,
    addDraftItem,
    draftItems,
    draftCustomer,
    memberships,
    customers,
    settings,
    invoices,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState<"all" | "service" | "package" | "product">("all");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");
  const [membershipWarning, setMembershipWarning] = useState<string | null>(null);

  const allCustomers = useMemo(() => unifyCustomerList(customers, invoices), [customers, invoices]);
  const draftCustomerMembershipStatus = useMemo(
    () =>
      checkMembershipPurchaseEligibility({
        customer: draftCustomer,
        memberships,
        allCustomers,
      }),
    [draftCustomer, memberships, allCustomers]
  );

  const handleCatalogItemClick = (item: CatalogItem) => {
    if (isSalonMembershipItem(item)) {
      if (!draftCustomerMembershipStatus.allowed) {
        const msg =
          draftCustomerMembershipStatus.reason ||
          "Customer already has a Salon Membership.";
        setMembershipWarning(msg);
        setTimeout(() => setMembershipWarning(null), 5000);
        return;
      }
      if (getItemCountInCart(item.id) >= 1) {
        setMembershipWarning("Only 1 Salon Membership item can be added per invoice.");
        setTimeout(() => setMembershipWarning(null), 3500);
        return;
      }
    }
    setMembershipWarning(null);
    addDraftItem(item);
  };

  // Pre-calculate sales count (total quantity sold) and revenue for each catalog item from non-void invoices
  const itemSalesStats = useMemo(() => {
    const countMap = new Map<string, number>();
    const revenueMap = new Map<string, number>();

    invoices.forEach((inv) => {
      if (inv.status === "void") return; // exclude void invoices
      inv.items.forEach((item) => {
        const qty = item.quantity || 1;
        const rev = item.total_price || (item.unit_price ? item.unit_price * qty : 0);

        if (item.item_id) {
          countMap.set(item.item_id, (countMap.get(item.item_id) || 0) + qty);
          revenueMap.set(item.item_id, (revenueMap.get(item.item_id) || 0) + rev);
        }
        if (item.item_name) {
          const norm = item.item_name.toLowerCase().trim();
          countMap.set(norm, (countMap.get(norm) || 0) + qty);
          revenueMap.set(norm, (revenueMap.get(norm) || 0) + rev);
        }
      });
    });

    return { countMap, revenueMap };
  }, [invoices]);

  // Helper to get sales count for a catalog item
  const getItemSalesCount = (item: CatalogItem): number => {
    return (
      itemSalesStats.countMap.get(item.id) ||
      itemSalesStats.countMap.get(item.name.toLowerCase().trim()) ||
      0
    );
  };

  // Map of service id -> full catalog item for quick lookup on package cards
  const serviceItemMap = useMemo(() => {
    const map = new Map<string, CatalogItem>();
    catalog.forEach((item) => {
      map.set(item.id, item);
      const shortId = item.id.replace(/-/g, "").slice(-8);
      map.set(shortId, item);
      map.set(item.name.toLowerCase().trim(), item);
    });
    return map;
  }, [catalog]);

  // Helper to extract clean service names included in a package
  const getPackageServicesList = (item: CatalogItem): string[] => {
    const names: string[] = [];
    if (item.package_service_ids && item.package_service_ids.length > 0) {
      item.package_service_ids.forEach((id) => {
        const found =
          serviceItemMap.get(id) ||
          catalog.find(
            (c) =>
              c.id === id ||
              c.id.replace(/-/g, "").endsWith(id) ||
              c.id.replace(/-/g, "").startsWith(id)
          );
        if (found) {
          names.push(found.name);
        } else if (id && !id.includes("-") && id.length > 2) {
          names.push(id);
        }
      });
    }

    // Fallback: If no service IDs matched, split the package name if it contains "+"
    if (names.length === 0 && item.name.includes("+")) {
      const parts = item.name.split("+").map((p) => p.trim()).filter(Boolean);
      if (parts.length > 1) {
        return parts;
      }
    }

    return names;
  };

  const filteredItems = useMemo(() => {
    const items = catalog.filter((item) => {
      // Type filter: When 'service' is selected, include both services AND packages
      if (selectedType === "service") {
        if (item.type !== "service" && item.type !== "package") return false;
      } else if (selectedType === "package") {
        if (item.type !== "package") return false;
      } else if (selectedType === "product") {
        if (item.type !== "product") return false;
      }

      // Category filter
      if (selectedCategoryId !== "all" && item.category_id !== selectedCategoryId) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesSku = item.sku ? item.sku.toLowerCase().includes(q) : false;
        return matchesName || matchesSku;
      }
      return true;
    });

    // SORT: Keep most sold items on top!
    return items.sort((a, b) => {
      const salesA =
        itemSalesStats.countMap.get(a.id) ||
        itemSalesStats.countMap.get(a.name.toLowerCase().trim()) ||
        0;
      const salesB =
        itemSalesStats.countMap.get(b.id) ||
        itemSalesStats.countMap.get(b.name.toLowerCase().trim()) ||
        0;

      // 1. Prioritize items by total sales count descending
      if (salesB !== salesA) {
        return salesB - salesA;
      }

      // 2. If search query exists, prioritize items where name starts with query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const aStarts = a.name.toLowerCase().startsWith(q);
        const bStarts = b.name.toLowerCase().startsWith(q);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
      }

      // 3. Fallback: Alphabetical order
      return a.name.localeCompare(b.name);
    });
  }, [catalog, selectedType, selectedCategoryId, searchQuery, itemSalesStats]);

  // Map icons
  const getCategoryIcon = (iconName?: string) => {
    switch (iconName) {
      case "Scissors":
        return <Scissors className="h-3.5 w-3.5" />;
      case "Palette":
        return <Palette className="h-3.5 w-3.5" />;
      case "Sparkles":
        return <Sparkles className="h-3.5 w-3.5" />;
      case "Hand":
        return <Hand className="h-3.5 w-3.5" />;
      case "UserCheck":
        return <UserCheck className="h-3.5 w-3.5" />;
      case "Droplets":
        return <Droplets className="h-3.5 w-3.5" />;
      default:
        return <PackageIcon className="h-3.5 w-3.5" />;
    }
  };

  const getItemCountInCart = (itemId: string) => {
    const found = draftItems.find((i) => i.item_id === itemId);
    return found ? found.quantity : 0;
  };

  return (
    <div className="flex flex-col h-full rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-4 backdrop-blur-xl shadow-lg">
      {/* SEARCH AND TYPE FILTER */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between pb-3 border-b border-zinc-800/80">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Search service, package combo, or retail product..."
            value={searchQuery}
            autoComplete="off"
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-10 sm:h-9 pl-9 pr-3 text-sm sm:text-xs bg-zinc-950/90 border border-zinc-800 rounded-xl text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-500 focus:border-purple-500"
          />
        </div>

        {/* TYPE TABS: ALL / SERVICES / PACKAGES / PRODUCTS */}
        <div className="flex items-center bg-zinc-950/90 p-1 rounded-xl border border-zinc-800/90 shrink-0 overflow-x-auto">
          <button
            onClick={() => {
              setSelectedType("all");
              setSelectedCategoryId("all");
            }}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
              selectedType === "all"
                ? "bg-purple-600 text-white shadow-sm font-bold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            All
          </button>
          <button
            onClick={() => {
              setSelectedType("service");
              setSelectedCategoryId("all");
            }}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
              selectedType === "service"
                ? "bg-purple-600 text-white shadow-sm font-bold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Services
          </button>
          <button
            onClick={() => {
              setSelectedType("package");
              setSelectedCategoryId("all");
            }}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1 ${
              selectedType === "package"
                ? "bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-sm font-bold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sparkles className="h-3 w-3 text-amber-300" />
            <span>Packages</span>
          </button>
          <button
            onClick={() => {
              setSelectedType("product");
              setSelectedCategoryId("all");
            }}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
              selectedType === "product"
                ? "bg-purple-600 text-white shadow-sm font-bold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Retail
          </button>
        </div>
      </div>

      {/* CATEGORY PILLS SCROLLER */}
      <div className="flex items-center gap-1.5 py-2.5 overflow-x-auto no-scrollbar border-b border-zinc-800/40">
        <button
          onClick={() => setSelectedCategoryId("all")}
          className={`flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium shrink-0 transition-all ${
            selectedCategoryId === "all"
              ? "bg-zinc-100 text-zinc-950 font-bold shadow-sm"
              : "bg-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
          }`}
        >
          <span>All Categories</span>
        </button>

        {categories
          .filter((cat) => {
            if (selectedType === "all") return true;
            if (selectedType === "service") return cat.type === "service" || cat.type === "package";
            return cat.type === selectedType;
          })
          .map((cat) => {
            const isSelected = selectedCategoryId === cat.id;
            const isPackageCat = cat.type === "package";
            return (
              <button
                key={cat.id}
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium shrink-0 transition-all ${
                  isSelected
                    ? isPackageCat
                      ? "bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold shadow-md shadow-pink-600/30"
                      : "bg-purple-600 text-white font-bold shadow-md shadow-purple-600/30"
                    : "bg-zinc-800/70 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                }`}
              >
                {getCategoryIcon(cat.icon)}
                <span>{cat.name}</span>
              </button>
            );
          })}
      </div>

      {/* MEMBERSHIP PURCHASE WARNING BANNER */}
      {membershipWarning && (
        <div className="mt-2.5 p-2.5 rounded-xl bg-amber-950/80 border border-amber-500/60 text-amber-200 text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>{membershipWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setMembershipWarning(null)}
            className="text-amber-300 hover:text-white px-1.5 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* CATALOG ITEM CARDS GRID */}
      <div className="flex-1 overflow-y-auto pt-3 pr-1">
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 text-center text-zinc-500">
            <PackageIcon className="h-8 w-8 mb-2 opacity-40 text-purple-400" />
            <p className="text-xs">No services or packages found matching your search.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2.5">
            {filteredItems.map((item) => {
              const qtyInCart = getItemCountInCart(item.id);
              const isService = item.type === "service";
              const isPackage = item.type === "package";
              const isMembershipProduct = isSalonMembershipItem(item);
              const isMembershipBlocked =
                isMembershipProduct && !draftCustomerMembershipStatus.allowed;
              const existingCard = isMembershipBlocked
                ? draftCustomerMembershipStatus.existingMembership
                : null;
              const packageServicesList = isPackage ? getPackageServicesList(item) : [];

              return (
                <div
                  key={item.id}
                  onClick={() => handleCatalogItemClick(item)}
                  className={`group relative flex flex-col justify-between p-3 rounded-xl border transition-all duration-200 cursor-pointer select-none ${
                    isMembershipBlocked
                      ? "bg-amber-950/20 border-amber-500/40 hover:border-amber-400/70"
                      : qtyInCart > 0
                      ? isPackage
                        ? "bg-pink-950/25 border-pink-500/60 shadow-md shadow-pink-900/20"
                        : "bg-purple-950/25 border-purple-500/50 shadow-md shadow-purple-900/20"
                      : isPackage
                      ? "bg-gradient-to-b from-purple-950/20 to-zinc-950/80 hover:border-pink-500/50 border-purple-900/40"
                      : "bg-zinc-950/60 hover:bg-zinc-900/90 border-zinc-800/80 hover:border-purple-500/30"
                  }`}
                >
                  {/* CARD TOP INFO */}
                  <div>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          {isPackage ? (
                            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-sm">
                              <Sparkles className="h-2.5 w-2.5 text-amber-200" />
                              Package Combo
                            </span>
                          ) : isService ? (
                            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-purple-500/15 text-purple-300">
                              Service
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300">
                              Retail Product
                            </span>
                          )}
                          {getItemSalesCount(item) > 0 && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30"
                              title={`${getItemSalesCount(item)} total units billed`}
                            >
                              🔥 {getItemSalesCount(item)} sold
                            </span>
                          )}
                        </div>

                        <h4 className="text-xs font-bold text-zinc-100 group-hover:text-purple-300 transition-colors line-clamp-2 leading-tight">
                          {item.name}
                        </h4>

                        {isMembershipBlocked && existingCard && (
                          <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-[10px] font-bold text-amber-300">
                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              Already member till {formatMembershipDate(existingCard.expiry_date)}
                            </span>
                          </div>
                        )}

                        {/* INCLUDED SERVICES IN PACKAGE */}
                        {isPackage && (
                          <div className="mt-2 space-y-1">
                            <div className="flex items-center gap-1 text-[10px] font-bold text-pink-300">
                              <Layers className="h-3 w-3 text-pink-400 shrink-0" />
                              <span>Includes Services:</span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {packageServicesList.length > 0 ? (
                                packageServicesList.map((svcName, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-950/60 border border-purple-800/50 text-[10px] font-semibold text-purple-200"
                                  >
                                    <span className="h-1 w-1 rounded-full bg-pink-400 shrink-0" />
                                    <span className="truncate max-w-[140px]">{svcName}</span>
                                  </span>
                                ))
                              ) : (
                                <span className="text-[10px] text-zinc-400 italic">Combo package</span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* IN CART BADGE */}
                      {qtyInCart > 0 && (
                        <div className="flex h-5 min-w-5 items-center justify-center rounded-full bg-purple-600 text-white font-mono text-[10px] font-extrabold px-1.5 shadow-sm animate-in zoom-in-75">
                          <Check className="h-2.5 w-2.5 mr-0.5" />
                          {qtyInCart}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* CARD BOTTOM INFO: PRICE & ACTION */}
                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-zinc-800/50">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-xs font-extrabold text-emerald-400 font-mono">
                        {formatCurrency(item.price, settings.currency_symbol)}
                      </span>
                      {(isService || isPackage) && item.duration_mins && (
                        <span className="text-[10px] text-zinc-400 flex items-center gap-0.5 ml-1">
                          <Clock className="h-2.5 w-2.5 text-zinc-400" />
                          {item.duration_mins}m
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-zinc-300 transition-all shadow-sm ${
                        isPackage
                          ? "bg-purple-900/60 group-hover:bg-pink-600 group-hover:text-white"
                          : "bg-zinc-800 group-hover:bg-purple-600 group-hover:text-white"
                      }`}
                      title="Add to Invoice"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

