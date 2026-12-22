import { Suspense } from "react";
import { FindingsPage } from "@/features/findings/Findings";
export const metadata = { title: "Findings" };
export default function Page() { return <Suspense fallback={null}><FindingsPage /></Suspense>; }
