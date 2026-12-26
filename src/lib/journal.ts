import { formatSession, sessionOf, parseSession, compareSessions } from "./session";
export const characters = ["leafland", "grug", "galador", "balasar"] as const;
export type Character = (typeof characters)[number];
export const names: Record<Character, string> = {
  leafland: "Leafland", grug: "Grug", galador: "Galador", balasar: "Balasar",
};
export type Kind = "thread" | "fact" | "creature" | "person" | "place" | "map" | "marker" | "memory" | "chapter" | "session" | "faction" | "handout";
// Player-visible revision numbers are scoped to a character and entry.
export type VisibleRevision = number;
export type Entry = {
  id: string; parentId: string | null; kind: Kind; title: string; body: string;
  aliases: string[]; session: number | null; sessionPart?:number; sessionTitle?:string|null; links: string[]; revision: VisibleRevision;
  unread: boolean; canShare: boolean; assetAlt: string | null; hasFile?: boolean; fileType?: string | null;
};
export type Feed = { characterId?: string; expiresAt?: string; character: Character; name: string; version: number; entries: Entry[] };
export type Audience = { scope: "dm" | "selected" | "party"; to: Character[] };
export type DeskItem = { id: string; title: string; body: string; kind: Kind; revision: number; audience: Audience; published: boolean; delivered: Character[]; read: Character[] };
export type Change = { createdAt?: string; actor?: string; operation?: string; id: string; itemId: string; title: string; action: string; audience: Audience; revision: number; reversed: boolean };
export type Desk = { characterIds?: Record<Character,string>; items: DeskItem[]; changes: Change[] };
export interface JournalRepository {
  getFeed(viewer: Character): Feed;
  search(viewer: Character, query: string): Entry[];
  read(viewer: Character, id: string, revision: number): void;
  share(viewer: Character, id: string, revision: number): void;
  preview(viewer: Character): Feed;
  reveal(id: string, audience: Audience, revision: number): void;
  undo(changeId: string): void;
  subscribe(viewer: Character, onChange: (version: number) => void): () => void;
}
export function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}
export function searchEntries(entries: Entry[], query: string): Entry[] {
  const q = normalize(query);
  if (!q) return [];
  const sessionQuery=/^(?:session\s+)?(\d+(?:\.\d+)?)$/i.exec(query.trim());
  if(sessionQuery) {
    try {
      const wanted=parseSession(sessionQuery[1]);
      return entries.filter(e=>!!e.session && compareSessions(sessionOf(e),wanted)===0)
        .sort((a,b)=>a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    } catch { return []; }
  }
  const rank = (e: Entry) => {
    const title = normalize(e.title);
    const aliases = e.aliases.map(normalize);
    if (title === q || normalize(formatSession(sessionOf(e))) === q) return 0;
    if (aliases.includes(q)) return 1;
    if (title.includes(q) || aliases.some(a => a.includes(q))) return 2;
    if (normalize(e.body).includes(q) || normalize(formatSession(sessionOf(e))).includes(q)) return 3;
    return 99;
  };
  return entries.filter(e => rank(e) < 99).sort((a,b) => rank(a)-rank(b) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}
