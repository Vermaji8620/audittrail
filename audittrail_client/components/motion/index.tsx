"use client";
import { animate, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "@/context/AppContext";

export const EASE = [0.22, 1, 0.36, 1] as const;

function useMotionOff() {
  const sys = useReducedMotion();
  const { reduceMotion } = useApp();
  return Boolean(sys || reduceMotion);
}

/** Page fade-and-rise on mount. */
export function PageTransition({ children }: { children: ReactNode }) {
  const off = useMotionOff();
  return (
    <motion.div initial={off ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE }} className="min-w-0">
      {children}
    </motion.div>
  );
}

/** Staggered reveal for card grids. Content is visible by default; motion only adds the entrance. */
export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  const off = useMotionOff();
  return (
    <motion.div className={className} initial={off ? false : "hidden"} animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.04 } } }}>
      {children}
    </motion.div>
  );
}
export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} variants={{ hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE } } }}>
      {children}
    </motion.div>
  );
}

/** KPI count-up. Renders the final value for reduced motion and before hydration. */
export function CountUp({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const off = useMotionOff();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const [shown, setShown] = useState(value);
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (off || !inView) { setShown(value); prev.current = value; return; }
    const from = prev.current ?? 0;
    prev.current = value;
    const c = animate(from, value, { duration: 0.6, ease: EASE, onUpdate: (v) => setShown(v) });
    return () => c.stop();
  }, [value, off, inView]);
  return <span ref={ref} className="tnum">{shown.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</span>;
}

export function Lift({ children, className }: { children: ReactNode; className?: string }) {
  const off = useMotionOff();
  return <motion.div className={className} whileHover={off ? undefined : { y: -2 }} transition={{ duration: 0.18, ease: EASE }}>{children}</motion.div>;
}
