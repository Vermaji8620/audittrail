import { AccountDetailPage } from "@/features/accounts/Accounts";
export const metadata = { title: "Account" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <AccountDetailPage id={id} />; }
