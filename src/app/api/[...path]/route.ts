import { NextRequest, NextResponse } from "next/server";
import { isCharacter, JournalError, repository, sessionFor, startSession, endSession, getDesk } from "@/server/repository";
import type { Audience } from "@/lib/journal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const cookie = "warden_demo";
const headers = { "Cache-Control": "private, no-store, max-age=0", "Vary": "Cookie" };
function json(data: unknown, status = 200) { return NextResponse.json(data, { status, headers }); }
function enabled(req: NextRequest): boolean {
  const host = req.headers.get("host") ?? "";
  return process.env.NODE_ENV !== "production" && process.env.JOURNAL_DEMO === "1" &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(host);
}
function checkWrite(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || origin !== "http://" + host || req.headers.get("sec-fetch-site") === "cross-site")
    throw new JournalError(403, "Same-origin request required.");
}
function player(token: string | undefined) {
  const s = sessionFor(token);
  if (s?.role !== "player") throw new JournalError(401, "Choose a demo journal.");
  return s.character;
}
function dm(token: string | undefined) {
  if (sessionFor(token)?.role !== "dm") throw new JournalError(401, "Open the local DM desk first.");
}
function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new JournalError(400, "Invalid revision.");
  return value;
}
function setCookie(res: NextResponse, token: string) {
  res.cookies.set(cookie, token, { httpOnly: true, sameSite: "strict", path: "/" });
}
type Context = { params: Promise<{ path: string[] }> };
async function handle(req: NextRequest, context: Context, write: boolean) {
  if (!enabled(req)) return json({ error: "Local demo unavailable." }, 404);
  try {
    if (write) checkWrite(req);
    const { path } = await context.params;
    const route = path.join("/");
    const token = req.cookies.get(cookie)?.value;
    const s = sessionFor(token);
    const body = write ? await req.json().catch(() => { throw new JournalError(400, "Invalid JSON."); }) : {};
    if (write && (!body || typeof body !== "object" || Array.isArray(body))) throw new JournalError(400, "Invalid request.");
    if (!write && route === "session") return json({ session: s ?? null });
    if (write && route === "unlock") {
      const next = startSession(body.role, body.character, token);
      const res = json({ session: sessionFor(next) }); setCookie(res, next); return res;
    }
    if (write && route === "logout") {
      endSession(token);
      const res = json({ ok: true }); res.cookies.set(cookie, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "strict" }); return res;
    }
    if (!write && route === "journal") return json(repository.getFeed(player(token)));
    if (write && route === "search") {
      if (typeof body.query !== "string" || body.query.length > 200) throw new JournalError(400, "Invalid search.");
      return json({ entries: repository.search(player(token), body.query) });
    }
    if (write && path.length === 3 && path[0] === "items") {
      const who = player(token);
      if (path[2] === "read") repository.read(who, path[1], revision(body.revision));
      else if (path[2] === "share") repository.share(who, path[1], revision(body.revision));
      else throw new JournalError(404, "Unavailable.");
      return json({ ok: true });
    }
    if (!write && route === "dm/desk") { dm(token); return json(getDesk()); }
    if (!write && path.length === 3 && path[0] === "dm" && path[1] === "preview") {
      dm(token);
      if (!isCharacter(path[2])) throw new JournalError(404, "Character unavailable.");
      return json(repository.preview(path[2]));
    }
    if (write && route === "dm/changes") {
      dm(token);
      if (body.action === "undo" && typeof body.changeId === "string") repository.undo(body.changeId);
      else if (body.action === "reveal" && typeof body.id === "string") repository.reveal(body.id, body.audience as Audience, revision(body.revision));
      else throw new JournalError(400, "Invalid change.");
      return json(getDesk());
    }
    return json({ error: "Unavailable." }, 404);
  } catch (e) {
    if (e instanceof JournalError) return json({ error: e.message }, e.status);
    return json({ error: "Request could not be completed." }, 500);
  }
}
export function GET(req: NextRequest, context: Context) { return handle(req, context, false); }
export function POST(req: NextRequest, context: Context) { return handle(req, context, true); }
