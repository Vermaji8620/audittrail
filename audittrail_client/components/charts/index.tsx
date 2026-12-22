"use client";
import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import type { ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { useApp } from "@/context/AppContext";
import { cx } from "@/components/ui";

const AXIS = { fontSize: 12, fill: "rgb(var(--ink-500))" };
export const SERIES = ["rgb(var(--chart-2))", "rgb(var(--chart-4))", "rgb(var(--chart-1))", "rgb(var(--chart-5))", "rgb(var(--chart-3))", "rgb(var(--chart-6))"];
const DASH = ["", "6 4", "2 4", "10 4 2 4"];

function useAnimate() { const r = useReducedMotion(); const { reduceMotion } = useApp(); return !(r || reduceMotion); }

/** Legend drawn in HTML with neutral ink text; the series colour appears only in the swatch. */
export function ChartLegend({ items }: { items: { label: string; color: string; dash?: string; shape?: "line" | "box" }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-700" aria-label="Legend">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5">
          {it.shape === "box" ? <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: it.color }} /> :
            <svg width="18" height="6" aria-hidden="true"><path d="M0 3h18" stroke={it.color} strokeWidth="2.4" strokeDasharray={it.dash} /></svg>}
          {it.label}
        </li>
      ))}
    </ul>
  );
}

function TipBox({ label, rows }: { label: ReactNode; rows: { name: string; value: string; color: string }[] }) {
  return (
    <div className="rounded-[10px] border border-line bg-surface px-3 py-2 text-[12px] shadow-popover">
      <p className="mb-1 font-semibold text-ink-900">{label}</p>
      {rows.map((r) => <p key={r.name} className="flex items-center gap-2 text-ink-700"><span className="h-2 w-2 rounded-full" style={{ background: r.color }} />{r.name}<span className="tnum ml-auto pl-3 font-semibold text-ink-900">{r.value}</span></p>)}
    </div>
  );
}

export function TrendChart({ data, series, height = 260, unit = "%", domain, label }: { data: Record<string, string | number | null>[]; series: { key: string; label: string }[]; height?: number; unit?: string; domain?: [number, number]; label: string }) {
  const animate = useAnimate();
  return (
    <figure className="m-0 min-w-0" aria-label={label}>
      <LineChart responsive data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }} style={{ width: "100%", height }}>
        <CartesianGrid stroke="rgb(var(--line))" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} domain={domain ?? [0, 100]} unit={unit} width={52} />
        <Tooltip cursor={{ stroke: "rgb(var(--line-strong))" }} content={({ active, payload, label: l }) => active && payload?.length ? <TipBox label={l} rows={payload.map((p, i) => ({ name: String(p.name), value: p.value === null || p.value === undefined ? "—" : `${p.value}${unit}`, color: SERIES[i % SERIES.length] }))} /> : null} />
        {series.map((s, i) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i % SERIES.length]} strokeWidth={2.4} strokeDasharray={DASH[i % DASH.length]} dot={false} activeDot={{ r: 4 }} connectNulls isAnimationActive={animate} animationDuration={700} />
        ))}
      </LineChart>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}

export function PairedBars({ data, a, b, height = 240, label }: { data: Record<string, string | number>[]; a: { key: string; label: string; color: string }; b: { key: string; label: string; color: string }; height?: number; label: string }) {
  const animate = useAnimate();
  return (
    <figure className="m-0 min-w-0" aria-label={label}>
      <BarChart responsive data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} style={{ width: "100%", height }} barGap={2}>
        <CartesianGrid stroke="rgb(var(--line))" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
        <Tooltip cursor={{ fill: "rgb(var(--brand-50))" }} content={({ active, payload, label: l }) => active && payload?.length ? <TipBox label={l} rows={payload.map((p, i) => ({ name: String(p.name), value: String(p.value), color: i === 0 ? a.color : b.color }))} /> : null} />
        <Bar dataKey={a.key} name={a.label} fill={a.color} radius={[3, 3, 0, 0]} isAnimationActive={animate} animationDuration={600} />
        <Bar dataKey={b.key} name={b.label} fill={b.color} radius={[3, 3, 0, 0]} isAnimationActive={animate} animationDuration={600} />
      </BarChart>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}

export function Sparkline({ values, className, label }: { values: (number | null)[]; className?: string; label: string }) {
  const pts = values.map((v, i) => [i, v] as const).filter(([, v]) => v !== null) as [number, number][];
  if (pts.length < 2) return <span className={cx("block h-8", className)} />;
  const min = Math.min(...pts.map((p) => p[1])), max = Math.max(...pts.map((p) => p[1]));
  const W = 120, H = 32, span = max - min || 1;
  const d = pts.map(([i, v], k) => `${k ? "L" : "M"}${(i / (values.length - 1)) * W} ${H - 3 - ((v - min) / span) * (H - 6)}`).join("");
  return <svg viewBox={`0 0 ${W} ${H}`} className={cx("h-8 w-full", className)} role="img" aria-label={label} preserveAspectRatio="none"><path d={d} fill="none" stroke="rgb(var(--chart-2))" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>;
}

/** Score ring for framework cards. Text inside uses ink colours for contrast. */
export function ScoreRing({ value, size = 64, label }: { value: number | null; size?: number; label: string }) {
  const r = size / 2 - 5, c = 2 * Math.PI * r, v = value ?? 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${value === null ? "not assessed" : `${value}%`}`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--brand-100))" strokeWidth="6" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--primary))" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: "stroke-dasharray .6s cubic-bezier(.22,1,.36,1)" }} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.24} fontWeight={600} fill="rgb(var(--ink-900))" style={{ fontVariantNumeric: "tabular-nums" }}>{value === null ? "—" : Math.round(v)}</text>
    </svg>
  );
}
