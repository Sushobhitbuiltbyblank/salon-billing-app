import { Invoice } from "@/types";
import { calculateInvoiceProductSaleTotal } from "./calculations";

export type SalesBreakdownScope = "all" | "product";

export interface SalesDataPoint {
  key: string; // unique key, e.g. '2026-09-01' or '2026-09'
  label: string; // e.g. "Mon, 1 Sep" or "1 Sep" or "Sep 2026"
  shortLabel: string; // e.g. "Mon" or "1" or "Sep"
  fullDateStr: string;
  totalSales: number;
  subtotal: number;
  discount: number;
  tax: number;
  invoiceCount: number;
  paymentBreakdown: {
    cash: number;
    upi: number;
    card: number;
    split: number;
  };
  productSales: number;
  productUnits: number;
  productInvoiceCount: number;
  isCurrent: boolean; // isToday or isCurrentMonth
  isFuture: boolean;
}

export interface PeriodicSalesSummary {
  periodType: "week" | "month" | "year";
  periodTitle: string;
  dateRangeLabel: string;
  totalSales: number;
  totalInvoices: number;
  averageSales: number;
  activeDaysCount: number;
  peakPoint: SalesDataPoint | null;
  lowestActivePoint: SalesDataPoint | null;
  dataPoints: SalesDataPoint[];
  saleScope: SalesBreakdownScope;
  totalProductSales: number;
  totalProductUnits: number;
}

/**
 * Filter non-void valid invoices
 */
export function getValidInvoices(invoices: Invoice[]): Invoice[] {
  return invoices.filter((inv) => inv && inv.status !== "void" && (inv.status as string) !== "cancelled");
}

/**
 * Aggregates day-wise sales for the current calendar week (Monday to Sunday)
 */
export function getWeekDayWiseSales(
  invoices: Invoice[],
  referenceDate: Date = new Date(),
  saleScope: SalesBreakdownScope = "all"
): PeriodicSalesSummary {
  const validInvoices = getValidInvoices(invoices);
  const now = new Date(referenceDate);

  // Monday-based week calculation (0 = Mon, 6 = Sun)
  const currentDayOfWeek = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - currentDayOfWeek);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  const dataPoints: SalesDataPoint[] = [];
  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  for (let i = 0; i < 7; i++) {
    const dayDate = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const dayStart = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 0, 0, 0, 0).getTime();
    const dayEnd = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 23, 59, 59, 999).getTime();

    const isToday =
      dayDate.getFullYear() === now.getFullYear() &&
      dayDate.getMonth() === now.getMonth() &&
      dayDate.getDate() === now.getDate();

    const isFuture = dayStart > new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();

    // Filter invoices for this day
    const dayInvoices = validInvoices.filter((inv) => {
      const t = new Date(inv.created_at).getTime();
      return t >= dayStart && t <= dayEnd;
    });

    let dayAllSales = 0;
    let dayAllSubtotal = 0;
    let dayAllDiscount = 0;
    let dayAllTax = 0;
    const allPaymentBreakdown = { cash: 0, upi: 0, card: 0, split: 0 };

    let dayProductSales = 0;
    let dayProductSubtotal = 0;
    let dayProductDiscount = 0;
    let dayProductUnits = 0;
    let dayProductInvoiceCount = 0;
    const productPaymentBreakdown = { cash: 0, upi: 0, card: 0, split: 0 };

    dayInvoices.forEach((inv) => {
      const grandTotal = Number(inv.grand_total) || 0;
      dayAllSales += grandTotal;
      dayAllSubtotal += Number(inv.subtotal) || 0;
      dayAllDiscount += Number(inv.discount_amount) || 0;
      dayAllTax += Number(inv.tax_amount) || 0;
      if (allPaymentBreakdown[inv.payment_mode] !== undefined) {
        allPaymentBreakdown[inv.payment_mode] += grandTotal;
      }

      const pSale = calculateInvoiceProductSaleTotal(inv);
      const hasProduct = (inv.items || []).some((it) => it.item_type === "product");
      if (pSale > 0 || hasProduct) {
        dayProductSales += pSale;
        dayProductInvoiceCount += 1;
        const pUnits = (inv.items || [])
          .filter((it) => it.item_type === "product")
          .reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
        dayProductUnits += pUnits;

        const pSub = (inv.items || [])
          .filter((it) => it.item_type === "product")
          .reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
        dayProductSubtotal += pSub;
        dayProductDiscount += Math.max(0, pSub - pSale);

        if (productPaymentBreakdown[inv.payment_mode] !== undefined) {
          productPaymentBreakdown[inv.payment_mode] += pSale;
        }
      }
    });

    const isProductScope = saleScope === "product";
    const totalSales = isProductScope ? dayProductSales : dayAllSales;
    const subtotal = isProductScope ? dayProductSubtotal : dayAllSubtotal;
    const discount = isProductScope ? dayProductDiscount : dayAllDiscount;
    const tax = isProductScope ? 0 : dayAllTax;
    const invoiceCount = isProductScope ? dayProductInvoiceCount : dayInvoices.length;
    const paymentBreakdown = isProductScope ? productPaymentBreakdown : allPaymentBreakdown;

    const monthName = dayDate.toLocaleString("en-IN", { month: "short" });
    const formattedLabel = `${dayNames[i]}, ${dayDate.getDate()} ${monthName}`;
    const fullDateStr = dayDate.toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    dataPoints.push({
      key: `${dayDate.getFullYear()}-${String(dayDate.getMonth() + 1).padStart(2, "0")}-${String(dayDate.getDate()).padStart(2, "0")}`,
      label: formattedLabel,
      shortLabel: dayNames[i],
      fullDateStr,
      totalSales,
      subtotal,
      discount,
      tax,
      invoiceCount,
      paymentBreakdown,
      productSales: dayProductSales,
      productUnits: dayProductUnits,
      productInvoiceCount: dayProductInvoiceCount,
      isCurrent: isToday,
      isFuture,
    });
  }

  const totalSales = dataPoints.reduce((s, p) => s + p.totalSales, 0);
  const totalInvoices = dataPoints.reduce((s, p) => s + p.invoiceCount, 0);
  const totalProductSales = dataPoints.reduce((s, p) => s + p.productSales, 0);
  const totalProductUnits = dataPoints.reduce((s, p) => s + p.productUnits, 0);
  const activeDays = dataPoints.filter((p) => p.totalSales > 0);
  const elapsedDays = dataPoints.filter((p) => !p.isFuture).length || 1;
  const averageSales = Math.round(totalSales / elapsedDays);

  const peakPoint = [...dataPoints].sort((a, b) => b.totalSales - a.totalSales)[0] || null;
  const lowestActivePoint = activeDays.length > 0 ? [...activeDays].sort((a, b) => a.totalSales - b.totalSales)[0] : null;

  const startStr = monday.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const endStr = sunday.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

  const isProduct = saleScope === "product";

  return {
    periodType: "week",
    periodTitle: isProduct ? "This Week's Retail Product Sales" : "This Week's Daily Sales",
    dateRangeLabel: `${startStr} – ${endStr}`,
    totalSales,
    totalInvoices,
    averageSales,
    activeDaysCount: activeDays.length,
    peakPoint: peakPoint && peakPoint.totalSales > 0 ? peakPoint : null,
    lowestActivePoint,
    dataPoints,
    saleScope,
    totalProductSales,
    totalProductUnits,
  };
}

export const MONTH_OPTIONS = [
  { value: 0, label: "January", short: "Jan" },
  { value: 1, label: "February", short: "Feb" },
  { value: 2, label: "March", short: "Mar" },
  { value: 3, label: "April", short: "Apr" },
  { value: 4, label: "May", short: "May" },
  { value: 5, label: "June", short: "Jun" },
  { value: 6, label: "July", short: "Jul" },
  { value: 7, label: "August", short: "Aug" },
  { value: 8, label: "September", short: "Sep" },
  { value: 9, label: "October", short: "Oct" },
  { value: 10, label: "November", short: "Nov" },
  { value: 11, label: "December", short: "Dec" },
] as const;

export function getAvailableAnalyticsYears(referenceDate: Date = new Date()): number[] {
  const currentYear = referenceDate.getFullYear();
  const startYear = Math.min(2024, currentYear);
  const years: number[] = [];
  for (let y = currentYear; y >= startYear; y--) {
    years.push(y);
  }
  return years;
}

export function formatMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

export function parseMonthKey(monthKey: string, fallback: Date = new Date()): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec((monthKey || "").trim());
  if (!match) {
    return { year: fallback.getFullYear(), month: fallback.getMonth() };
  }
  const year = Number(match[1]);
  const month = Math.min(11, Math.max(0, Number(match[2]) - 1));
  return { year, month };
}

export function getMonthKeyBounds(monthKey: string): {
  year: number;
  month: number;
  label: string;
  shortLabel: string;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
} {
  const { year, month } = parseMonthKey(monthKey);
  const start = new Date(year, month, 1, 0, 0, 0, 0);
  const end = new Date(year, month + 1, 0, 23, 59, 59, 999);
  const monthInfo = MONTH_OPTIONS[month];
  return {
    year,
    month,
    label: `${monthInfo.label} ${year}`,
    shortLabel: `${monthInfo.short} ${year}`,
    startMs: start.getTime(),
    endMs: end.getTime(),
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

/**
 * Aggregates day-wise sales for a calendar month (Day 1 to Last Day)
 */
export function getMonthDayWiseSales(
  invoices: Invoice[],
  referenceDate: Date = new Date(),
  saleScope: SalesBreakdownScope = "all",
  currentDate: Date = referenceDate
): PeriodicSalesSummary {
  const validInvoices = getValidInvoices(invoices);
  const target = new Date(referenceDate);
  const actualNow = new Date(currentDate);
  const year = target.getFullYear();
  const month = target.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthName = target.toLocaleString("en-IN", { month: "long" });

  const dataPoints: SalesDataPoint[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const dayDate = new Date(year, month, day);
    const dayStart = new Date(year, month, day, 0, 0, 0, 0).getTime();
    const dayEnd = new Date(year, month, day, 23, 59, 59, 999).getTime();

    const isToday =
      dayDate.getFullYear() === actualNow.getFullYear() &&
      dayDate.getMonth() === actualNow.getMonth() &&
      dayDate.getDate() === actualNow.getDate();

    const isFuture =
      dayStart >
      new Date(actualNow.getFullYear(), actualNow.getMonth(), actualNow.getDate(), 23, 59, 59, 999).getTime();

    const dayInvoices = validInvoices.filter((inv) => {
      const t = new Date(inv.created_at).getTime();
      return t >= dayStart && t <= dayEnd;
    });

    let dayAllSales = 0;
    let dayAllSubtotal = 0;
    let dayAllDiscount = 0;
    let dayAllTax = 0;
    const allPaymentBreakdown = { cash: 0, upi: 0, card: 0, split: 0 };

    let dayProductSales = 0;
    let dayProductSubtotal = 0;
    let dayProductDiscount = 0;
    let dayProductUnits = 0;
    let dayProductInvoiceCount = 0;
    const productPaymentBreakdown = { cash: 0, upi: 0, card: 0, split: 0 };

    dayInvoices.forEach((inv) => {
      const grandTotal = Number(inv.grand_total) || 0;
      dayAllSales += grandTotal;
      dayAllSubtotal += Number(inv.subtotal) || 0;
      dayAllDiscount += Number(inv.discount_amount) || 0;
      dayAllTax += Number(inv.tax_amount) || 0;
      if (allPaymentBreakdown[inv.payment_mode] !== undefined) {
        allPaymentBreakdown[inv.payment_mode] += grandTotal;
      }

      const pSale = calculateInvoiceProductSaleTotal(inv);
      const hasProduct = (inv.items || []).some((it) => it.item_type === "product");
      if (pSale > 0 || hasProduct) {
        dayProductSales += pSale;
        dayProductInvoiceCount += 1;
        const pUnits = (inv.items || [])
          .filter((it) => it.item_type === "product")
          .reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
        dayProductUnits += pUnits;

        const pSub = (inv.items || [])
          .filter((it) => it.item_type === "product")
          .reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
        dayProductSubtotal += pSub;
        dayProductDiscount += Math.max(0, pSub - pSale);

        if (productPaymentBreakdown[inv.payment_mode] !== undefined) {
          productPaymentBreakdown[inv.payment_mode] += pSale;
        }
      }
    });

    const isProductScope = saleScope === "product";
    const totalSales = isProductScope ? dayProductSales : dayAllSales;
    const subtotal = isProductScope ? dayProductSubtotal : dayAllSubtotal;
    const discount = isProductScope ? dayProductDiscount : dayAllDiscount;
    const tax = isProductScope ? 0 : dayAllTax;
    const invoiceCount = isProductScope ? dayProductInvoiceCount : dayInvoices.length;
    const paymentBreakdown = isProductScope ? productPaymentBreakdown : allPaymentBreakdown;

    const weekdayShort = dayDate.toLocaleString("en-IN", { weekday: "short" });
    const formattedLabel = `${day} ${monthName.slice(0, 3)} (${weekdayShort})`;
    const fullDateStr = dayDate.toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    dataPoints.push({
      key: `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      label: formattedLabel,
      shortLabel: `${day}`,
      fullDateStr,
      totalSales,
      subtotal,
      discount,
      tax,
      invoiceCount,
      paymentBreakdown,
      productSales: dayProductSales,
      productUnits: dayProductUnits,
      productInvoiceCount: dayProductInvoiceCount,
      isCurrent: isToday,
      isFuture,
    });
  }

  const totalSales = dataPoints.reduce((s, p) => s + p.totalSales, 0);
  const totalInvoices = dataPoints.reduce((s, p) => s + p.invoiceCount, 0);
  const totalProductSales = dataPoints.reduce((s, p) => s + p.productSales, 0);
  const totalProductUnits = dataPoints.reduce((s, p) => s + p.productUnits, 0);
  const activeDays = dataPoints.filter((p) => p.totalSales > 0);
  const isCurrentTargetMonth =
    year === actualNow.getFullYear() && month === actualNow.getMonth();
  const isFutureTargetMonth =
    year > actualNow.getFullYear() ||
    (year === actualNow.getFullYear() && month > actualNow.getMonth());
  const elapsedDays = isFutureTargetMonth
    ? 1
    : isCurrentTargetMonth
    ? Math.min(actualNow.getDate(), daysInMonth)
    : daysInMonth;
  const averageSales = Math.round(totalSales / (elapsedDays || 1));

  const peakPoint = [...dataPoints].sort((a, b) => b.totalSales - a.totalSales)[0] || null;
  const lowestActivePoint = activeDays.length > 0 ? [...activeDays].sort((a, b) => a.totalSales - b.totalSales)[0] : null;

  const isProduct = saleScope === "product";
  const titlePrefix = isCurrentTargetMonth ? "This Month's" : `${monthName} ${year}`;

  return {
    periodType: "month",
    periodTitle: isProduct ? `${titlePrefix} Retail Product Sales` : `${titlePrefix} Daily Sales`,
    dateRangeLabel: `${monthName} ${year} (1 – ${daysInMonth})`,
    totalSales,
    totalInvoices,
    averageSales,
    activeDaysCount: activeDays.length,
    peakPoint: peakPoint && peakPoint.totalSales > 0 ? peakPoint : null,
    lowestActivePoint,
    dataPoints,
    saleScope,
    totalProductSales,
    totalProductUnits,
  };
}

/**
 * Aggregates month-wise sales for the current calendar year (Jan to Dec)
 */
export function getYearMonthWiseSales(
  invoices: Invoice[],
  referenceDate: Date = new Date(),
  saleScope: SalesBreakdownScope = "all"
): PeriodicSalesSummary {
  const validInvoices = getValidInvoices(invoices);
  const now = new Date(referenceDate);
  const year = now.getFullYear();

  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  const fullMonthNames = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];

  const dataPoints: SalesDataPoint[] = [];

  for (let m = 0; m < 12; m++) {
    const monthStart = new Date(year, m, 1, 0, 0, 0, 0).getTime();
    const monthEnd = new Date(year, m + 1, 0, 23, 59, 59, 999).getTime();

    const isCurrentMonth = year === now.getFullYear() && m === now.getMonth();
    const isFuture = year === now.getFullYear() && m > now.getMonth();

    const monthInvoices = validInvoices.filter((inv) => {
      const t = new Date(inv.created_at).getTime();
      return t >= monthStart && t <= monthEnd;
    });

    let monthAllSales = 0;
    let monthAllSubtotal = 0;
    let monthAllDiscount = 0;
    let monthAllTax = 0;
    const allPaymentBreakdown = { cash: 0, upi: 0, card: 0, split: 0 };

    let monthProductSales = 0;
    let monthProductSubtotal = 0;
    let monthProductDiscount = 0;
    let monthProductUnits = 0;
    let monthProductInvoiceCount = 0;
    const productPaymentBreakdown = { cash: 0, upi: 0, card: 0, split: 0 };

    monthInvoices.forEach((inv) => {
      const grandTotal = Number(inv.grand_total) || 0;
      monthAllSales += grandTotal;
      monthAllSubtotal += Number(inv.subtotal) || 0;
      monthAllDiscount += Number(inv.discount_amount) || 0;
      monthAllTax += Number(inv.tax_amount) || 0;
      if (allPaymentBreakdown[inv.payment_mode] !== undefined) {
        allPaymentBreakdown[inv.payment_mode] += grandTotal;
      }

      const pSale = calculateInvoiceProductSaleTotal(inv);
      const hasProduct = (inv.items || []).some((it) => it.item_type === "product");
      if (pSale > 0 || hasProduct) {
        monthProductSales += pSale;
        monthProductInvoiceCount += 1;
        const pUnits = (inv.items || [])
          .filter((it) => it.item_type === "product")
          .reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
        monthProductUnits += pUnits;

        const pSub = (inv.items || [])
          .filter((it) => it.item_type === "product")
          .reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
        monthProductSubtotal += pSub;
        monthProductDiscount += Math.max(0, pSub - pSale);

        if (productPaymentBreakdown[inv.payment_mode] !== undefined) {
          productPaymentBreakdown[inv.payment_mode] += pSale;
        }
      }
    });

    const isProductScope = saleScope === "product";
    const totalSales = isProductScope ? monthProductSales : monthAllSales;
    const subtotal = isProductScope ? monthProductSubtotal : monthAllSubtotal;
    const discount = isProductScope ? monthProductDiscount : monthAllDiscount;
    const tax = isProductScope ? 0 : monthAllTax;
    const invoiceCount = isProductScope ? monthProductInvoiceCount : monthInvoices.length;
    const paymentBreakdown = isProductScope ? productPaymentBreakdown : allPaymentBreakdown;

    const formattedLabel = `${fullMonthNames[m]} ${year}`;
    const fullDateStr = `${fullMonthNames[m]} ${year}`;

    dataPoints.push({
      key: `${year}-${String(m + 1).padStart(2, "0")}`,
      label: formattedLabel,
      shortLabel: monthNames[m],
      fullDateStr,
      totalSales,
      subtotal,
      discount,
      tax,
      invoiceCount,
      paymentBreakdown,
      productSales: monthProductSales,
      productUnits: monthProductUnits,
      productInvoiceCount: monthProductInvoiceCount,
      isCurrent: isCurrentMonth,
      isFuture,
    });
  }

  const totalSales = dataPoints.reduce((s, p) => s + p.totalSales, 0);
  const totalInvoices = dataPoints.reduce((s, p) => s + p.invoiceCount, 0);
  const totalProductSales = dataPoints.reduce((s, p) => s + p.productSales, 0);
  const totalProductUnits = dataPoints.reduce((s, p) => s + p.productUnits, 0);
  const activeMonths = dataPoints.filter((p) => p.totalSales > 0);
  const elapsedMonths = now.getMonth() + 1;
  const averageSales = Math.round(totalSales / (elapsedMonths || 1));

  const peakPoint = [...dataPoints].sort((a, b) => b.totalSales - a.totalSales)[0] || null;
  const lowestActivePoint = activeMonths.length > 0 ? [...activeMonths].sort((a, b) => a.totalSales - b.totalSales)[0] : null;

  const isProduct = saleScope === "product";

  return {
    periodType: "year",
    periodTitle: isProduct ? "This Year's Retail Product Sales" : "This Year's Monthly Sales",
    dateRangeLabel: `Calendar Year ${year} (Jan – Dec)`,
    totalSales,
    totalInvoices,
    averageSales,
    activeDaysCount: activeMonths.length,
    peakPoint: peakPoint && peakPoint.totalSales > 0 ? peakPoint : null,
    lowestActivePoint,
    dataPoints,
    saleScope,
    totalProductSales,
    totalProductUnits,
  };
}

export interface ServerDailySalesRow {
  sale_date: string;
  total_sales: number | string;
  subtotal: number | string;
  discount_amount: number | string;
  tax_amount: number | string;
  invoice_count: number | string;
  cash_sales: number | string;
  upi_sales: number | string;
  card_sales: number | string;
  split_sales: number | string;
  product_sales: number | string;
  product_units: number | string;
  product_invoice_count: number | string;
}

/**
 * Overlays server-aggregated daily sales stats onto a period's dataPoints.
 * Recomputes totals, averages, peak, and lowest active days.
 */
export function applyServerSalesSummary(
  baseSummary: PeriodicSalesSummary,
  serverRows: ServerDailySalesRow[],
  saleScope: SalesBreakdownScope = "all"
): PeriodicSalesSummary {
  if (!serverRows || serverRows.length === 0) return baseSummary;

  const rowMap = new Map<string, ServerDailySalesRow>();
  serverRows.forEach((r) => {
    if (r.sale_date) {
      // Normalize to YYYY-MM-DD
      const dateKey = r.sale_date.slice(0, 10);
      rowMap.set(dateKey, r);
    }
  });

  const isProductScope = saleScope === "product";

  const updatedDataPoints: SalesDataPoint[] = baseSummary.dataPoints.map((point) => {
    const row = rowMap.get(point.key);
    if (!row) return point;

    const rowTotalSales = Number(row.total_sales) || 0;
    const rowSubtotal = Number(row.subtotal) || 0;
    const rowDiscount = Number(row.discount_amount) || 0;
    const rowTax = Number(row.tax_amount) || 0;
    const rowInvoiceCount = Number(row.invoice_count) || 0;

    const rowProdSales = Number(row.product_sales) || 0;
    const rowProdUnits = Number(row.product_units) || 0;
    const rowProdInvoiceCount = Number(row.product_invoice_count) || 0;

    const paymentBreakdown = {
      cash: Number(row.cash_sales) || 0,
      upi: Number(row.upi_sales) || 0,
      card: Number(row.card_sales) || 0,
      split: Number(row.split_sales) || 0,
    };

    return {
      ...point,
      totalSales: isProductScope ? rowProdSales : rowTotalSales,
      subtotal: isProductScope ? rowProdSales : rowSubtotal,
      discount: isProductScope ? 0 : rowDiscount,
      tax: isProductScope ? 0 : rowTax,
      invoiceCount: isProductScope ? rowProdInvoiceCount : rowInvoiceCount,
      paymentBreakdown,
      productSales: rowProdSales,
      productUnits: rowProdUnits,
      productInvoiceCount: rowProdInvoiceCount,
    };
  });

  const totalSales = updatedDataPoints.reduce((s, p) => s + p.totalSales, 0);
  const totalInvoices = updatedDataPoints.reduce((s, p) => s + p.invoiceCount, 0);
  const totalProductSales = updatedDataPoints.reduce((s, p) => s + p.productSales, 0);
  const totalProductUnits = updatedDataPoints.reduce((s, p) => s + p.productUnits, 0);
  const activeDays = updatedDataPoints.filter((p) => p.totalSales > 0);
  const elapsedDays = updatedDataPoints.filter((p) => !p.isFuture).length || 1;
  const averageSales = Math.round(totalSales / elapsedDays);

  const peakPoint = [...updatedDataPoints].sort((a, b) => b.totalSales - a.totalSales)[0] || null;
  const lowestActivePoint =
    activeDays.length > 0 ? [...activeDays].sort((a, b) => a.totalSales - b.totalSales)[0] : null;

  return {
    ...baseSummary,
    totalSales,
    totalInvoices,
    averageSales,
    activeDaysCount: activeDays.length,
    peakPoint: peakPoint && peakPoint.totalSales > 0 ? peakPoint : null,
    lowestActivePoint,
    dataPoints: updatedDataPoints,
    totalProductSales,
    totalProductUnits,
  };
}
