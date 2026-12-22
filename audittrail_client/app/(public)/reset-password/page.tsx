import { Suspense } from "react";
import { ResetPasswordPage } from "@/features/auth/AuthPages";
export const metadata = { title: "Choose a new password" };
export default function Page() { return <Suspense fallback={null}><ResetPasswordPage /></Suspense>; }
