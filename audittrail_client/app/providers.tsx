"use client";
import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { AppProvider, useApp } from "@/context/AppContext";
import { ToastProvider } from "@/components/ui/overlays";

function MotionPrefs({ children }: { children: ReactNode }) {
  const { reduceMotion } = useApp();
  return <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>{children}</MotionConfig>;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AppProvider>
      <MotionPrefs>
        <ToastProvider>{children}</ToastProvider>
      </MotionPrefs>
    </AppProvider>
  );
}
