import { ScanDetailPage } from "@/features/scans/Scans";
export const metadata = { title: "Scan" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <ScanDetailPage id={id} />; }
