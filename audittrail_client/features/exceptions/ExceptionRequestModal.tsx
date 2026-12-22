"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { Modal } from "@/components/ui/overlays";
import { useAction } from "@/hooks/useAction";
import { exceptionsApi } from "@/services/api";
import { isoDay } from "@/utils/format";

const schema = z.object({
  justification: z.string().trim().min(30, "Explain the business reason in at least 30 characters."),
  compensatingControl: z.string().trim().min(15, "Describe the compensating control."),
  expiresAt: z.string().refine((v) => { const t = Date.parse(v); return t > Date.now() + 86400000 && t <= Date.now() + 366 * 86400000; }, "Choose a date between tomorrow and one year from today."),
});
type V = z.infer<typeof schema>;

export function ExceptionRequestModal({ open, onClose, findingIds, label }: { open: boolean; onClose: () => void; findingIds: string[]; label: string }) {
  const { run, pending } = useAction();
  const { register, handleSubmit, reset, setError, watch, formState: { errors } } = useForm<V>({ resolver: zodResolver(schema), defaultValues: { justification: "", compensatingControl: "", expiresAt: isoDay(Date.now() + 90 * 86400000) } });
  useEffect(() => { if (open) reset(); }, [open, reset]);
  const exp = watch("expiresAt");
  const days = exp ? Math.round((Date.parse(exp) - Date.now()) / 86400000) : 0;
  const submit = handleSubmit(async (v) => {
    const r = await run(() => exceptionsApi.request({ findingIds, justification: v.justification, compensatingControl: v.compensatingControl, expiresAt: new Date(v.expiresAt + "T12:00:00Z").toISOString() }),
      { success: (x) => `Exception ${x.data.id} requested`, successBody: "A compliance manager or owner will review it.", onFieldErrors: (f) => Object.entries(f).forEach(([k, m]) => setError(k as keyof V, { message: m })) });
    if (r) onClose();
  });
  return (
    <Modal open={open} onClose={onClose} title="Request a risk exception" description={label} size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="exception" loading={pending} onClick={submit}>Submit request</Button></>}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Business justification" htmlFor="just" error={errors.justification?.message} required hint="Why this finding can't be fixed before the exception expires."><Textarea id="just" invalid={Boolean(errors.justification)} describedBy={errors.justification ? "just-error" : "just-hint"} data-autofocus {...register("justification")} /></Field>
        <Field label="Compensating control" htmlFor="comp" error={errors.compensatingControl?.message} required hint="What reduces the risk in the meantime."><Textarea id="comp" invalid={Boolean(errors.compensatingControl)} describedBy={errors.compensatingControl ? "comp-error" : "comp-hint"} {...register("compensatingControl")} /></Field>
        <Field label="Expires on" htmlFor="exp" error={errors.expiresAt?.message} required hint={days > 0 ? `${days} days from today. The finding returns to Open after this date.` : undefined}><Input id="exp" type="date" min={isoDay(Date.now() + 2 * 86400000)} max={isoDay(Date.now() + 365 * 86400000)} invalid={Boolean(errors.expiresAt)} describedBy={errors.expiresAt ? "exp-error" : "exp-hint"} {...register("expiresAt")} /></Field>
      </form>
    </Modal>
  );
}
