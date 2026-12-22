import { FindingDetailPage } from "@/features/findings/Findings";
export const metadata = { title: "Finding" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <FindingDetailPage id={id} />; }
