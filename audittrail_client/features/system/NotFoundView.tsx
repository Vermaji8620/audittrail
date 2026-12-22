"use client";
import { ButtonLink } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { homeFor } from "@/lib/permissions";
import { SystemFrame } from "./SystemPages";

export function NotFoundView() {
  const { role, session } = useApp();
  const home = session && role ? homeFor(role) : "/sign-in";
  return (
    <SystemFrame code="404 · Not found" title="This page isn't on the trail"
      body={<p>The address may be mistyped, or the record may have been removed. Check the link or use search once you're signed in.</p>}
      actions={<ButtonLink href={home} variant="primary" icon="arrow-right">{session ? "Back to AuditTrail" : "Go to sign in"}</ButtonLink>} crop="findings" />
  );
}
