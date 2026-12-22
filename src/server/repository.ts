import "server-only";
import { randomUUID } from "node:crypto";
import fixture from "../../tests/scenario.json";
import { characters, names, searchEntries, type Audience, type Change, type Character, type Desk, type Entry, type Feed, type JournalRepository, type Kind } from "@/lib/journal";

type Raw = {
  id: string; parent?: string; kind: string; title: string; body?: string; aliases?: string[];
  session?: number; links?: string[]; scope: string; to?: string[]; published: boolean;
  archived?: boolean; shareable?: boolean; revision?: number;
};
type Audit = Change & { before: Audience; after: Audience };
type Session = { role: "player"; character: Character } | { role: "dm" };
type Store = {
  rows: Raw[]; sessions: Map<string, Session>; versions: Record<Character, number>;
  reads: Record<Character, Map<string, number>>; changes: Audit[];
};
export class JournalError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const fail = (status: number, message: string): never => { throw new JournalError(status, message); };
const kinds = new Set<Kind>(["thread","fact","creature","person","place","map","marker","memory","chapter","session","faction"]);
export const isCharacter = (v: unknown): v is Character => typeof v === "string" && (characters as readonly string[]).includes(v);
const audienceOf = (r: Raw): Audience => ({
  scope: r.scope as Audience["scope"], to: [...(r.to ?? [])] as Character[],
});
function initialize(): Store {
  const rows: Raw[] = structuredClone(fixture.items);
  const ids = new Set(rows.map(r => r.id));
  if (ids.size !== rows.length) throw new Error("Duplicate fixture IDs");
  for (const r of rows) {
    if (!kinds.has(r.kind as Kind) || !["dm","selected","party"].includes(r.scope) ||
      (r.scope === "selected" && (!r.to?.length || !r.to.every(isCharacter))) ||
      (r.scope !== "selected" && !!r.to?.length) ||
      (r.parent && !rows.some(p => p.id === r.parent && !p.parent)) ||
      r.links?.some(id => !ids.has(id))) throw new Error("Invalid journal fixture");
    r.revision = 1;
  }
  return {
    rows, sessions: new Map(), changes: [],
    versions: { leafland: 1, grug: 1, galador: 1, balasar: 1 },
    reads: { leafland: new Map(), grug: new Map(), galador: new Map(), balasar: new Map() },
  };
}
const globalStore = globalThis as typeof globalThis & { __wardensJournalDemo?: Store };
const store = globalStore.__wardensJournalDemo ??= initialize();

export function sessionFor(token: string | undefined): Session | undefined {
  return token ? store.sessions.get(token) : undefined;
}
export function endSession(token: string | undefined) {
  if (token) store.sessions.delete(token);
}
export function startSession(role: unknown, character: unknown, oldToken?: string): string {
  if (role !== "dm" && !(role === "player" && isCharacter(character))) fail(400, "Choose a demo journal.");
  endSession(oldToken);
  const token = randomUUID();
  store.sessions.set(token, role === "dm" ? { role: "dm" } : { role: "player", character: character as Character });
  return token;
}
function visible(viewer: Character): Raw[] {
  if (!isCharacter(viewer)) return [];
  const allowed = store.rows.filter(r => r.published && !r.archived &&
    (r.scope === "party" || (r.scope === "selected" && r.to?.includes(viewer))));
  return allowed.filter(r => !r.parent || allowed.some(p => p.id === r.parent && !p.parent));
}
function project(viewer: Character): Feed {
  const rows = visible(viewer);
  const entries: Entry[] = rows.map(r => ({
    id: r.id, parentId: r.parent ?? null, kind: r.kind as Kind, title: r.title, body: r.body ?? "",
    aliases: r.aliases ?? [], session: r.session ?? null,
    links: (r.links ?? []).filter(id => rows.some(t => t.id === id)),
    revision: r.revision ?? 1, unread: (store.reads[viewer].get(r.id) ?? 0) < (r.revision ?? 1),
    canShare: !!(r.shareable && r.kind === "fact" && r.scope === "selected" &&
      rows.some(p => p.id === r.parent && p.scope === "party")),
    assetAlt: null,
  }));
  return { character: viewer, name: names[viewer], version: store.versions[viewer], entries };
}
function rowFor(id: string): Raw {
  return store.rows.find(r => r.id === id) ?? fail(404, "This entry is unavailable.");
}
function visibleRow(viewer: Character, id: string): Raw {
  return visible(viewer).find(r => r.id === id) ?? fail(404, "This entry is unavailable.");
}
function snapshot() {
  return Object.fromEntries(characters.map(c => [c, JSON.stringify(project(c).entries)])) as Record<Character,string>;
}
function bump(before: Record<Character,string>) {
  for (const c of characters) if (before[c] !== JSON.stringify(project(c).entries)) store.versions[c]++;
}
function validateAudience(a: Audience): Audience {
  if (!a || !["dm","selected","party"].includes(a.scope) || !Array.isArray(a.to) || !a.to.every(isCharacter))
    return fail(400, "Invalid audience.");
  const to = [...new Set(a.to)].sort();
  if ((a.scope === "selected") !== (to.length > 0)) return fail(400, "Choose recipients for a selected audience.");
  return { scope: a.scope, to };
}
function change(r: Raw, audience: Audience, action: string): Audit {
  const before = snapshot();
  const previous = audienceOf(r);
  r.scope = audience.scope; r.to = [...audience.to]; r.revision = (r.revision ?? 1) + 1;
  const record: Audit = {
    id: randomUUID(), itemId: r.id, title: r.title, action, audience: structuredClone(audience),
    before: previous, after: structuredClone(audience), revision: r.revision, reversed: false,
  };
  store.changes.push(record);
  bump(before);
  return record;
}
export const repository: JournalRepository = {
  getFeed: project,
  search: (viewer, query) => searchEntries(project(viewer).entries, query),
  preview: project,
  read(viewer, id, revision) {
    const r = visibleRow(viewer, id);
    if (revision !== (r.revision ?? 1)) fail(409, "This entry has changed.");
    if ((store.reads[viewer].get(id) ?? 0) >= revision) return;
    store.reads[viewer].set(id, revision); store.versions[viewer]++;
  },
  share(viewer, id, revision) {
    const r = visibleRow(viewer, id);
    if ((r.revision ?? 1) !== revision) fail(409, "This entry has changed.");
    if (!project(viewer).entries.find(e => e.id === id)?.canShare) fail(403, "This fact cannot be shared.");
    change(r, { scope: "party", to: [] }, "Shared with party");
  },
  reveal(id, audience, revision) {
    const r = rowFor(id);
    if (!r.published || r.archived) fail(404, "This entry is unavailable.");
    if ((r.revision ?? 1) !== revision) fail(409, "This entry has changed.");
    const a = validateAudience(audience);
    if (r.parent && a.scope !== "dm") {
      const parent = rowFor(r.parent);
      if (!parent.published || parent.archived || parent.scope === "dm" ||
          (a.scope === "party" && parent.scope !== "party") ||
          (parent.scope === "selected" && !a.to.every(c => parent.to?.includes(c))))
        fail(409, "The parent must be visible to every recipient first.");
    }
    change(r, a, a.scope === "dm" ? "Withdrawn" : "Audience updated");
  },
  undo(changeId) {
    const record = store.changes.find(c => c.id === changeId) ?? fail(404, "Change unavailable.");
    const r = rowFor(record.itemId);
    if (record.reversed || r.revision !== record.revision) fail(409, "A later change prevents undo.");
    change(r, record.before, "Undo");
    record.reversed = true;
  },
  subscribe(viewer, onChange) {
    let last = store.versions[viewer];
    const timer = setInterval(() => {
      if (last !== store.versions[viewer]) { last = store.versions[viewer]; onChange(last); }
    }, 1000);
    return () => clearInterval(timer);
  },
};
export function getDesk(): Desk {
  return {
    items: store.rows.map(r => ({
      id: r.id, title: r.title, body: r.body ?? "", kind: r.kind as Kind, revision: r.revision ?? 1,
      audience: audienceOf(r), published: r.published && !r.archived,
      delivered: characters.filter(c=>visible(c).some(v=>v.id===r.id)),
      read: characters.filter(c=>visible(c).some(v=>v.id===r.id) && (store.reads[c].get(r.id) ?? 0)>=(r.revision ?? 1)),
    })),
    changes: [...store.changes].reverse().map(({id,itemId,title,action,audience,revision,reversed}) =>
      ({id,itemId,title,action,audience,revision,reversed})),
  };
}
