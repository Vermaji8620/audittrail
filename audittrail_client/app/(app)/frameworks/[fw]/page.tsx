import { FrameworkDetailPage } from "@/features/frameworks/Frameworks";
import type { FrameworkKey } from "@/types";
export const metadata = { title: "Framework" };
export default async function Page({ params }: { params: Promise<{ fw: string }> }) { const { fw } = await params; return <FrameworkDetailPage fw={decodeURIComponent(fw) as FrameworkKey} />; }
