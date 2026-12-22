import { Suspense } from "react";
import { SignInPage } from "@/features/auth/AuthPages";
export const metadata = { title: "Sign in" };
export default function Page() { return <Suspense fallback={null}><SignInPage /></Suspense>; }
