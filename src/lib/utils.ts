import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { Invoice, SalonSettings } from "@/types";
import { InvoiceLoyaltySummary, formatLoyaltyDate } from "@/lib/loyaltyUtils";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Generate valid RFC4122 UUID v4 for PostgreSQL database compatibility
export function generateUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatCurrency(amount: number | undefined | null, symbol: string = "₹"): string {
  const value = Number(amount) || 0;
  return `${symbol}${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCompactNumber(amount: number): string {
  if (amount >= 10000000) return `${(amount / 10000000).toFixed(2)} Cr`;
  if (amount >= 100000) return `${(amount / 100000).toFixed(1)} L`;
  if (amount >= 1000) return `${(amount / 1000).toFixed(1)} k`;
  return amount.toString();
}

export function formatDate(dateInput: string | Date | undefined): string {
  if (!dateInput) return "N/A";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatShortDate(dateInput: string | Date | undefined): string {
  if (!dateInput) return "N/A";
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function generateInvoiceNumber(prefix: string = "BZ-", existingInvoices?: { invoice_number: string }[]): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const datePart = `${year}${month}${day}`;

  // Time-based high-resolution suffix: HHMMSS + 2-digit random (e.g. 143022-84)
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  const randomSuffix = Math.floor(10 + Math.random() * 90);
  
  let candidate = `${prefix}${datePart}-${hours}${minutes}${seconds}${randomSuffix}`;

  // If existing invoices list is provided, guarantee absolute uniqueness
  if (existingInvoices && existingInvoices.length > 0) {
    const existingSet = new Set(existingInvoices.map((inv) => inv.invoice_number));
    let attempts = 0;
    while (existingSet.has(candidate) && attempts < 50) {
      const extraRandom = Math.floor(1000 + Math.random() * 9000);
      candidate = `${prefix}${datePart}-${extraRandom}`;
      attempts++;
    }
  }

  return candidate;
}

export function getReceiptPublicUrl(invoice: Invoice): string {
  const baseUrl =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://belezia-salon-billing-app.vercel.app";

  const identifier = invoice.invoice_number || invoice.id;
  return `${baseUrl}/receipt/${encodeURIComponent(identifier)}`;
}

export function generateWhatsAppMessageText(
  invoice: Invoice,
  settings: SalonSettings,
  loyaltySummary?: InvoiceLoyaltySummary | null
): { text: string; receiptUrl: string } {
  const receiptUrl = getReceiptPublicUrl(invoice);

  const items = invoice.items || [];
  const uniqueGuests = Array.from(
    new Set(items.map((i) => (i.guest_name || "").trim()).filter(Boolean))
  );

  const serviceItems = items.filter((it) => it.item_type !== "product");
  const productItems = items.filter((it) => it.item_type === "product");
  const servicesSubtotal = serviceItems.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
  const productsSubtotal = productItems.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);

  let itemsText = "";
  if (uniqueGuests.length > 0) {
    const groupedMap = new Map<string, typeof items>();
    items.forEach((item) => {
      const gName = (item.guest_name || "").trim() || (invoice.customer_name || "General");
      if (!groupedMap.has(gName)) {
        groupedMap.set(gName, []);
      }
      groupedMap.get(gName)!.push(item);
    });

    const groupSections: string[] = [];
    let globalIndex = 1;
    groupedMap.forEach((gItems, gName) => {
      const gSubtotal = gItems.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
      const header = `👤 *${gName}* (${settings.currency_symbol}${gSubtotal.toFixed(2)}):`;
      const lines = gItems
        .map((item) => {
          let line = `  ${globalIndex++}. ${item.item_name} (${item.quantity}x) - ${settings.currency_symbol}${item.total_price.toFixed(2)}`;
          if (item.item_type === "package" && item.package_services && item.package_services.length > 0) {
            const subLines = item.package_services.map((ps) => `     └ • ${ps.guest_name ? `[${ps.guest_name}] ` : ""}${ps.service_name}: ₹${ps.price}`).join("\n");
            line += `\n${subLines}`;
          }
          return line;
        })
        .join("\n");
      groupSections.push(`${header}\n${lines}`);
    });
    itemsText = groupSections.join("\n\n");
  } else if (productItems.length > 0 && serviceItems.length > 0) {
    const renderBlock = (list: typeof items, startIdx: number) =>
      list
        .map((item, idx) => {
          let line = `${startIdx + idx}. *${item.item_name}* (${item.quantity}x) - ${settings.currency_symbol}${item.total_price.toFixed(2)}`;
          if (item.item_type === "package" && item.package_services && item.package_services.length > 0) {
            const subLines = item.package_services.map((ps) => `   └ • ${ps.guest_name ? `[${ps.guest_name}] ` : ""}${ps.service_name}: ₹${ps.price}`).join("\n");
            line += `\n${subLines}`;
          }
          return line;
        })
        .join("\n");

    itemsText = `*SERVICES:*\n${renderBlock(serviceItems, 1)}\n\n*PRODUCT:*\n${renderBlock(productItems, serviceItems.length + 1)}`;
  } else {
    itemsText = items
      .map((item, idx) => {
        let line = `${idx + 1}. *${item.item_name}* (${item.quantity}x) - ${settings.currency_symbol}${item.total_price.toFixed(2)}`;
        if (item.item_type === "package" && item.package_services && item.package_services.length > 0) {
          const subLines = item.package_services.map((ps) => `   └ • ${ps.guest_name ? `[${ps.guest_name}] ` : ""}${ps.service_name}: ₹${ps.price}`).join("\n");
          line += `\n${subLines}`;
        }
        return line;
      })
      .join("\n");
  }

  const addressLine = settings.address?.trim()
    ? `${settings.address.trim()}\n`
    : settings.tagline?.trim()
    ? `${settings.tagline.trim()}\n`
    : "";

  const pointsEarned = Math.max(0, Math.round(Number(loyaltySummary?.pointsEarned ?? invoice.points_earned) || 0));
  const pointsUsed = Math.max(0, Math.round(Number(loyaltySummary?.pointsUsed ?? invoice.points_used) || 0));
  const loyaltyDiscount = Math.max(
    0,
    Number(loyaltySummary?.loyaltyDiscountAmount ?? invoice.loyalty_discount_amount) || 0
  );
  const remainingBalance = Math.max(
    0,
    Math.round(Number(loyaltySummary?.remainingBalance ?? pointsEarned) || 0)
  );
  const pointVal = Number(loyaltySummary?.pointValueInr ?? invoice.point_value_snapshot ?? 0.05);
  const remainingRupeeValue =
    loyaltySummary?.remainingRupeeValue !== undefined
      ? loyaltySummary.remainingRupeeValue
      : Math.round(remainingBalance * pointVal * 100) / 100;
  const expiryText = loyaltySummary?.expiryDate
    ? formatLoyaltyDate(loyaltySummary.expiryDate)
    : null;

  const hasLoyaltyBlock =
    Boolean(loyaltySummary?.hasLoyaltyActivity) ||
    pointsEarned > 0 ||
    pointsUsed > 0 ||
    loyaltyDiscount > 0 ||
    remainingBalance > 0;

  let loyaltySection = "";
  if (hasLoyaltyBlock) {
    const lines: string[] = [
      `--------------------------------`,
      `🎉 *WOOHOO! BELEZIA LOYALTY REWARDS!* 🎁✨`,
    ];
    if (pointsUsed > 0 || loyaltyDiscount > 0) {
      lines.push(
        `🔥 *Points Redeemed:* -${pointsUsed.toLocaleString("en-IN")} pts (Saved ${settings.currency_symbol}${loyaltyDiscount.toFixed(2)}!)`
      );
    }
    if (pointsEarned > 0) {
      lines.push(
        `🌟 *Loyalty Points Earned Today:* *+${pointsEarned.toLocaleString("en-IN")} pts!* 🙌`
      );
    }
    lines.push(
      `💎 *Remaining Point Balance:* *${remainingBalance.toLocaleString("en-IN")} pts* (Worth ${settings.currency_symbol}${remainingRupeeValue.toFixed(2)}! 💰)`
    );
    if (expiryText) {
      lines.push(
        `⏳ *Points Expiry Date:* *${expiryText}* — _Don't miss out, pamper yourself again soon!_ 💆‍♀️✨`
      );
    }
    loyaltySection = `\n${lines.join("\n")}`;
  }

  const message = `✨ *${settings.salon_name}* ✨
${addressLine}--------------------------------
🧾 *TAX INVOICE: ${invoice.invoice_number}*
📅 Date: ${formatDate(invoice.created_at)}
👤 Client: *${invoice.customer_name}*
--------------------------------
${itemsText}
--------------------------------
${productsSubtotal > 0 ? `Services Subtotal: ${settings.currency_symbol}${servicesSubtotal.toFixed(2)}\nProduct Subtotal: ${settings.currency_symbol}${productsSubtotal.toFixed(2)}\n` : ""}Subtotal: ${settings.currency_symbol}${invoice.subtotal.toFixed(2)}
${invoice.discount_amount > 0 ? `Discount: -${settings.currency_symbol}${invoice.discount_amount.toFixed(2)}\n` : ""}${
    loyaltyDiscount > 0 ? `Loyalty Redeemed (-${pointsUsed} pts): -${settings.currency_symbol}${loyaltyDiscount.toFixed(2)}\n` : ""
  }${
    invoice.tax_amount > 0 ? `GST (${invoice.tax_rate}%): +${settings.currency_symbol}${invoice.tax_amount.toFixed(2)}\n` : ""
}*Grand Total:* *${settings.currency_symbol}${invoice.grand_total.toFixed(2)}*
Payment: *${invoice.payment_mode.toUpperCase()}* (${invoice.status.toUpperCase()})${loyaltySection}
--------------------------------
📄 *DOWNLOAD ORIGINAL BILL (PDF/IMAGE):*
👉 ${receiptUrl}
--------------------------------
🌟 *Rate your experience (5-Stars):*
${settings.google_review_url}

📸 Follow us on Instagram:
${settings.instagram_url}

Thank you for visiting ${settings.salon_name}! Have a fabulous day ahead! 💇‍♀️💅`;

  return { text: message, receiptUrl };
}

export function generateWhatsAppReceiptUrl(
  invoice: Invoice,
  settings: SalonSettings,
  loyaltySummary?: InvoiceLoyaltySummary | null
): string {
  const cleanPhone = (invoice.customer_phone || "").replace(/[^\d]/g, "");
  const { text } = generateWhatsAppMessageText(invoice, settings, loyaltySummary);
  const encoded = encodeURIComponent(text);

  return cleanPhone.length >= 10
    ? `https://wa.me/${cleanPhone.startsWith("91") ? cleanPhone : `91${cleanPhone}`}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
