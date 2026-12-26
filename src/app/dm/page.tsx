import { notFound } from "next/navigation";
import { DmDesk } from "@/components/DmDesk";

export const dynamic = "force-dynamic";

export default function Page() {
  if (process.env.JOURNAL_BACKEND !== "supabase" && (process.env.NODE_ENV === "production" || process.env.JOURNAL_DEMO !== "1")) notFound();
  return <DmDesk />;
}
