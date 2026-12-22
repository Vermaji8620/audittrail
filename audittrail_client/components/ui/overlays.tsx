"use client";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "@/components/icons/Icon";
import { Button, IconButton, Textarea, cx } from "./index";

const EASE = [0.22, 1, 0.36, 1] as const;

function useFocusTrap(open: boolean, ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? []);
    setTimeout(() => { const f = el?.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0]; f?.focus(); }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "Tab") {
        const f = focusables(); if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, [open, ref, onClose]);
}

function Portal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? createPortal(children, document.body) : null;
}

export function Modal({ open, onClose, title, description, children, footer, size = "md" }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children?: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl" }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useFocusTrap(open, ref, onClose);
  const w = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-6">
            <motion.div className="absolute inset-0 bg-ink-900/45 dark:bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose} />
            <motion.div ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={description ? `${id}-d` : undefined}
              className={cx("relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-popover sm:rounded-2xl", w)}
              initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }} transition={{ duration: 0.28, ease: EASE }}>
              <div className="flex items-start gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0 flex-1">
                  <h2 id={`${id}-t`} className="text-[17px] font-semibold text-ink-900">{title}</h2>
                  {description && <p id={`${id}-d`} className="mt-0.5 text-sm text-ink-500">{description}</p>}
                </div>
                <IconButton icon="x" label="Close" size={32} onClick={onClose} />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
              {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-canvas/60 px-5 py-3">{footer}</div>}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

export function Drawer({ open, onClose, title, description, children, footer, width = 520 }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children?: ReactNode; footer?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useFocusTrap(open, ref, onClose);
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[80]">
            <motion.div className="absolute inset-0 bg-ink-900/40 dark:bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
            <motion.div ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`}
              className="absolute right-0 top-0 flex h-full w-full flex-col border-l border-line bg-surface shadow-popover" style={{ maxWidth: width }}
              initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}>
              <div className="flex items-start gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0 flex-1"><h2 id={`${id}-t`} className="text-[17px] font-semibold">{title}</h2>{description && <p className="mt-0.5 text-sm text-ink-500">{description}</p>}</div>
                <IconButton icon="x" label="Close" size={32} onClick={onClose} />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
              {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel, tone = "primary", requireText, withNote, notePlaceholder, loading }: {
  open: boolean; onClose: () => void; onConfirm: (note: string) => void; title: string; body: ReactNode; confirmLabel: string; tone?: "primary" | "danger"; requireText?: string; withNote?: boolean | "required"; notePlaceholder?: string; loading?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { if (open) { setTyped(""); setNote(""); } }, [open]);
  const blocked = (requireText && typed !== requireText) || (withNote === "required" && note.trim().length < 5);
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={tone === "danger" ? "danger" : "primary"} disabled={Boolean(blocked)} loading={loading} onClick={() => onConfirm(note)}>{confirmLabel}</Button></>}>
      <div className="flex flex-col gap-3 text-sm text-ink-700">
        <div>{body}</div>
        {withNote && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="confirm-note" className="text-[13px] font-medium text-ink-900">Note{withNote === "required" ? " (required)" : " (optional)"}</label>
            <Textarea id="confirm-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={notePlaceholder} data-autofocus />
          </div>
        )}
        {requireText && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="confirm-type" className="text-[13px] font-medium text-ink-900">Type <span className="font-mono">{requireText}</span> to confirm</label>
            <input id="confirm-type" className="h-9 rounded-[9px] border border-line-strong bg-surface px-3 font-mono text-sm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-autofocus />
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- dropdown menu
export interface MenuItem { label: string; icon?: IconName; onSelect?: () => void; href?: string; danger?: boolean; disabled?: boolean; checked?: boolean; divider?: boolean; hint?: string }
export function Menu({ trigger, items, align = "end", label, width = 240, header }: { trigger: (p: { open: boolean; toggle: () => void; ref: React.Ref<HTMLButtonElement>; props: Record<string, unknown> }) => ReactNode; items: MenuItem[]; align?: "start" | "end"; label: string; width?: number; header?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => { setOpen(false); btn.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      const els = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);
      const i = els.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "ArrowDown") { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
      if (e.key === "Tab") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    setTimeout(() => menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus(), 20);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return (
    <div className="relative inline-flex">
      {trigger({ open, toggle: () => setOpen((o) => !o), ref: btn, props: { "aria-haspopup": "menu", "aria-expanded": open, "aria-controls": open ? id : undefined } })}
      <AnimatePresence>
        {open && (
          <motion.div ref={menu} id={id} role="menu" aria-label={label}
            className={cx("absolute top-[calc(100%+6px)] z-[70] overflow-hidden rounded-xl border border-line bg-surface py-1.5 shadow-popover", align === "end" ? "right-0" : "left-0")} style={{ width }}
            initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: EASE }}>
            {header}
            {items.map((it, i) => it.divider ? <div key={i} role="separator" className="my-1.5 border-t border-line" /> : (
              <MenuRow key={i} it={it} onDone={() => setOpen(false)} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
function MenuRow({ it, onDone }: { it: MenuItem; onDone: () => void }) {
  const cls = cx("flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm outline-none transition-colors focus:bg-brand-50 hover:bg-brand-50", it.danger ? "text-danger-700" : "text-ink-900", it.disabled && "pointer-events-none opacity-50");
  const content = (<>{it.icon && <Icon name={it.icon} size={17} className={it.danger ? "" : "text-ink-500"} />}<span className="flex-1">{it.label}</span>{it.hint && <span className="text-[12px] text-ink-500">{it.hint}</span>}{it.checked && <Icon name="check-sm" size={16} className="text-accent-text" />}</>);
  if (it.href) return <a role="menuitem" href={it.href} className={cls} aria-disabled={it.disabled || undefined} onClick={(e) => { if (it.onSelect) { e.preventDefault(); it.onSelect(); } onDone(); }}>{content}</a>;
  return <button type="button" role={it.checked !== undefined ? "menuitemradio" : "menuitem"} aria-checked={it.checked} className={cls} aria-disabled={it.disabled || undefined} onClick={() => { it.onSelect?.(); onDone(); }}>{content}</button>;
}

// ---------------------------------------------------------------- toasts
type ToastTone = "success" | "error" | "info";
interface Toast { id: number; tone: ToastTone; title: string; body?: string; action?: { label: string; onClick: () => void } }
const ToastCtx = createContext<{ push: (t: Omit<Toast, "id">) => void } | null>(null);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === "error" ? 7000 : 4500);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 print:hidden">
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.25, ease: EASE }}
              role={t.tone === "error" ? "alert" : "status"}
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-popover">
              <span className={cx("mt-0.5", t.tone === "success" ? "text-success-700" : t.tone === "error" ? "text-danger-700" : "text-info-700")}><Icon name={t.tone === "success" ? "check-circle" : t.tone === "error" ? "alert" : "info"} size={20} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink-900">{t.title}</p>
                {t.body && <p className="text-[13px] text-ink-700">{t.body}</p>}
                {t.action && <button type="button" className="mt-1 text-[13px] font-semibold text-accent-text underline" onClick={t.action.onClick}>{t.action.label}</button>}
              </div>
              <button type="button" aria-label="Dismiss" className="text-ink-500 hover:text-ink-900" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><Icon name="x" size={16} /></button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
export function useToast() {
  const c = useContext(ToastCtx);
  if (!c) throw new Error("useToast outside provider");
  return c;
}
