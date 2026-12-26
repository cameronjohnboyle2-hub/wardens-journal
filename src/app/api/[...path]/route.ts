import { NextRequest, NextResponse } from "next/server";
import { demoHandle } from "@/server/demo-route";
import { supabaseHandle, configured } from "@/server/supabase/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };
async function handle(req: NextRequest, context: Context, write: boolean) {
  if (process.env.JOURNAL_BACKEND === "supabase" && configured())
    return supabaseHandle(req, await context.params, write);
  if (process.env.JOURNAL_BACKEND === "supabase")
    return NextResponse.json({error:"Journal service unavailable."},{status:503,headers:{"Cache-Control":"private, no-store"}});
  return demoHandle(req, context, write);
}
export function GET(req: NextRequest, context: Context) { return handle(req, context, false); }
export function POST(req: NextRequest, context: Context) { return handle(req, context, true); }
