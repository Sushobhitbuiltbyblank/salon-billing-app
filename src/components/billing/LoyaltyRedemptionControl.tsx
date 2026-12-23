"use client";

import React from "react";
import { Gift, Sparkles } from "lucide-react";
import { BillLoyaltyCalculation } from "@/lib/loyaltyUtils";
import { formatCurrency } from "@/lib/utils";
import { formatLoyaltyDate } from "@/lib/loyaltyUtils";

interface LoyaltyRedemptionControlProps {
  loyaltyCalc: BillLoyaltyCalculation;
  utilizeLoyaltyPoints: boolean;
  onToggleUtilize: (checked: boolean) => void;
  requestedLoyaltyPoints: number | undefined;
  onChangeRequestedPoints: (pts: number | undefined) => void;
  hasCustomerIdentity: boolean;
  isProgramActive: boolean;
  expiryDate?: string | null;
  currencySymbol: string;
}

export function LoyaltyRedemptionControl({
  loyaltyCalc,
  utilizeLoyaltyPoints,
  onToggleUtilize,
  requestedLoyaltyPoints,
  onChangeRequestedPoints,
  hasCustomerIdentity,
  isProgramActive,
  expiryDate,
  currencySymbol,
}: LoyaltyRedemptionControlProps) {
  if (!isProgramActive) return null;

  const canRedeem = hasCustomerIdentity && loyaltyCalc.maxUsablePoints > 0;
  const effectiveInputValue =
    requestedLoyaltyPoints !== undefined
      ? Math.min(requestedLoyaltyPoints, loyaltyCalc.maxUsablePoints)
      : loyaltyCalc.maxUsablePoints;

  return (
    <div className="rounded-xl border border-amber-500/25 bg-amber-950/15 p-2.5 space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <label
          className={`flex items-center gap-2 select-none ${
            canRedeem ? "cursor-pointer text-amber-200 font-semibold" : "cursor-not-allowed text-zinc-500"
          }`}
        >
          <input
            type="checkbox"
            checked={Boolean(utilizeLoyaltyPoints && canRedeem)}
            disabled={!canRedeem}
            onChange={(e) => {
              const checked = e.target.checked;
              onToggleUtilize(checked);
              if (checked) {
                onChangeRequestedPoints(undefined);
              }
            }}
            className="h-3.5 w-3.5 rounded border-amber-500/50 bg-zinc-900 text-amber-500 focus:ring-amber-500 disabled:opacity-40"
          />
          <Gift className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span>Utilize Loyalty Points</span>
        </label>

        {hasCustomerIdentity ? (
          loyaltyCalc.isExpired ? (
            <span className="text-[10px] font-mono font-semibold text-rose-400/90">
              0 pts (Expired)
            </span>
          ) : (
            <span className="text-[10px] font-mono text-amber-300">
              Bal: {loyaltyCalc.usableBalance.toLocaleString("en-IN")} pts (
              {formatCurrency(
                loyaltyCalc.usableBalance * loyaltyCalc.pointValueSnapshot,
                currencySymbol
              )}
              )
              {expiryDate ? ` • ${formatLoyaltyDate(expiryDate)}` : ""}
            </span>
          )
        ) : (
          <span className="text-[10px] text-zinc-500">Mobile required</span>
        )}
      </div>

      {utilizeLoyaltyPoints && canRedeem && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-amber-500/20">
          <div className="text-[10px] text-zinc-400">
            Max redeemable (50% service cap):{" "}
            <span className="font-mono text-amber-300 font-semibold">
              {loyaltyCalc.maxUsablePoints.toLocaleString("en-IN")} pts (
              {formatCurrency(loyaltyCalc.maxUsablePoints * loyaltyCalc.pointValueSnapshot, currencySymbol)})
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] text-zinc-400">Use pts:</span>
            <input
              type="number"
              min={0}
              max={loyaltyCalc.maxUsablePoints}
              value={effectiveInputValue}
              onChange={(e) => {
                const raw = e.target.value === "" ? 0 : Math.floor(Number(e.target.value) || 0);
                onChangeRequestedPoints(Math.max(0, Math.min(raw, loyaltyCalc.maxUsablePoints)));
              }}
              className="w-20 h-6 px-1.5 text-right text-xs font-mono bg-zinc-900 border border-amber-500/40 rounded text-amber-200 focus:outline-none focus:ring-1 focus:ring-amber-400"
            />
          </div>
        </div>
      )}

      {/* LIVE EARN PREVIEW */}
      <div className="flex items-center justify-between gap-2 text-[10px] pt-0.5 text-emerald-300/90">
        {!hasCustomerIdentity ? (
          <span className="text-zinc-400">
            Enter customer mobile number to earn &amp; redeem loyalty points (0 pts for walk-in without phone)
          </span>
        ) : (
          <span className="flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-emerald-400 shrink-0" />
            {utilizeLoyaltyPoints && loyaltyCalc.pointsUsed > 0 ? (
              <span>
                Will earn <strong>+{loyaltyCalc.pointsEarned.toLocaleString("en-IN")} pts</strong> on remaining{" "}
                {formatCurrency(loyaltyCalc.netServicePaid, currencySymbol)} service paid
              </span>
            ) : (
              <span>
                Will earn <strong>+{loyaltyCalc.pointsEarned.toLocaleString("en-IN")} pts</strong> on this bill
              </span>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
