"use client";

import React, { useEffect, useState, useRef } from "react";
import { useParams } from "next/navigation";
import { supabase, isSupabaseConfigured } from "@/lib/supabaseClient";
import { Storage, DEFAULT_SETTINGS, DEFAULT_STAFF } from "@/lib/storage";
import { CustomerLoyalty, Invoice, LoyaltySettings, SalonSettings, Staff } from "@/types";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  DEFAULT_LOYALTY_SETTINGS,
  resolveInvoiceLoyaltySummary,
} from "@/lib/loyaltyUtils";
import { ThermalReceipt } from "@/components/invoice/ThermalReceipt";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import html2canvas from "html2canvas-pro";
import jsPDF from "jspdf";
import {
  Scissors,
  Download,
  Image as ImageIcon,
  Star,
  ExternalLink,
  Loader2,
  AlertCircle,
} from "lucide-react";

export default function PublicReceiptPage() {
  const params = useParams();
  const invoiceId = params?.id as string;

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [settings, setSettings] = useState<SalonSettings>(DEFAULT_SETTINGS);
  const [staff, setStaff] = useState<Staff[]>(DEFAULT_STAFF);
  const [customerLoyalty, setCustomerLoyalty] = useState<CustomerLoyalty | null>(null);
  const [loyaltySettings, setLoyaltySettings] = useState<LoyaltySettings>(DEFAULT_LOYALTY_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const receiptRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function fetchReceiptData() {
      if (!invoiceId) return;

      try {
        setLoading(true);

        // 1. Check local storage first
        const localInvoices = Storage.getInvoices();
        const localInv = localInvoices.find(
          (inv) => inv.id === invoiceId || inv.invoice_number === invoiceId
        );

        if (localInv) {
          setInvoice(localInv);
          setSettings(Storage.getSettings());
          setStaff(Storage.getStaff());
          setLoyaltySettings(Storage.getLoyaltySettings());
          if (localInv.customer_id) {
            const localLoyalty = Storage.getCustomerLoyalty().find(
              (l) => l.customer_id === localInv.customer_id
            );
            if (localLoyalty) setCustomerLoyalty(localLoyalty);
          }
          setLoading(false);
          return;
        }

        // 2. Fetch from Supabase PostgreSQL if configured
        if (isSupabaseConfigured() && supabase) {
          const isValidUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invoiceId);

          let query = supabase.from("invoices").select("*, invoice_items(*)");
          if (isValidUUID) {
            query = query.or(`id.eq.${invoiceId},invoice_number.eq.${invoiceId}`);
          } else {
            query = query.eq("invoice_number", invoiceId);
          }

          const { data: invData, error: invErr } = await query.maybeSingle();

          if (invData && !invErr) {
            const formattedInvoice: Invoice = {
              ...invData,
              subtotal: Number(invData.subtotal) || 0,
              tax_amount: Number(invData.tax_amount) || 0,
              discount_amount: Number(invData.discount_amount) || 0,
              eligible_service_amount: Number(invData.eligible_service_amount) || 0,
              points_earned: Number(invData.points_earned) || 0,
              points_used: Number(invData.points_used) || 0,
              loyalty_discount_amount: Number(invData.loyalty_discount_amount) || 0,
              point_value_snapshot: invData.point_value_snapshot !== null && invData.point_value_snapshot !== undefined
                ? Number(invData.point_value_snapshot)
                : undefined,
              expiry_days_snapshot: invData.expiry_days_snapshot !== null && invData.expiry_days_snapshot !== undefined
                ? Number(invData.expiry_days_snapshot)
                : undefined,
              grand_total: Number(invData.grand_total) || 0,
              items: (invData.invoice_items || []).map((it: any) => ({
                ...it,
                unit_price: Number(it.unit_price) || 0,
                discount: Number(it.discount) || 0,
                total_price: Number(it.total_price) || 0,
              })),
            };

            setInvoice(formattedInvoice);

            // Fetch settings, staff, and customer loyalty balance
            const [settingsRes, staffRes, loyaltySettingsRes, custLoyaltyRes] = await Promise.all([
              supabase.from("salon_settings").select("*").single(),
              supabase.from("staff").select("*"),
              supabase.from("loyalty_settings").select("*").limit(1).maybeSingle(),
              formattedInvoice.customer_id
                ? supabase
                    .from("customer_loyalty")
                    .select("*")
                    .eq("customer_id", formattedInvoice.customer_id)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
            ]);

            if (settingsRes.data) setSettings(settingsRes.data);
            if (staffRes.data) setStaff(staffRes.data);
            if (loyaltySettingsRes.data) setLoyaltySettings(loyaltySettingsRes.data);
            if (custLoyaltyRes.data) setCustomerLoyalty(custLoyaltyRes.data);

            setLoading(false);
            return;
          }
        }

        setError("Invoice not found or expired.");
      } catch (err) {
        console.error("Receipt load error:", err);
        setError("Unable to load receipt details.");
      } finally {
        setLoading(false);
      }
    }

    fetchReceiptData();
  }, [invoiceId]);

  useEffect(() => {
    if (invoice) {
      document.title = `Tax Invoice #${invoice.invoice_number} | Belezia Salon Laxmi Nagar`;
    } else {
      document.title = "Tax Invoice | Belezia Salon Laxmi Nagar";
    }
  }, [invoice]);

  // DOWNLOAD PDF
  const handleDownloadPdf = async () => {
    if (!receiptRef.current || !invoice) return;
    setIsExporting(true);
    try {
      const canvas = await html2canvas(receiptRef.current, {
        scale: 2.5,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      } as any);

      const imgData = canvas.toDataURL("image/png");
      const receiptFormat = (settings.thermal_width || "80mm") as "80mm" | "58mm" | "a4";
      const isA4 = receiptFormat === "a4";
      const imgWidth = isA4 ? 190 : receiptFormat === "58mm" ? 58 : 80;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: isA4 ? "a4" : [imgWidth, Math.max(imgHeight + 10, 100)],
      });

      pdf.addImage(imgData, "PNG", isA4 ? 10 : 0, isA4 ? 10 : 5, imgWidth, imgHeight);
      pdf.save(`Belezia_Bill_${invoice.invoice_number}.pdf`);
    } catch (err) {
      console.error("PDF generation error:", err);
    } finally {
      setIsExporting(false);
    }
  };

  // SAVE IMAGE (PNG)
  const handleDownloadImage = async () => {
    if (!receiptRef.current || !invoice) return;
    setIsExporting(true);
    try {
      const canvas = await html2canvas(receiptRef.current, {
        scale: 2.5,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      } as any);

      const link = document.createElement("a");
      link.download = `Belezia_Bill_${invoice.invoice_number}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch (err) {
      console.error("Image generation error:", err);
    } finally {
      setIsExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] text-white p-4">
        <div className="flex flex-col items-center gap-3 animate-pulse">
          <div className="h-12 w-12 rounded-2xl bg-purple-600/30 text-purple-400 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <p className="text-sm font-semibold text-zinc-300">Retrieving Digital Invoice...</p>
        </div>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] text-white p-6 text-center">
        <div className="h-14 w-14 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mb-3 border border-rose-500/30">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-bold text-white">Invoice Not Found</h2>
        <p className="text-xs text-zinc-400 max-w-sm mt-1">
          {error || "The requested bill could not be found or has expired."}
        </p>
      </div>
    );
  }

  const receiptFormat = (settings.thermal_width || "80mm") as "80mm" | "58mm" | "a4";
  const loyaltySummary = resolveInvoiceLoyaltySummary({
    invoice,
    directCustomerLoyalty: customerLoyalty,
    loyaltySettings,
  });

  return (
    <div className="min-h-screen bg-[#09090b] text-white py-6 px-3 flex flex-col items-center justify-center">
      {/* TOP HEADER CONTROLS */}
      <div className="w-full max-w-[400px] mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-gradient-to-tr from-purple-600 to-pink-500 flex items-center justify-center text-white">
            <Scissors className="h-4 w-4 -rotate-45" />
          </div>
          <span className="text-xs font-bold text-zinc-200">Digital Tax Invoice</span>
        </div>

        <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/30 text-[10px] uppercase font-mono">
          {invoice.status.toUpperCase()}
        </Badge>
      </div>

      {/* EXACT SAME PRINT RECEIPT RENDERED FOR PDF & IMAGE DOWNLOAD */}
      <div
        className={`w-full ${
          receiptFormat === "a4" ? "max-w-[700px]" : "max-w-[360px]"
        } rounded-2xl overflow-hidden shadow-2xl border border-zinc-700/80 bg-white`}
      >
        <div ref={receiptRef} className="bg-white p-1.5">
          <ThermalReceipt
            invoice={invoice}
            settings={settings}
            staffList={staff}
            format={receiptFormat}
            loyaltySummary={loyaltySummary}
            areaId="public-printable-receipt-area"
          />
        </div>
      </div>

      {/* BOTTOM ACTION BUTTONS */}
      <div className="w-full max-w-[400px] mt-4 grid grid-cols-2 gap-2.5">
        <Button
          type="button"
          onClick={handleDownloadPdf}
          disabled={isExporting}
          className="h-11 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs shadow-lg shadow-purple-600/30 gap-1.5 cursor-pointer"
        >
          <Download className="h-4 w-4" />
          <span>Download PDF</span>
        </Button>

        <Button
          type="button"
          onClick={handleDownloadImage}
          disabled={isExporting}
          variant="outline"
          className="h-11 rounded-2xl border-zinc-700 text-zinc-200 hover:text-white hover:bg-zinc-800 font-bold text-xs gap-1.5 cursor-pointer"
        >
          <ImageIcon className="h-4 w-4 text-pink-400" />
          <span>Save Image</span>
        </Button>
      </div>

      {/* GOOGLE REVIEW LINK */}
      {settings.google_review_url && (
        <a
          href={settings.google_review_url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 text-xs text-purple-400 hover:text-purple-300 font-semibold flex items-center gap-1.5 transition-colors"
        >
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
          <span>Rate Us on Google (5-Stars)</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}
