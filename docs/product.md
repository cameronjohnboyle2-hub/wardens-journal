# Product specification

## Purpose and decisions

During play the boys remember a joke or a nickname more readily than a formal name. Build for the ten seconds between “Who was Boston again?” and the DM continuing. The longer read belongs in the Library.

Agreed scope is a personal installable web app for Aurelia. Next.js, TypeScript and Tailwind on Vercel, Supabase Postgres, Auth, Realtime and Storage, public GitHub repository with private app data. Use character portraits and themes, persistent PIN access, character knowledge, live DM reveals, a DM perspective switcher and the five tabs below. Keep recording, MCP automation, commercialization, combat tracking and character-sheet replacement out of this build.

Implementation defaults in this spec can be adjusted after table testing. Example text, portraits in the mockup and fixture facts illustrate behavior. They do not establish campaign canon.

## People and entry

Choose Leafland, Balasar, Grug or Galador, enter that character’s PIN on a numeric keypad, then return to that journal on later visits. Support paste, accessible input, retry, sign out and “Switch character”. A substitute playing Galador sees Galador’s discoveries. Switching clears the previous view before showing the picker. Never carry one journal’s data into another. The DM signs in separately and can reset a PIN or revoke devices.

## Player routes

| Tab | First screen | Detail and behavior |
| --- | --- | --- |
| Home / | Character, last known location, session and selected recent entries | Open any visible entry in one tap. When empty show “Nothing recorded yet.” |
| Threads /threads | Illustrated index of stories, relationships, mysteries and personal business | /threads/[id] shows what happened, what this character learned and related entries. Preserve list position on return. |
| World /world | People, places, factions, creatures, map | Search names and aliases. Show portrait, known facts, last meeting, related entries and pins on an approved player map. Offer a list equivalent. |
| Journal /journal | Reverse chronological session chronicle, discoveries and memories | Filter by session or type. Brief third-person summaries, links back to people and threads. Highlight newly learned facts separately from when events happened. |
| Library /library | Maps, handouts, letters, artifacts and novel chapters | Zoom maps, view accessible text alternatives, return to the same scroll position. Keep long-form novel chapters distinct from play summaries. |

## How Threads work

A thread connects events across sessions. Journal answers “What happened that night?” Threads answers “What do I remember about this?” World answers “Who was that?” A broken cup belongs beside a missing expedition without either implying a duty.

- Record reported speech as reported speech. “Yarrack asked about Idrum’s journal” preserves the request. Never convert it to “Recover the journal.” Keep concrete promises and consequences, including who made them. Do not invent motives, private thoughts, or questions to nudge play.
- Give each thread a shared summary safe for its audience. Append independently visible observations in session order. If the title itself is private, restrict the root. Use a separate root when no shared premise exists. A new fact can contradict an old rumor. Retain attribution and dates.
- Sort the index by latest **visible** session descending, then title and stable ID. On Home, take the most recent visible thread, creature and person in that order, grouping facts under their parent. Fill empty slots with other recent visible roots. No sorting by hidden changes, urgency, importance or unread count. Never show a missing page, undiscovered slot, task button, completion state, reward panel, suggested action, route arrow or progress meter.
- When a story settles, add what happened. Leave it searchable. Archive only for removal. A map may show known geography, never a suggested destination generated from a thread.

## Finding and sharing entries

Global search from any tab. Normalize case, whitespace and punctuation. Rank exact names, aliases (Boston → Boris), then visible text. Group by type. Offer “No matches in your journal” for absent or inaccessible content. Never infer identity from approximate matching. Preserve filters on back navigation. A detail can be reached from multiple tabs with a single stable ID.

Show new material in a small in-app notice linking to the item. Mark seen when opened, scoped to the character. Opening a new revision during play must not interrupt reading. No forced modal or OS notifications. A shareable discovery offers “Share with party” with an exact content preview and confirmation. Share just the selected fact. Locked items cannot be shared. No auto-sharing on character change or session end.

## DM desk at /dm

- **Prepare** · Create draft entries and ordered facts, attach a private file, assign aliases, group into a session and link related threads. Default all new content to DM only. Record source and uncertainty separately from player text.
- **Reveal** · Select the precise fact or handout. Choose one character, a subset or party. Preview the full text and any newly visible parent title. Require explicit approval of parent changes. Show the recipient names next to the final action. Keep quick reveals usable one-handed.
- **Verify** · Show the committed audience, distinguish delivery from reading, and offer read-only “View as” for each character. Use identical search, detail and attachment checks. Preview must never mark anything read or allow sharing.
- **Correct** · Display a time-ordered change log. Undo by applying a new audited revision, warn if later edits conflict. Revoke future access immediately. Anyone who already read or saved a file may still know its contents.
- **Update after play** · Import a reviewed JSON batch into staging, compare by stable source key, inspect additions, changes and conflicts, then publish selected items atomically. Reimporting the same batch is a no-op. Keep omitted items unchanged. Never publish a raw transcript.

## Content policy

Use the DM’s corrections first, then approved session histories for chronology and transcripts for disputed events. The novel may embellish events. Never treat its narration as knowledge automatically available to the characters. Unknown audience, uncertain chronology or disputed ownership stays in DM review. Use short third-person entries and familiar aliases. Hide secret motives even when an NPC is known. Treat maps, filenames, invisible layers, thumbnails and chapter spoilers as content. Upload a separate reviewed player map with hidden areas removed.

## Acceptance at the table

1. Returning player opens Home without repeated PIN entry, opens a recent thread in one tap and finds Boris by typing Boston. A locked phone session returns to the picker.
2. In two browsers the DM reveals a private note to Leafland. Leafland sees it within two seconds on a healthy connection. Grug sees no note, count, alias, link, file, search match or alert. A substitute opening Leafland sees the same note.
3. The DM reveals a map to everyone. A disconnected device sees it on reconnect. A duplicate event creates no duplicate row. Signed-out requests cannot fetch it.
4. A player shares an unlocked fact without revealing its siblings. A forged request for a locked fact fails. Revoking the parent removes descendants on refresh and invalidates open views.
5. DM preview matches each player’s real view, including empty states. A failed import leaves the last published journal usable.
