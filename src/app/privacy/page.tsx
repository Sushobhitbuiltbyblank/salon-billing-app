import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ShieldCheck,
  Lock,
  Mail,
  Phone,
  MapPin,
  Clock,
  Trash2,
  FileText,
  CheckCircle2,
  ChevronRight,
  ArrowLeft,
  Sparkles,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy | Belezia Salon Laxmi Nagar",
  description:
    "Privacy Policy for Belezia Salon Laxmi Nagar and its WhatsApp Business Platform integration. Learn how we collect, use, and protect your information.",
  alternates: {
    canonical: "https://belezia-salon-billing-app.vercel.app/privacy",
  },
};

export default function PrivacyPolicyPage() {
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
              <ShieldCheck className="h-3.5 w-3.5 text-purple-400" />
              Official Policy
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
            Privacy Policy
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto leading-relaxed">
            Belezia Salon Laxmi Nagar is committed to safeguarding your personal data and ensuring full transparency in our WhatsApp Business, billing, and salon management systems.
          </p>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-10 text-zinc-300 text-sm leading-relaxed">
        {/* 1. Introduction */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">1</span>
            Introduction & Scope
          </h2>
          <p>
            This Privacy Policy applies to the services offered by <strong>Belezia Salon Laxmi Nagar</strong> (&quot;we&quot;, &quot;our&quot;, or &quot;us&quot;), located at Shop 14-16, Main Market, Laxmi Nagar, New Delhi, India, through our salon point-of-sale (POS) billing application, customer portals, promotional platforms, and automated WhatsApp Business messaging services (&quot;Services&quot;).
          </p>
          <p>
            By booking a salon service, receiving digital invoices, participating in our customer rewards, or communicating with us over WhatsApp, you acknowledge and consent to the collection and handling of your data in accordance with this policy.
          </p>
        </section>

        {/* 2. Information We Collect */}
        <section className="space-y-4 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">2</span>
            Information We Collect
          </h2>
          <p>
            We collect only the minimum personal information necessary to deliver exceptional salon services, generate compliant tax invoices, and communicate relevant updates:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-850 space-y-1.5">
              <h3 className="font-semibold text-white text-xs">Customer Profile Data</h3>
              <p className="text-xs text-zinc-400 leading-normal">
                Full name, mobile telephone number, gender preference, and optional birthday / anniversary dates for loyalty perks.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-850 space-y-1.5">
              <h3 className="font-semibold text-white text-xs">Transaction & Billing Data</h3>
              <p className="text-xs text-zinc-400 leading-normal">
                Itemized salon services availed, haircare products purchased, stylist assigned, invoice numbers, amounts, payment mode (Cash, UPI, Card), and GST details.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-850 space-y-1.5">
              <h3 className="font-semibold text-white text-xs">WhatsApp Messaging Metadata</h3>
              <p className="text-xs text-zinc-400 leading-normal">
                WhatsApp Phone Number ID, Business-Scoped User ID (BSUID), message delivery receipts, status webhooks, and customer query message text sent to our official business number.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-850 space-y-1.5">
              <h3 className="font-semibold text-white text-xs">Rewards & Voucher Data</h3>
              <p className="text-xs text-zinc-400 leading-normal">
                Unique promotional offer codes (e.g. VIP campaign passes, Spin-the-Wheel rewards), claim timestamps, and redemption verification logs.
              </p>
            </div>
          </div>
        </section>

        {/* 3. How We Use Your Information */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">3</span>
            How We Use Your Information
          </h2>
          <ul className="space-y-2 list-none pt-1">
            {[
              "Digital Invoicing: Sending digital GST tax invoices and PDF receipt download links directly to your WhatsApp number upon checkout.",
              "Appointment Operations: Sending booking confirmations, stylist reminders, and schedule notifications.",
              "Reward Passes: Delivering verified single-use promotional vouchers and event invitations (e.g. L’Oréal Professionnel Consultation Day).",
              "Customer Support: Responding to service queries, pricing questions, and salon directions.",
              "Statutory Compliance: Fulfilling mandatory tax, auditing, and financial record-keeping obligations under Indian law.",
            ].map((item, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* 4. WhatsApp Business & Meta Cloud API Integration */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">4</span>
            WhatsApp Business Cloud API Integration
          </h2>
          <p>
            Our messaging system connects directly to Meta Platforms, Inc. / Meta Ireland Ltd. (&quot;Meta&quot;) using the official <strong>WhatsApp Business Cloud API</strong>.
          </p>
          <p>
            When we send you a digital invoice or event confirmation, your phone number and notification content are transmitted securely to Meta servers to deliver the message to your WhatsApp application. Meta processes this information in accordance with the{" "}
            <a
              href="https://www.whatsapp.com/legal/business-data-processing-terms"
              target="_blank"
              rel="noopener noreferrer"
              className="text-purple-400 underline hover:text-purple-300"
            >
              WhatsApp Business Data Processing Terms
            </a>.
          </p>
          <div className="p-3.5 rounded-xl bg-purple-950/30 border border-purple-500/20 text-purple-200 text-xs flex items-start gap-2.5">
            <Sparkles className="h-4 w-4 text-purple-400 shrink-0 mt-0.5" />
            <span>
              <strong>Zero Selling Policy:</strong> Belezia Salon does not sell, lease, trade, or monetize customer contact lists or personal data with any advertising broker or third-party marketing agency.
            </span>
          </div>
        </section>

        {/* 5. Data Security & Storage */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">5</span>
            Data Security & Storage
          </h2>
          <p>
            We implement administrative, technical, and physical safeguards designed to protect personal information against unauthorized access, loss, or disclosure:
          </p>
          <ul className="space-y-2 list-none pt-1 text-xs">
            <li className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span><strong>Transport Security:</strong> All API communication and public web access use TLS 1.3 / HTTPS encryption.</span>
            </li>
            <li className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span><strong>Database Protection:</strong> Cloud database storage is secured with row-level security (RLS) and encrypted at rest.</span>
            </li>
            <li className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span><strong>Access Control:</strong> Administrative controls and POS access are strictly restricted to authorized salon management personnel.</span>
            </li>
          </ul>
        </section>

        {/* 6. User Rights & WhatsApp Opt-Out */}
        <section className="space-y-3 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">6</span>
            User Rights & Opt-Out Choice
          </h2>
          <p>
            You have full control over your personal data:
          </p>
          <ul className="space-y-1.5 list-disc list-inside text-xs pl-1">
            <li><strong>Right to Access:</strong> You can request a summary of your billing records and service history.</li>
            <li><strong>Right to Rectification:</strong> You can ask our reception team to correct outdated phone numbers or names.</li>
            <li><strong>WhatsApp Opt-Out:</strong> You can stop receiving promotional messages at any time by replying <code>STOP</code> to our WhatsApp messages, or by notifying front desk staff.</li>
          </ul>
        </section>

        {/* 7. User Data Deletion Instructions (Mandatory Meta Section) */}
        <section id="data-deletion" className="space-y-4 p-6 rounded-2xl bg-zinc-950 border-2 border-purple-500/40 shadow-xl">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-purple-400" />
              User Data Deletion Instructions
            </h2>
            <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
              Meta Platform Requirement
            </span>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">
            In compliance with Meta Platform Terms and global privacy regulations, users may request the deletion of their personal information and WhatsApp interaction history at any time.
          </p>

          <div className="p-4 rounded-xl bg-zinc-900 border border-zinc-800 space-y-3 text-xs">
            <p className="font-semibold text-white">How to submit a data deletion request:</p>
            <ol className="space-y-2 list-decimal list-inside text-zinc-300">
              <li>
                <strong>By Email:</strong> Send an email to{" "}
                <a href="mailto:expertsatbelezia@gmail.com" className="text-purple-400 underline">
                  expertsatbelezia@gmail.com
                </a>{" "}
                with the subject line <code className="bg-zinc-800 px-1 py-0.5 rounded text-white">&quot;Data Deletion Request&quot;</code> along with your registered phone number.
              </li>
              <li>
                <strong>By WhatsApp:</strong> Send a message containing the phrase{" "}
                <code className="bg-zinc-800 px-1 py-0.5 rounded text-white">&quot;DELETE MY DATA&quot;</code> to our official salon WhatsApp number at{" "}
                <a href="https://wa.me/917290828680" className="text-purple-400 underline">
                  +91 7290828680
                </a>.
              </li>
              <li>
                <strong>In Person:</strong> Visit the front desk at Belezia Salon, Shop 14-16, Main Market, Laxmi Nagar, New Delhi, and speak with the manager.
              </li>
            </ol>
          </div>

          <div className="space-y-2 text-xs text-zinc-400">
            <p>
              <strong>Processing & Confirmation:</strong> Upon receiving your request, we will verify your identity via SMS/WhatsApp confirmation and purge your customer profile, loyalty tags, and marketing records within <strong>30 days</strong>.
            </p>
            <p className="text-[11px] text-zinc-500">
              <em>Note: Records of completed financial transactions (tax invoices) must be archived for the statutory duration required under Indian Goods and Services Tax (GST) laws and cannot be prematurely expunged.</em>
            </p>
          </div>
        </section>

        {/* 8. Contact & Grievance Information */}
        <section className="space-y-4 p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-purple-600/20 text-purple-400 text-xs font-mono font-bold">8</span>
            Contact Us & Grievance Officer
          </h2>
          <p className="text-xs">
            If you have questions, feedback, or grievance regarding this Privacy Policy or our data practices, please contact our team:
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-850 space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <MapPin className="h-3.5 w-3.5 text-purple-400" />
                <span className="font-semibold text-zinc-300">Salon Location</span>
              </div>
              <p className="text-xs text-zinc-400">
                Shop 14-16, Main Market, Laxmi Nagar, New Delhi 110092
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-850 space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <Phone className="h-3.5 w-3.5 text-purple-400" />
                <span className="font-semibold text-zinc-300">Direct Contact</span>
              </div>
              <p className="text-xs text-zinc-400">
                +91 7290828680 / +91 98765 43210
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-850 space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <Mail className="h-3.5 w-3.5 text-purple-400" />
                <span className="font-semibold text-zinc-300">Privacy Desk</span>
              </div>
              <p className="text-xs text-zinc-400">
                expertsatbelezia@gmail.com
              </p>
            </div>
          </div>
        </section>

        {/* Footer Navigation */}
        <div className="pt-8 border-t border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <p>© {new Date().getFullYear()} Belezia Salon Laxmi Nagar. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <Link href="/terms" className="hover:text-zinc-300 transition-colors">
              Terms of Service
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
