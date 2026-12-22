import { Suspense } from "react";
import { SessionExpiredPage } from "@/features/auth/AuthPages";
export const metadata = { title: "Session expired" };
export default function Page() { return <Suspense fallback={null}><SessionExpiredPage /></Suspense>; }
