import React from 'react';
import { LineChart } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { formatMoney } from '@/utils/formatCurrency';
import useChartTheme from '@/utils/useChartTheme';

export default function PortfolioValueChart({ totalCurrent = 0, snapshots = [] }) {
  const chart = useChartTheme();
  const hasHistory = Array.isArray(snapshots) && snapshots.length >= 2;

  return (
    <section className="v-panel">
      <div className="v-row">
        <h2>Portfolio valuation</h2>
        <LineChart size={20} aria-hidden="true" />
      </div>
      <p className="v-large-money">{formatMoney(totalCurrent)}</p>
      <p className="v-muted">Current manually recorded value</p>
      {hasHistory ? (
        <>
          <div
            className="v-chart mt-4"
            role="img"
            aria-label={`Recorded portfolio valuation across ${snapshots.length} snapshots, latest ${formatMoney(totalCurrent)}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={snapshots} margin={{ top: 10, right: 8, left: -10, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={chart.grid} />
                <XAxis dataKey="date" stroke={chart.tick} tickLine={false} axisLine={false} />
                <YAxis
                  stroke={chart.tick}
                  tickLine={false}
                  axisLine={false}
                  width={65}
                  tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)}
                />
                <Tooltip formatter={(v) => formatMoney(v)} />
                <Area
                  type="monotone"
                  dataKey="totalCurrent"
                  name="Valuation"
                  stroke={chart.income}
                  fill={chart.income}
                  fillOpacity={0.12}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer v-text-link">View valuation data table</summary>
            <table className="w-full text-left mt-2 font-mono">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col" className="text-right">
                    Current
                  </th>
                  <th scope="col" className="text-right">
                    Invested
                  </th>
                </tr>
              </thead>
              <tbody>
                {snapshots.map((s) => (
                  <tr key={s.date}>
                    <td>{s.date}</td>
                    <td className="text-right">{formatMoney(s.totalCurrent)}</td>
                    <td className="text-right">{formatMoney(s.totalInvested)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : (
        <p className="v-caption">
          Historical prices are not recorded yet. A growth chart will appear when two or more real valuation
          snapshots are recorded; no performance history is fabricated.
        </p>
      )}
    </section>
  );
}
