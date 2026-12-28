"use client";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";
import { Kbd, cx } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { canOpen } from "@/lib/permissions";
import { searchApi } from "@/services/api";
import { NAV } from "./nav";

const KIND_ICON: Record<string, IconName> = { Finding: "finding", Account: "cloud-account", Check: "check", Control: "control", Exception: "exception", Scan: "scan", Audit: "package", Evidence: "evidence", Page: "arrow-right" };

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ kind: string; id: string; title: string; subtitle: string; href: string }[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { role } = useApp();

  useEffect(() => { if (open) { setQ(""); setResults([]); setActive(0); setTimeout(() => input.current?.focus(), 30); } }, [open]);
  useEffect(() => {
    if (!open) return;
    if (q.trim().length < 2) { setResults([]); return; }
    let live = true;
    setLoading(true);
    const t = setTimeout(() => searchApi.query(q).then((r) => { if (live) { setResults(r.data); setLoading(false); } }).catch(() => { if (live) setLoading(false); }), 120);
    return () => { live = false; clearTimeout(t); };
  }, [q, open]);

  const pages = useMemo(() => NAV.flatMap((g) => g.items).filter((i) => canOpen(role, i.href)).filter((i) => !q || `${i.label} ${i.keywords ?? ""}`.toLowerCase().includes(q.toLowerCase()))
    .map((i) => ({ kind: "Page", id: i.href, title: i.label, subtitle: "Go to page", href: i.href })), [q, role]);
  const all = [...pages.slice(0, q ? 4 : 8), ...results];
  useEffect(() => { setActive(0); }, [q, results.length]);

  const go = (href: string) => { onClose(); router.push(href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(all.length - 1, a + 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    if (e.key === "Enter" && all[active]) { e.preventDefault(); go(all[active].href); }
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="palette-overlay fixed inset-0 z-[85] flex items-start justify-center p-3 pt-[10vh]">
          <motion.div className="absolute inset-0 bg-ink-900/45 dark:bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div role="dialog" aria-modal="true" aria-label="Search" className="palette-dialog relative min-w-0 w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-popover"
            initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
            <div className="flex min-w-0 items-center gap-3 border-b border-line px-4">
              <Icon name="search" size={20} className="text-ink-500" />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} role="combobox" aria-expanded={all.length > 0} aria-controls="palette-list" aria-activedescendant={all[active] ? `pal-${active}` : undefined}
                placeholder="Search findings, accounts, checks, controls, audits" aria-label="Search" className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink-900 placeholder:text-ink-400 focus:outline-none" />
              <span className="shrink-0"><Kbd>Esc</Kbd></span>
            </div>
            <ul id="palette-list" role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto py-2">
              {all.length === 0 && <li className="px-4 py-8 text-center text-sm text-ink-500">{loading ? "Searching…" : q.length >= 2 ? `No matches for "${q}".` : "Type at least two characters to search records."}</li>}
              {all.map((r, i) => (
                <li key={`${r.kind}-${r.id}`} id={`pal-${i}`} role="option" aria-selected={i === active}>
                  <button type="button" onMouseEnter={() => setActive(i)} onClick={() => go(r.href)} className={cx("flex w-full items-center gap-3 px-4 py-2.5 text-left", i === active ? "bg-brand-50" : "")}>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-canvas text-ink-700"><Icon name={KIND_ICON[r.kind] ?? "file"} size={17} /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink-900">{r.title}</span><span className="block truncate text-[12px] text-ink-500">{r.subtitle}</span></span>
                    <span className="text-[12px] text-ink-500">{r.kind}</span>
                  </button>
                </li>
              ))}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
