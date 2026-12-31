import type { Entry } from "./journal";
import { formatSession, sessionOf } from "./session";

const markers = ["Available lead", "Investigation", "Personal history"] as const;
export type GuideMarker = (typeof markers)[number];

export function hasMarker(entry: Entry, marker: GuideMarker): boolean {
  return entry.aliases.includes(marker);
}

export function guideThread(entry: Entry): "lead" | "investigation" | null {
  if (hasMarker(entry, "Available lead")) return "lead";
  if (hasMarker(entry, "Investigation")) return "investigation";
  return null;
}

export function displayAliases(entry: Entry): string[] {
  return entry.aliases.filter(alias => !markers.some(marker => marker === alias));
}

// A separate first paragraph is the short description, with the full record on tap.
export function guideText(entry: Entry): string {
  const intro=entry.body.split(/\n\s*\n/,1)[0].trim();
  return guideThread(entry)==="lead" ? intro : snippet(intro);
}

export function snippet(body: string, limit = 190): string {
  const text = body.trim().replace(/\s+/g, " ");
  if (text.length <= limit) return text;
  const cut = text.lastIndexOf(" ", limit);
  return text.slice(0, cut > limit * .6 ? cut : limit).trimEnd() + "…";
}

export function sourceLabel(entry: Entry): string {
  const session = formatSession(sessionOf(entry));
  return session || (entry.kind === "session" ? entry.title : "");
}

// Resolve both directions for curated threads. All candidates come from the
// character's already-filtered feed.
export function guideConnections(entry: Entry, entries: Entry[]): Entry[] {
  const ids = new Set([...entry.links, ...(entry.parentId ? [entry.parentId] : [])]);
  return entries.filter(candidate => candidate.id !== entry.id && (
    ids.has(candidate.id) || candidate.parentId === entry.id || candidate.links.includes(entry.id)
  ));
}

export function guideGroup(entry: Entry): string {
  const thread = guideThread(entry);
  if (thread === "lead") return "Available leads";
  if (thread === "investigation") return "Investigations";
  if (hasMarker(entry, "Personal history") || entry.kind === "memory") return "Personal history";
  if (entry.kind === "session") return "Session sources";
  if (["fact","handout","map"].includes(entry.kind)) return "Evidence";
  if (entry.kind === "thread") return "Other threads";
  return "Related entries";
}
