"use client";

import React, { useMemo } from "react";
import { Invoice, SalonSettings, Staff } from "@/types";
import { formatCurrency, formatDate } from "@/lib/utils";
import { QrCodeImage } from "@/components/ui/QrCodeImage";
import { Storage } from "@/lib/storage";
import { InvoiceLoyaltySummary, formatLoyaltyDate } from "@/lib/loyaltyUtils";

interface ThermalReceiptProps {
  invoice: Invoice;
  settings: SalonSettings;
  staffList: Staff[];
  format?: "80mm" | "58mm" | "a4";
  loyaltySummary?: InvoiceLoyaltySummary | null;
  areaId?: string;
}

export function ThermalReceipt({
  invoice,
  settings,
  staffList,
  format = "80mm",
  loyaltySummary,
  areaId = "printable-receipt-area",
}: ThermalReceiptProps) {
  const getStaffName = (id?: string) => {
    if (!id) return null;
    const found = staffList.find((s) => s.id === id);
    return found ? found.name : null;
  };

  const isA4 = format === "a4";
  const is58mm = format === "58mm";

  const guestBreakdown = React.useMemo(() => {
    const map = new Map<string, number>();
    (invoice.items || []).forEach((it) => {
      if (it.item_type === "package" && it.package_services && it.package_services.length > 0) {
        const hasSubGuest = it.package_services.some((s) => s.guest_name && s.guest_name.trim());
        if (hasSubGuest) {
          it.package_services.forEach((s) => {
            const gName = (s.guest_name || "").trim() || (it.guest_name || "").trim() || (invoice.customer_name || "General");
            map.set(gName, (map.get(gName) || 0) + (Number(s.price) || 0));
          });
          return;
        }
      }
      const gName = (it.guest_name || "").trim() || (invoice.customer_name || "General");
      map.set(gName, (map.get(gName) || 0) + (Number(it.total_price) || 0));
    });
    const res: { name: string; total: number }[] = [];
    map.forEach((total, name) => res.push({ name, total }));
    return res;
  }, [invoice.items, invoice.customer_name]);

  const serviceItems = useMemo(
    () => (invoice.items || []).filter((it) => it.item_type !== "product"),
    [invoice.items]
  );
  const productItems = useMemo(
    () => (invoice.items || []).filter((it) => it.item_type === "product"),
    [invoice.items]
  );
  const servicesSubtotal = useMemo(
    () => serviceItems.reduce((sum, it) => sum + (it.total_price || 0), 0),
    [serviceItems]
  );
  const productsSubtotal = useMemo(
    () => productItems.reduce((sum, it) => sum + (it.total_price || 0), 0),
    [productItems]
  );

  const googleReviewUrl = settings.google_review_url || "https://g.page/r/CbGd_cwnL9zrEBM/review";
  const instagramUrl = settings.instagram_url || "https://www.instagram.com/beleziasalonlaxminagar?igsi=MTI0ZG85dGRvdTl6aQ%3D%3D&utm_source=qr";
  const qrSize = isA4 ? 76 : is58mm ? 48 : 58;

  const instaHandle = (() => {
    try {
      if (settings.instagram_url) {
        const clean = settings.instagram_url.split("?")[0].replace(/\/+$/, "");
        const parts = clean.split("/").filter(Boolean);
        const handle = parts[parts.length - 1];
        if (handle && handle !== "instagram.com" && handle !== "www.instagram.com") {
          return `@${handle}`;
        }
      }
    } catch {
      // fallback
    }
    return "@beleziasalonlaxminagar";
  })();

  return (
    <div
      id={areaId}
      className="mx-auto bg-white text-black font-mono select-none"
      style={{
        backgroundColor: "#ffffff",
        color: "#000000",
        width: "100%",
        maxWidth: isA4 ? "680px" : is58mm ? "250px" : "310px",
        padding: isA4 ? "14px 16px" : is58mm ? "4px 2px" : "8px 6px",
        fontSize: isA4 ? "11.5px" : is58mm ? "8.5px" : "10px",
        lineHeight: "1.25",
        pageBreakInside: "avoid",
        pageBreakAfter: "avoid",
        pageBreakBefore: "avoid",
        breakInside: "avoid",
      }}
    >
      {/* SALON HEADER */}
      <div style={{ textAlign: "center", paddingBottom: "4px", borderBottom: "1.5px dashed #000000" }}>
        {(() => {
          const words = String(settings.salon_name || "Belezia Salon")
            .trim()
            .split(/\s+/)
            .filter(Boolean);
          const primaryTitle = words[0] || "BELEZIA";
          const secondaryTitle = words.slice(1).join(" ") || "SALON";
          return (
            <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", margin: "0 auto" }}>
              <h2
                style={{
                  display: "inline-flex",
                  alignItems: "flex-start",
                  fontSize: isA4 ? "20px" : is58mm ? "13px" : "16px",
                  fontWeight: "900",
                  textTransform: "uppercase",
                  letterSpacing: "1px",
                  lineHeight: "1.05",
                  margin: "0",
                }}
              >
                <span>{primaryTitle}</span>
                <sup
                  style={{
                    fontSize: isA4 ? "9px" : is58mm ? "6px" : "7.5px",
                    fontWeight: "700",
                    lineHeight: "1",
                    marginLeft: "1px",
                    marginTop: "1px",
                  }}
                >
                  ®
                </sup>
              </h2>
              <span
                style={{
                  fontSize: isA4 ? "11px" : is58mm ? "7.5px" : "9px",
                  fontWeight: "700",
                  textTransform: "uppercase",
                  letterSpacing: "2px",
                  lineHeight: "1.1",
                  marginTop: "1px",
                  paddingRight: isA4 ? "10px" : is58mm ? "7px" : "8.5px",
                }}
              >
                {secondaryTitle}
              </span>
            </div>
          );
        })()}
        <p style={{ fontSize: "9px", fontStyle: "italic", color: "#333333", margin: "2px 0 1px 0" }}>{settings.tagline}</p>
        <p style={{ fontSize: "9px", color: "#222222", margin: "1px 0" }}>{settings.address}</p>
        <div style={{ display: "flex", justifyContent: "center", gap: "10px", fontSize: "9px", fontWeight: "600", marginTop: "1px" }}>
          <span>Ph: {settings.phone}</span>
          {settings.gst_number && <span>GST: {settings.gst_number}</span>}
        </div>
      </div>

      {/* INVOICE METADATA */}
      <div style={{ padding: "4px 0", borderBottom: "1px dashed #000000", fontSize: "9.5px" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span><strong>INVOICE:</strong> {invoice.invoice_number}</span>
          <span>{formatDate(invoice.created_at)}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: "1px" }}>
          <span>Client: <strong>{invoice.customer_name}</strong></span>
          {invoice.customer_phone && <span>Ph: {invoice.customer_phone}</span>}
        </div>
      </div>

      {/* LINE ITEMS TABLE */}
      <div style={{ padding: "4px 0", borderBottom: "1.5px dashed #000000" }}>
        <table style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #000000", fontSize: "9px", textTransform: "uppercase", fontWeight: "bold" }}>
              <th style={{ padding: "2px 1px" }}>Item / Stylist</th>
              <th style={{ textAlign: "center", padding: "2px 1px", width: "24px" }}>Qty</th>
              <th style={{ textAlign: "right", padding: "2px 1px", width: "48px" }}>Rate</th>
              <th style={{ textAlign: "right", padding: "2px 1px", width: "54px" }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const renderItemRow = (item: (typeof invoice.items)[0], idx: number) => {
                const primary = getStaffName(item.primary_staff_id);
                const secondary = getStaffName(item.secondary_staff_id);

                let services = item.package_services;
                if (
                  (!services || services.length === 0) &&
                  (item.item_type === "package" || (item.package_service_ids && item.package_service_ids.length > 0))
                ) {
                  const catalog = typeof window !== "undefined" ? Storage.getCatalog() : [];
                  const catItem = catalog.find(
                    (c) => c.id === item.item_id || c.name.toLowerCase().trim() === item.item_name.toLowerCase().trim()
                  );
                  if (catItem && catItem.package_service_ids && catItem.package_service_ids.length > 0) {
                    services = catItem.package_service_ids
                      .map((sId) => catalog.find((c) => c.id === sId))
                      .filter(Boolean)
                      .map((s) => ({
                        service_id: s!.id,
                        service_name: s!.name,
                        price: Math.round(item.unit_price / catItem.package_service_ids!.length),
                        primary_staff_id: item.primary_staff_id,
                      }));
                  }
                }

                const isPkg = item.item_type === "package" || (services && services.length > 0);

                return (
                  <tr key={idx} style={{ verticalAlign: "top", borderBottom: "1px dotted #f0f0f0" }}>
                    <td style={{ padding: "2px 1px" }}>
                      <div style={{ fontWeight: "bold" }}>
                        {item.guest_name && (
                          <span style={{ backgroundColor: "#000000", color: "#ffffff", padding: "1px 4px", borderRadius: "3px", fontSize: "7.5px", marginRight: "4px", textTransform: "uppercase" }}>
                            [{item.guest_name}]
                          </span>
                        )}
                        {item.item_name}
                      </div>
                      {isPkg && services && services.length > 0 ? (
                        <div style={{ fontSize: "8px", color: "#333333", marginTop: "1px", paddingLeft: "2px" }}>
                          {services.map((ps, pIdx) => {
                            const sName = getStaffName(ps.primary_staff_id) || primary;
                            const psGuest = (ps.guest_name || "").trim();
                            return (
                              <div key={pIdx}>
                                • {psGuest ? `[${psGuest.toUpperCase()}] ` : ""}{ps.service_name} {sName ? `(${sName})` : ""}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div style={{ fontSize: "8.5px", color: "#555555", fontStyle: "italic" }}>
                          {item.staff_splits && item.staff_splits.length > 1 ? (
                            <>{item.staff_splits.map((s) => `${getStaffName(s.staff_id) || "Staff"} (₹${s.amount})`).join(" + ")}</>
                          ) : secondary ? (
                            <>{primary || "Salon Staff"} ({item.primary_split_ratio}%) + {secondary} ({item.secondary_split_ratio}%)</>
                          ) : (
                            <>{primary || "Salon Staff"}</>
                          )}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: "center", padding: "2px 1px", fontWeight: "bold" }}>{item.quantity}</td>
                    <td style={{ textAlign: "right", padding: "2px 1px" }}>{item.unit_price.toFixed(2)}</td>
                    <td style={{ textAlign: "right", padding: "2px 1px", fontWeight: "bold" }}>{item.total_price.toFixed(2)}</td>
                  </tr>
                );
              };

              if (productItems.length > 0 && serviceItems.length > 0) {
                return (
                  <>
                    <tr style={{ backgroundColor: "#f4f4f5", fontSize: "8px", fontWeight: "bold", textTransform: "uppercase" }}>
                      <td colSpan={4} style={{ padding: "2px 1px", borderTop: "1px solid #000000", borderBottom: "1px solid #000000" }}>
                        Services
                      </td>
                    </tr>
                    {serviceItems.map((item, idx) => renderItemRow(item, idx))}
                    <tr style={{ backgroundColor: "#f4f4f5", fontSize: "8px", fontWeight: "bold", textTransform: "uppercase" }}>
                      <td colSpan={4} style={{ padding: "2px 1px", borderTop: "1px solid #000000", borderBottom: "1px solid #000000" }}>
                        Product
                      </td>
                    </tr>
                    {productItems.map((item, idx) => renderItemRow(item, serviceItems.length + idx))}
                  </>
                );
              }

              return (invoice.items || []).map((item, idx) => renderItemRow(item, idx));
            })()}
          </tbody>
        </table>
      </div>

      {/* MULTI-GUEST SUB-BREAKDOWN */}
      {guestBreakdown.length > 1 && (
        <div style={{ padding: "3px 0", borderBottom: "1px dashed #000000", fontSize: "9px" }}>
          <div style={{ fontWeight: "bold", textTransform: "uppercase", marginBottom: "2px" }}>
            👥 Per Person Split:
          </div>
          {guestBreakdown.map((gb, gIdx) => (
            <div key={gIdx} style={{ display: "flex", justifyContent: "space-between", color: "#222222", padding: "0.5px 0" }}>
              <span>• {gb.name}:</span>
              <strong>{formatCurrency(gb.total, settings.currency_symbol)}</strong>
            </div>
          ))}
        </div>
      )}

      {/* TOTALS & TAX BREAKDOWN */}
      <div style={{ padding: "4px 0", borderBottom: "1px dashed #000000", fontSize: "9.5px" }}>
        {productsSubtotal > 0 && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", color: "#333333", fontSize: "9px" }}>
              <span>Services Subtotal:</span>
              <span>{formatCurrency(servicesSubtotal, settings.currency_symbol)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", color: "#333333", fontSize: "9px" }}>
              <span>Product Subtotal:</span>
              <span>{formatCurrency(productsSubtotal, settings.currency_symbol)}</span>
            </div>
          </>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: productsSubtotal > 0 ? "bold" : "normal" }}>
          <span>Subtotal:</span>
          <span>{formatCurrency(invoice.subtotal, settings.currency_symbol)}</span>
        </div>

        {invoice.discount_amount > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", color: "#222222" }}>
            <span>Discount:</span>
            <span>-{formatCurrency(invoice.discount_amount, settings.currency_symbol)}</span>
          </div>
        )}

        {(invoice.loyalty_discount_amount || 0) > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", color: "#222222" }}>
            <span>Loyalty Redeemed (-{invoice.points_used || 0} pts):</span>
            <span>-{formatCurrency(invoice.loyalty_discount_amount || 0, settings.currency_symbol)}</span>
          </div>
        )}

        {invoice.tax_amount > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "8.5px", color: "#444444" }}>
            <span>GST ({invoice.tax_rate}%):</span>
            <span>+{formatCurrency(invoice.tax_amount, settings.currency_symbol)}</span>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", paddingTop: "2px", borderTop: "1.5px solid #000000", fontSize: isA4 ? "13px" : "11px", fontWeight: "900" }}>
          <span>GRAND TOTAL:</span>
          <span>{formatCurrency(invoice.grand_total, settings.currency_symbol)}</span>
        </div>

        {(loyaltySummary?.pointsEarned || invoice.points_earned || 0) > 0 ||
        (loyaltySummary?.pointsUsed || invoice.points_used || 0) > 0 ||
        Boolean(loyaltySummary?.hasLoyaltyActivity) ? (
          <div style={{ marginTop: "3px", paddingTop: "3px", borderTop: "1px dashed #999999", fontSize: "8.5px", color: "#111111" }}>
            {(loyaltySummary?.pointsEarned ?? invoice.points_earned ?? 0) > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "700" }}>
                <span>Loyalty Points Earned:</span>
                <span>+{loyaltySummary?.pointsEarned ?? invoice.points_earned} pts</span>
              </div>
            )}
            {loyaltySummary && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "800" }}>
                  <span>Remaining Point Balance:</span>
                  <span>
                    {loyaltySummary.isExpired
                      ? "0 pts (Expired)"
                      : `${loyaltySummary.remainingBalance.toLocaleString("en-IN")} pts`}
                  </span>
                </div>
                {loyaltySummary.expiryDate && !loyaltySummary.isExpired && (
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#333333", fontSize: "8px" }}>
                    <span>Points Valid Till:</span>
                    <span>{formatLoyaltyDate(loyaltySummary.expiryDate)}</span>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* PAYMENT SETTLEMENT */}
      <div style={{ padding: "3px 0", borderBottom: "1px dashed #000000", fontSize: "9px", display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
        <span>PAID: <span style={{ textTransform: "uppercase" }}>{invoice.payment_mode}</span></span>
        <span style={{ color: "#000000" }}>STATUS: {invoice.status.toUpperCase()}</span>
      </div>

      {/* DYNAMIC SCANNABLE QR CODES */}
      <div style={{ padding: "6px 0 4px 0", textAlign: "center", borderBottom: "1.5px dashed #000000" }}>
        <div style={{ fontSize: "8.5px", fontWeight: "bold", textTransform: "uppercase", marginBottom: "4px" }}>
          ⭐ Review Us & Follow 📸
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "24px" }}>
          {/* GOOGLE REVIEW QR */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <QrCodeImage
              value={googleReviewUrl}
              size={qrSize}
              alt="Google Review QR"
            />
            <span style={{ fontSize: "8px", fontWeight: "bold", marginTop: "2px", color: "#000000" }}>
              Google Review
            </span>
          </div>

          {/* INSTAGRAM QR */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <QrCodeImage
              value={instagramUrl}
              size={qrSize}
              alt="Instagram QR"
            />
            <span style={{ fontSize: "8px", fontWeight: "bold", marginTop: "2px", color: "#000000" }}>
              {instaHandle}
            </span>
          </div>
        </div>
      </div>

      {/* FOOTER MESSAGE — SALE BONANZA PROMOTION */}
      <div style={{ paddingTop: "5px", textAlign: "center", fontSize: isA4 ? "10px" : "8.5px", color: "#111111" }}>
        <p style={{ fontWeight: "900", color: "#000000", margin: "0", textTransform: "uppercase", letterSpacing: "0.3px" }}>
          🔥 EXCITING SALE BONANZA IS LIVE! 🎉
        </p>
        <p style={{ fontWeight: "700", color: "#222222", margin: "1px 0 0 0" }}>
          Grab offers at https://www.beleziasalon.in/
        </p>
        <p style={{ margin: "2px 0 0 0", fontSize: "7.5px", color: "#888888" }}>Powered by SalonPOS Suite</p>
      </div>
    </div>
  );
}
