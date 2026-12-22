import { Suspense } from "react";
import { EvidencePage } from "@/features/evidence/Evidence";
export const metadata = { title: "Evidence" };
export default function Page() { return <Suspense fallback={null}><EvidencePage /></Suspense>; }
