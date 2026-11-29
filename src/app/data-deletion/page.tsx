import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  Trash2,
  ShieldCheck,
  CheckCircle2,
  Mail,
  Phone,
  MapPin,
  ArrowLeft,
  Clock,
  AlertTriangle,
} from "lucide-react";

export const metadata: Metadata = {
  title: "User Data Deletion Instructions | Belezia Salon Laxmi Nagar",
  description:
    "Instructions for requesting user data deletion for Belezia Salon Laxmi Nagar and Meta WhatsApp Business Platform integrations.",
  alternates: {
    canonical: "https://belezia-salon-billing-app.vercel.app/data-deletion",
  },
};

export default function DataDeletionPage() {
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
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-950/60 border border-red-500/30 text-red-300">
              <Trash2 className="h-3.5 w-3.5 text-red-400" />
              Data Deletion Guide
            </span>
          </div>
        </div>
      </header>

      {/* Hero Header */}
      <section className="border-b border-zinc-800/60 bg-gradient-to-b from-red-950/15 via-zinc-950/40 to-transparent py-12 sm:py-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
            <Clock className="h-3.5 w-3.5 text-purple-400" />
            <span>Last Updated: {lastUpdated}</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
            User Data Deletion Instructions
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto leading-relaxed">
            In compliance with the Meta Platform Terms and global data protection regulations, this page outlines how users can delete their personal data and interaction history from Belezia Salon systems.
          </p>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8 text-zinc-300 text-sm leading-relaxed">
        {/* Step-by-Step Instructions */}
        <section className="space-y-4 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Trash2 className="h-5 w-5 text-purple-400" />
            How to Request Deletion of Your Data
          </h2>
          <p className="text-xs text-zinc-400">
            If you have interacted with Belezia Salon Laxmi Nagar via our salon billing app, customer promotions, or WhatsApp Business Platform, you can request full deletion of your profile through any of the following methods:
          </p>

          <div className="space-y-4 pt-2">
            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
              <div className="flex items-center gap-2 text-white font-semibold text-xs">
                <span className="w-5 h-5 rounded-full bg-purple-600/30 text-purple-400 flex items-center justify-center font-mono">1</span>
                Option 1: Request via Email (Recommended)
              </div>
              <p className="text-xs text-zinc-400 pl-7">
                Send an email to{" "}
                <a href="mailto:expertsatbelezia@gmail.com" className="text-purple-400 underline font-medium">
                  expertsatbelezia@gmail.com
                </a>{" "}
                with the subject line:
                <br />
                <code className="inline-block mt-1 bg-zinc-900 px-2 py-1 rounded text-purple-300 border border-zinc-800">
                  Data Deletion Request - [Your Phone Number]
                </code>
              </p>
              <p className="text-xs text-zinc-400 pl-7">
                Include your full name and the phone number used at Belezia Salon.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
              <div className="flex items-center gap-2 text-white font-semibold text-xs">
                <span className="w-5 h-5 rounded-full bg-purple-600/30 text-purple-400 flex items-center justify-center font-mono">2</span>
                Option 2: Request via WhatsApp
              </div>
              <p className="text-xs text-zinc-400 pl-7">
                Send a WhatsApp message with the exact text <strong className="text-white">&quot;DELETE MY DATA&quot;</strong> to our verified WhatsApp Business number:
                <br />
                <a
                  href="https://wa.me/917290828680?text=DELETE%20MY%20DATA"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 mt-1 text-purple-400 underline font-semibold"
                >
                  <Phone className="h-3.5 w-3.5" />
                  +91 7290828680
                </a>
              </p>
            </div>

            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
              <div className="flex items-center gap-2 text-white font-semibold text-xs">
                <span className="w-5 h-5 rounded-full bg-purple-600/30 text-purple-400 flex items-center justify-center font-mono">3</span>
                Option 3: In-Person Request
              </div>
              <p className="text-xs text-zinc-400 pl-7">
                Visit our reception desk at Shop 14-16, Main Market, Laxmi Nagar, New Delhi 110092 and ask the duty manager to remove your contact details from the customer database.
              </p>
            </div>
          </div>
        </section>

        {/* What gets deleted */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            What Happens to Your Information
          </h2>
          <ul className="space-y-2 list-none pt-1 text-xs">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>Your name, phone number, loyalty profile, and marketing opt-ins are deleted from our database within <strong>30 days</strong>.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>You will receive an automated confirmation email or SMS once the deletion is finalized.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="text-zinc-400">
                <strong>Statutory Exception:</strong> Records of past sales invoices and tax filings are legally required to be maintained for audit under Indian Goods and Services Tax (GST) laws and cannot be expunged before the statutory retention period.
              </span>
            </li>
          </ul>
        </section>

        {/* Footer Navigation */}
        <div className="pt-8 border-t border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <p>© {new Date().getFullYear()} Belezia Salon Laxmi Nagar. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-zinc-300 transition-colors">
              Privacy Policy
            </Link>
            <span>•</span>
            <Link href="/terms" className="hover:text-zinc-300 transition-colors">
              Terms of Service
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
