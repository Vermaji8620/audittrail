import { PackageDetailPage } from "@/features/audits/Audits";
export const metadata = { title: "Evidence package" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <PackageDetailPage id={id} />; }
