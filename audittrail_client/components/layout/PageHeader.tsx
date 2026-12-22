import type { ReactNode } from "react";
import { HeroScene, type HeroCrop } from "@/components/brand/HeroScene";

/** Page title zone with an optional banner crop of the hero scene. Decoration never sits behind the title or actions. */
export function PageHeader({ title, description, actions, crop, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; crop?: HeroCrop; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div className="flex flex-col md:flex-row">
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 px-5 py-5 md:px-6">
          {eyebrow && <div className="text-[13px] text-ink-500">{eyebrow}</div>}
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-ink-900 sm:text-[24px]">{title}</h1>
          {description && <p className="max-w-2xl text-sm text-ink-700">{description}</p>}
          {actions && <div className="mt-2 flex flex-wrap gap-2">{actions}</div>}
        </div>
        {crop && (
          <div className="hidden h-[150px] w-full shrink-0 border-t border-line bg-brand-50 md:block md:h-auto md:min-h-[150px] md:w-[300px] md:border-l md:border-t-0 lg:w-[380px] print:hidden">
            <HeroScene crop={crop} />
          </div>
        )}
      </div>
    </div>
  );
}
