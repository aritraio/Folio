import React from 'react';
import { formatMoney } from '@/utils/formatCurrency';

/**
 * BudgetProgress — Terminal utilization bar.
 * Track #262626, fill: white neutral → red when exceeded.
 */
export default function BudgetProgress({ percentage = 0, status = 'normal', category, spent, limit }) {
  const numericPct = Number.isFinite(Number(percentage)) ? Number(percentage) : 0;
  const widthPercent = Math.min(Math.max(numericPct, 0), 100);
  const roundedPct = Math.round(numericPct);

  let barColor = 'bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-secondary)]';
  if (status === 'warning') barColor = 'bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-secondary)]';
  if (status === 'exceeded') barColor = 'bg-[#ff6b6b]';

  const label = category ? `${category} budget usage` : 'Budget usage';
  const valueText =
    spent !== undefined && limit !== undefined
      ? `${roundedPct}% used, ${formatMoney(spent)} of ${formatMoney(limit)}`
      : `${roundedPct}% used`;

  return (
    <div className="w-full h-2 bg-[#E5E5E5] dark:bg-[#262626] rounded-sm overflow-hidden">
      <div
        className={`h-full ${barColor} transition-all duration-500 ease-out-expo`}
        style={{ width: `${widthPercent}%` }}
        role="progressbar"
        aria-label={label}
        aria-valuenow={roundedPct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={valueText}
      />
    </div>
  );
}
