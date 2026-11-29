import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Clock,
  Sparkles,
  Phone,
  Mail,
  MapPin,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Terms of Service | Belezia Salon Laxmi Nagar",
  description:
    "Terms of Service for Belezia Salon Laxmi Nagar. Understand terms governing appointments, billing, vouchers, and WhatsApp notifications.",
  alternates: {
    canonical: "https://belezia-salon-billing-app.vercel.app/terms",
  },
};

export default function TermsOfServicePage() {
  const lastUpdated = "November 29, 2026";

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 selection:bg-purple-600 selection:text-white">
      {/* Top Banner Navigation */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 text-zinc-400 hover:text-white transition-colors text-xs font-semibold"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Belezia Salon</span>
          </Link>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-purple-950/60 border border-purple-500/30 text-purple-300">
              <FileText className="h-3.5 w-3.5 text-purple-400" />
              Terms & Conditions
            </span>
          </div>
        </div>
      </header>

      {/* Hero Header */}
      <section className="border-b border-zinc-800/60 bg-gradient-to-b from-purple-950/20 via-zinc-950/40 to-transparent py-12 sm:py-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
            <Clock className="h-3.5 w-3.5 text-purple-400" />
            <span>Effective & Last Updated: {lastUpdated}</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
            Terms of Service
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto leading-relaxed">
            Please read these Terms of Service carefully before utilizing our salon appointment booking, digital billing, rewards passes, and WhatsApp notification services.
          </p>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8 text-zinc-300 text-sm leading-relaxed">
        {/* 1. Acceptance of Terms */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">1</span>
            Acceptance of Terms
          </h2>
          <p>
            By booking appointments, patronizing <strong>Belezia Salon Laxmi Nagar</strong> (&quot;Belezia Salon&quot;, &quot;we&quot;, &quot;our&quot;), receiving digital receipts via WhatsApp, or claiming promotional vouchers, you agree to be bound by these Terms of Service. If you do not agree to these terms, please inform our reception team to opt out of digital communication and billing receipts.
          </p>
        </section>

        {/* 2. Salon Services & Appointments */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">2</span>
            Salon Services & Appointments
          </h2>
          <p>
            Service prices, packages, and duration are subject to change. Appointments are scheduled based on stylist availability. We appreciate at least 2 hours notice for cancellations or rescheduling.
          </p>
        </section>

        {/* 3. WhatsApp Business Communication */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">3</span>
            WhatsApp Business Communication & Consent
          </h2>
          <p>
            By providing your mobile telephone number during checkout, billing, or appointment scheduling, you consent to receive transactional and informational WhatsApp messages, including:
          </p>
          <ul className="space-y-2 list-none pt-1 text-xs">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Digital GST invoices and itemized service bills</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Appointment booking reminders and schedule updates</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Exclusive event passes and loyalty reward vouchers</span>
            </li>
          </ul>
          <p className="text-xs text-zinc-400 pt-2">
            You may withdraw consent for promotional messages at any time by replying <code>STOP</code> to any WhatsApp message received from us.
          </p>
        </section>

        {/* 4. Promotional Offers & Single-Use Vouchers */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">4</span>
            Promotional Offers & Campaign Vouchers
          </h2>
          <p>
            Promotional passes (such as VIP Event Passes, Spin-the-Wheel rewards, and brand consultations) are single-use only, non-transferable, and cannot be redeemed for cash.
          </p>
          <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/20 text-amber-200 text-xs space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
              Campaign Event Terms
            </p>
            <p className="text-zinc-400 leading-relaxed">
              Special brand event offers and complimentary consultation gifts are strictly valid on announced event dates on a first-come, first-served basis, while supplier inventory lasts.
            </p>
          </div>
        </section>

        {/* 5. Limitation of Liability */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">5</span>
            Limitation of Liability
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            While Belezia Salon takes all reasonable precautions with hygiene and professional haircare/skincare standards, clients are advised to inform stylists of any pre-existing skin conditions or allergies prior to treatment. We are not liable for delayed delivery of WhatsApp messages resulting from carrier or network outages.
          </p>
        </section>

        {/* 6. Contact Information */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">6</span>
            Contact & Queries
          </h2>
          <p className="text-xs text-zinc-400">
            For questions regarding these Terms, contact us at:
          </p>
          <div className="text-xs space-y-1 text-zinc-300">
            <p><strong>Belezia Salon Laxmi Nagar</strong></p>
            <p>Shop 14-16, Main Market, Laxmi Nagar, New Delhi 110092</p>
            <p>Email: <a href="mailto:expertsatbelezia@gmail.com" className="text-purple-400 underline">expertsatbelezia@gmail.com</a> • Phone: +91 7290828680</p>
          </div>
        </section>

        {/* Footer Navigation */}
        <div className="pt-8 border-t border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <p>© {new Date().getFullYear()} Belezia Salon Laxmi Nagar. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-zinc-300 transition-colors">
              Privacy Policy
            </Link>
            <span>•</span>
            <Link href="/data-deletion" className="hover:text-zinc-300 transition-colors">
              Data Deletion
            </Link>
            <span>•</span>
            <Link href="/" className="hover:text-zinc-300 transition-colors">
              Home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
