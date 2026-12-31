# Database and trust boundaries

The [reference SQL](../db/reference.sql) is the starting schema for one campaign. It describes reads and default-deny storage of records. The dated migrations implement the write functions, private Storage bucket and Realtime publication. No hosted service is configured.

## Identity

Use Supabase Auth with a separate anonymous user per player device session. An unbound Auth user has no journal access. A server-only Next route verifies the current authenticated user with Supabase, checks the chosen character’s numeric PIN and binds that user once to one character. Do not accept a client-provided user ID. Create a new Auth identity on switch. Never recycle an existing binding. Multiple devices may represent one character. Keep role and character out of editable Auth metadata.

Proposed defaults are six digits, 30 days remembered, and five failed attempts per 15 minutes per character and network bucket. Use atomic, persistent rate limits before costly checks, generic errors, salted Argon2id via an established server library and a server-side pepper. Never log request bodies or pass PINs in URLs. Hash network identifiers with a separate secret and expire buckets. A PIN is a convenience for a private family table. Require a verified, allowlisted non-anonymous Supabase Auth account with MFA for the DM. No DM PIN. Require recent verification to rotate PINs. Rotation revokes all affected devices. Expire local state, unsubscribe and replace history on logout. Refuse offline switches until server logout succeeds.

## Model and access

| Records | Responsibility |
| --- | --- |
| characters, pins, devices, dms, throttle | Stable identity, private credentials, device expiry and rate limiting |
| items | Root entries and one level of independently authorized facts, observations, aliases, pins or files |
| sources, batches | DM-only provenance, draft JSON and import deduplication |
| links, assets | Neutral edges between visible items and private Storage keys |
| reads, journal_ticks | Last revision opened and per-character invalidation version |
| changes | Immutable request ID, authenticated actor, before/after snapshots and undo chain |

A root contains only material safe for its entire audience. A child needs both its own grant and its parent’s. No inheritance upward or automatic parent publication. A known NPC can have a public biography, a private alias fact and an unpublished motive. Only aliases equally visible to the whole root audience belong in its aliases array. Sensitive relation labels, promises, map markers and file captions are facts too. Use generic links only where everyone knowing both endpoints may know the association.

| Scope | DM | Player |
| --- | --- | --- |
| Draft, archived or dm | Inspect | Never |
| selected | Inspect | One or more listed character UUIDs |
| party | Inspect | Every active bound character |
| View as | Project for selected character | Forbidden |

Use one explicit audience per item. Validate selected IDs against active characters inside the write transaction, deduplicate and sort. Reject nulls, orphan children, cycles and grandchildren. Keep character IDs stable and never reuse them. Stage future reveals as drafts until a publish transaction. Archive instead of deleting. Keep immutable source keys distinct from public IDs. Index alias search later if needed. For this size, search the filtered feed in memory.

## Application contract

All routes use validated inputs, private no-store responses and same-origin checks on writes. Use typed error responses. Hidden and unknown item IDs both give 404. Reject stale revisions with 409 and retryable throttles with 429. Reject invalid authentication with 401. No admin operations in the browser.

| Method and path | Contract |
| --- | --- |
| POST /api/unlock | Slug and PIN, verified fresh identity → persistent binding |
| POST /api/logout | Revoke current binding, terminate session and clear client state |
| GET /api/journal | Verified player → character header, projected items and own tick |
| GET /api/items/[id]/file | Recheck item and parent, stream approved private object |
| POST /api/items/[id]/read | Upsert seen revision for current character only, capped at visible revision |
| POST /api/items/[id]/share | Check shareable fact, selected access, party parent and revision, then widen only this fact to party and clear recipients |
| GET /api/dm/preview/[character] | DM only, read-only player projection |
| POST /api/dm/changes | DM create, edit, reveal, revoke or undo with request ID and expected revision |
| POST /api/dm/import | DM stage validated batch, request diff or apply reviewed keys |
| POST /api/dm/characters/[id]/rotate | DM reset PIN and invalidate devices |

Keep journal outside the exposed API schemas. Use the caller’s verified token for journal_feed and own tick reads. Make the feed owner a controlled migration role, pin search paths and revoke default function grants. Use a private helper for the same projection in preview, accessible only via a verified DM path. Never expose journal.visible to a browser role. Keep service credentials server-only for narrow admin operations. RLS cannot protect unrestricted privileged queries. Never return raw items or arbitrary JSON snapshots. Sanitize markdown and disallow raw HTML. Screen names and picker art alone may be public.

## Transaction and delivery

1. Authenticate, authorize and lock affected rows including parent. Validate request ID, actor, operation, expected revision and allowed fields. Replay only a matching request by the same actor. Do not treat a client-supplied role or audience as authorization.
2. Compute affected characters before and after the change, including dependent children and links. Apply edits, increment revisions, append change, and upsert one journal_ticks increment for each affected character in the same transaction. Roll back on any error. Never audit credentials. Undo compares the current revision to the revision being reversed, then creates a new change.
3. Add only public.journal_ticks to the Supabase Realtime publication. Subscribe with the bound user and own row filter. Subscribe before initial fetch, recheck version after fetch and refetch when advanced. Ignore stale responses after switching. No story payload, recipient list or title in events. Revalidate on reconnect, focus, local expiry and every 15 seconds while active. Use a short poll fallback when disconnected from Realtime. Clear inaccessible details and search immediately on a changed projection. A device revocation can stop an event from arriving, so retain active revalidation.
4. Use a private Storage bucket. Accept DM-reviewed PNG, JPEG, WebP and PDF only, validate size/type and use random immutable keys. Strip metadata. Authenticate every stream including thumbnails, range requests and previews. No public bucket, persistent signed URLs or shared image optimizer cache. A service worker caches shell assets only. A revoke cannot recall downloaded bytes.

## Content imports

A batch contains a schema version, source session and entries with stable sourceKey, optional parentKey, kind, title, body, aliases, links by key and citation. Sort keys and hash normalized content. Reject unknown fields, broken links, duplicate keys, unsupported types and ambiguous identities. Stage privately. Review content and audiences separately. Changing a published text requires explicit approval before it reaches existing readers. Preserve hand edits by comparing source digest and expected revision. Show a conflict rather than overwriting. Never delete on omission. Apply by transaction with actor and batch ID. Keep rollback snapshots and private files for reversibility.

## Content studio and release shell

The DM-only catalog and document endpoints use revision-checked transactions and immutable audit records. Imports are staged by normalized digest, reviewed by source key, and applied atomically. Rollback checks later revisions before reversing changes. The service worker caches only public icons and the offline notice. See [imports](imports.md) and [release](release.md).
