import { Suspense } from "react";
import { SignUpPage } from "@/features/auth/AuthPages";
export const metadata = { title: "Create account" };
export default function Page() { return <Suspense fallback={null}><SignUpPage /></Suspense>; }
