"use client";

import React, { useState, useRef } from "react";
import { useApp } from "@/context/AppContext";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import html2canvas from "html2canvas-pro";
import jsPDF from "jspdf";
import {
  MessageCircle,
  Download,
  Copy,
  CheckCircle2,
  FileText,
  Sparkles,
  Phone,
  ExternalLink,
  Loader2,
  Check,
} from "lucide-react";
import {
  formatCurrency,
  generateWhatsAppReceiptUrl,
  generateWhatsAppMessageText,
} from "@/lib/utils";
import { resolveInvoiceLoyaltySummary } from "@/lib/loyaltyUtils";
import { ThermalReceipt } from "./ThermalReceipt";

export function WhatsAppShareModal() {
  const {
    whatsAppInvoice,
    setWhatsAppInvoice,
    settings,
    staff,
    customers,
    customerLoyalty,
    loyaltySettings,
  } = useApp();
  const receiptCardRef = useRef<HTMLDivElement>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [receiptFormat, setReceiptFormat] = useState<"80mm" | "58mm" | "a4">(
    settings.thermal_width || "80mm"
  );
  const [copiedText, setCopiedText] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  if (!whatsAppInvoice) return null;

  const loyaltySummary = resolveInvoiceLoyaltySummary({
    invoice: whatsAppInvoice,
    customerLoyaltyList: customerLoyalty,
    allCustomers: customers,
    loyaltySettings,
  });

  const { text: fullWhatsAppText, receiptUrl: publicReceiptUrl } = generateWhatsAppMessageText(
    whatsAppInvoice,
    settings,
    loyaltySummary
  );

  const cleanPhone = (whatsAppInvoice.customer_phone || "").replace(/[^\d]/g, "");
  const formattedPhone = cleanPhone.length >= 10
    ? `+91 ${cleanPhone.slice(-10, -5)} ${cleanPhone.slice(-5)}`
    : whatsAppInvoice.customer_phone || "Not Provided";

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  };

  // 1. CAPTURE RECEIPT ELEMENT TO CANVAS
  const generateReceiptCanvas = async (): Promise<HTMLCanvasElement | null> => {
    if (!receiptCardRef.current) return null;
    try {
      const canvas = await html2canvas(receiptCardRef.current, {
        scale: 2.5,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      } as any);
      return canvas;
    } catch (err) {
      console.error("Canvas capture error:", err);
      return null;
    }
  };

  // 2. GENERATE PNG IMAGE BLOB
  const generateImageBlob = async (): Promise<Blob | null> => {
    const canvas = await generateReceiptCanvas();
    if (!canvas) return null;
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/png", 1.0);
    });
  };

  // 3. GENERATE PDF BLOB (MATCHES PRINT POPUP RECEIPT & FORMAT)
  const generatePdfBlob = async (): Promise<{ blob: Blob; filename: string } | null> => {
    const canvas = await generateReceiptCanvas();
    if (!canvas) return null;

    const imgData = canvas.toDataURL("image/png");
    const isA4 = receiptFormat === "a4";
    const imgWidth = isA4 ? 190 : receiptFormat === "58mm" ? 58 : 80;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    const pdf = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: isA4 ? "a4" : [imgWidth, Math.max(imgHeight + 10, 100)],
    });

    pdf.addImage(imgData, "PNG", isA4 ? 10 : 0, isA4 ? 10 : 5, imgWidth, imgHeight);
    const blob = pdf.output("blob");
    const filename = `Belezia_Bill_${whatsAppInvoice.invoice_number}.pdf`;
    return { blob, filename };
  };

  // 4. ACTION: SEND ON WHATSAPP + AUTO-COPY RECEIPT IMAGE
  const handleSendWhatsApp = async () => {
    setIsGenerating(true);
    try {
      // 1. Try to copy the bill image to clipboard for instant pasting (Ctrl+V / Cmd+V)
      const imageBlob = await generateImageBlob();
      if (imageBlob && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": imageBlob }),
          ]);
          showToast("📋 Bill image copied to clipboard! Press Ctrl+V (or Cmd+V) in WhatsApp to send the image.");
        } catch (clipErr) {
          console.warn("Clipboard image copy not permitted:", clipErr);
        }
      }

      // 2. Open WhatsApp Web / App with itemized formatted text
      const waUrl = generateWhatsAppReceiptUrl(whatsAppInvoice, settings, loyaltySummary);
      window.open(waUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      console.error("WhatsApp share error:", err);
    } finally {
      setIsGenerating(false);
    }
  };

  // 5. ACTION: DOWNLOAD PDF (MATCHES INVOICE SETTLED & READY POPUP RECEIPT)
  const handleDownloadPdf = async () => {
    setIsGenerating(true);
    try {
      const pdfData = await generatePdfBlob();
      if (!pdfData) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(pdfData.blob);
      link.download = pdfData.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast("📄 PDF Invoice downloaded successfully!");
    } catch (err) {
      console.error("PDF download error:", err);
    } finally {
      setIsGenerating(false);
    }
  };

  // 6. ACTION: COPY FULL WHATSAPP MESSAGE TEXT
  const handleCopyMessageText = async () => {
    try {
      await navigator.clipboard.writeText(fullWhatsAppText);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 3000);
      showToast("📋 WhatsApp message text copied to clipboard!");
    } catch (err) {
      console.error("Copy text error:", err);
    }
  };

  // 7. ACTION: COPY DIGITAL BILL LINK
  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicReceiptUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
      showToast("🔗 Digital Bill link copied to clipboard!");
    } catch (err) {
      console.error("Copy link error:", err);
    }
  };


  return (
    <Dialog open={!!whatsAppInvoice} onOpenChange={(open) => !open && setWhatsAppInvoice(null)} maxWidth="lg">
      <DialogHeader>
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0 shadow-lg shadow-emerald-950/40">
              <MessageCircle className="h-6 w-6" />
            </div>
            <div>
              <DialogTitle className="text-white text-base font-bold flex items-center gap-2">
                <span>Send WhatsApp Bill & Digital Receipt</span>
                <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/30 text-[10px] uppercase font-mono">
                  #{whatsAppInvoice.invoice_number}
                </Badge>
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-400 mt-0.5">
                Send itemized bill, attach PDF / image receipt, or copy to clipboard for WhatsApp Web.
              </DialogDescription>
            </div>
          </div>
        </div>
      </DialogHeader>

      {/* TOAST FEEDBACK NOTIFICATION */}
      {toastMessage && (
        <div className="mx-6 mt-3 p-3 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 text-xs font-medium flex items-center gap-2 animate-in slide-in-from-top-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 p-6 pt-4 max-h-[75vh] overflow-y-auto">
        {/* LEFT COLUMN: CLIENT & QUICK SHARE ACTIONS */}
        <div className="md:col-span-7 space-y-4">
          {/* CLIENT SUMMARY CARD */}
          <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Recipient Client:</span>
              <Badge variant="outline" className="text-[10px] text-purple-300 border-purple-800/60">
                {whatsAppInvoice.status.toUpperCase()}
              </Badge>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-xl bg-purple-600/30 text-purple-300 font-bold flex items-center justify-center text-xs">
                  {whatsAppInvoice.customer_name?.charAt(0) || "G"}
                </div>
                <div>
                  <div className="text-xs font-bold text-white">{whatsAppInvoice.customer_name}</div>
                  <div className="text-[11px] text-zinc-400 font-mono flex items-center gap-1">
                    <Phone className="h-3 w-3 text-emerald-400" />
                    <span>{formattedPhone}</span>
                  </div>
                </div>
              </div>

              <div className="text-right font-mono">
                <div className="text-xs text-zinc-400">Grand Total</div>
                <div className="text-base font-extrabold text-emerald-400">
                  {formatCurrency(whatsAppInvoice.grand_total, settings.currency_symbol)}
                </div>
              </div>
            </div>
          </div>

          {/* PRIMARY ACTION 1: 1-CLICK SEND ON WHATSAPP + COPY BILL IMAGE */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/60 via-zinc-900 to-zinc-950 border border-emerald-500/40 shadow-xl space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-emerald-500 text-zinc-950 flex items-center justify-center font-bold shrink-0 mt-0.5 shadow-md shadow-emerald-500/30">
                <MessageCircle className="h-4 w-4 fill-current" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span>Send on WhatsApp (Direct Chat + Auto-Copy Image)</span>
                  <span className="text-[9px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded font-mono font-bold">Recommended</span>
                </h4>
                <p className="text-[11px] text-zinc-300 mt-1 leading-relaxed">
                  Opens WhatsApp chat with client details pre-filled and automatically copies the crisp bill image to your clipboard. Just press <kbd className="px-1 py-0.5 bg-zinc-800 rounded text-white font-mono text-[10px]">Ctrl+V</kbd> (or <kbd className="px-1 py-0.5 bg-zinc-800 rounded text-white font-mono text-[10px]">Cmd+V</kbd>) to send the image receipt directly!
                </p>
              </div>
            </div>

            <Button
              type="button"
              onClick={handleSendWhatsApp}
              disabled={isGenerating}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs shadow-lg shadow-emerald-600/30 gap-2 cursor-pointer transition-all"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Preparing Bill Image...</span>
                </>
              ) : (
                <>
                  <MessageCircle className="h-4 w-4 fill-current" />
                  <span>Open WhatsApp & Copy Bill Image</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-70 ml-auto" />
                </>
              )}
            </Button>
          </div>

          {/* DIGITAL BILL PUBLIC LINK & MESSAGE HELPER */}
          <div className="p-3.5 rounded-2xl bg-zinc-950/80 border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-emerald-400" />
                <span>Customer Download Link (PDF / Image):</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isGenerating}
                  className="text-[10px] text-blue-300 hover:text-blue-200 font-mono font-bold flex items-center gap-1 cursor-pointer bg-blue-950/60 px-2 py-0.5 rounded-md border border-blue-500/30 disabled:opacity-50"
                >
                  <Download className="h-3 w-3" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="text-[10px] text-emerald-400 hover:text-emerald-300 font-mono font-bold flex items-center gap-1 cursor-pointer bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-500/30"
                >
                  {copiedLink ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedLink ? "Link Copied!" : "Copy Link"}</span>
                </button>
              </div>
            </div>

            <div className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2">
              <span className="text-[11px] text-emerald-300 font-mono truncate select-all">
                {publicReceiptUrl}
              </span>
              <a
                href={publicReceiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white shrink-0"
                title="Open Public Receipt Page"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[10px] text-zinc-400">Includes live bill link &amp; items</span>
              <button
                type="button"
                onClick={handleCopyMessageText}
                className="text-[10px] text-purple-400 hover:text-purple-300 font-semibold flex items-center gap-1 cursor-pointer"
              >
                {copiedText ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copiedText ? "Message Copied!" : "Copy WhatsApp Text Message"}</span>
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: RECEIPT PREVIEW (EXACT MATCH TO INVOICE SETTLED & READY POPUP) */}
        <div className="md:col-span-5 flex flex-col items-center">
          <div className="w-full max-w-[340px] flex items-center justify-between gap-2 mb-1.5">
            <div className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-purple-400" />
              <span>Receipt Preview</span>
            </div>
            <div className="flex items-center gap-1">
              {(["80mm", "58mm", "a4"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setReceiptFormat(fmt)}
                  className={`px-1.5 py-0.5 text-[10px] font-bold rounded transition-colors ${
                    receiptFormat === fmt
                      ? "bg-purple-600 text-white"
                      : "bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800"
                  }`}
                >
                  {fmt === "a4" ? "A4" : fmt}
                </button>
              ))}
            </div>
          </div>

          {/* CAPTURE WRAPPER */}
          <div className="w-full max-w-[340px] max-h-[60vh] overflow-y-auto rounded-2xl shadow-2xl border border-zinc-700/80 bg-white">
            <div ref={receiptCardRef} className="bg-white p-1">
              <ThermalReceipt
                invoice={whatsAppInvoice}
                settings={settings}
                staffList={staff}
                format={receiptFormat}
                loyaltySummary={loyaltySummary}
                areaId="whatsapp-printable-receipt-area"
              />
            </div>
          </div>
        </div>
      </div>

      <DialogFooter className="gap-2 border-t border-zinc-800 pt-3 flex-wrap justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => setWhatsAppInvoice(null)}
          className="text-xs"
        >
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
