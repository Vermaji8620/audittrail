import { Suspense } from "react";
import { ForgotPasswordPage } from "@/features/auth/AuthPages";
export const metadata = { title: "Reset password" };
export default function Page() { return <Suspense fallback={null}><ForgotPasswordPage /></Suspense>; }
