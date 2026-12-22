import { ExceptionDetailPage } from "@/features/exceptions/Exceptions";
export const metadata = { title: "Exception" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <ExceptionDetailPage id={id} />; }
