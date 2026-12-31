# Development sequence

## Baseline

The handoff runs with Node 22+ and Git. Run `node --test` at repository root. It exercises a reference model only. The database and browser require separate tests. No credentials are needed for milestone 1.

## 1. A working phone prototype

- Scaffold Next.js App Router with TypeScript, ESLint, Tailwind, npm and src in a temporary sibling directory. Merge the scaffold into this root without replacing docs, AGENTS.md, .gitignore or Git metadata. Commit package-lock.json and pin the chosen Node version. Define npm scripts dev, lint, typecheck, test, test:e2e and build.
- Use src/app/(player) for the five tab routes, src/app/dm for controls, src/app/api for handlers, src/components for journal primitives and src/server for services. Keep domain types in src/lib. No privileged imports in client components.
- Define a JournalRepository interface for getFeed, search, read, share, preview, reveal, undo and subscribe. Start with a local server adapter backed by tests/scenario.json and a separate fake session per browser. Never ship the entire fixture to a player. Simulate changes with a shared server store and polling. Disable the fake adapter outside local development and isolated tests.
- Build the chooser, journal frame, thread detail, linked search, map placeholder, chronicle, chapter reader and a small DM audience panel. Use readable text and CSS before adding art. Verify with two isolated browser contexts. Do not wait on a database account or final portraits.
- Exit when all five tabs have useful screens, Boston finds Boris, a DM can reveal a map to one context and revoke it, and mobile navigation works without horizontal scrolling.

### Implementation order

Each step should leave a runnable checkpoint. Keep a short record of commands, results and open issues below this plan. Review every staged file for private content before pushing. If cloning a populated repo, branch from its actual default branch. Avoid overwriting unrelated files.

#### 1A · Reproducible project

1. Check Git status, Node and npm versions. Run `node --test` before changing the project. Verify the 12 reference examples. Keep these independent of Next.js.
2. From the repository parent run `npx create-next-app@latest journal-scaffold --ts --tailwind --eslint --app --src-dir --use-npm --no-react-compiler --import-alias "@/*" --disable-git --yes` in an unused sibling path. Review differences, copy the needed scaffold files and retain the existing handoff. Remove starter branding and remote font dependencies. Record the working Node version in .nvmrc and keep one npm lockfile.
3. Add Playwright as a dev dependency and install Chromium. Use scripts for `next dev --hostname 127.0.0.1`, `eslint .`, `tsc --noEmit`, `node --test`, `playwright test` and `next build` in the order listed above. Use .spec.ts for browser tests outside tests/ so the Node runner stays independent. Verify clean installation with `npm ci`.
4. Render a shell and a clear unavailable state when there is no enabled adapter. Never select mock identity just because credentials are missing. Require development or isolated test mode, server-only JOURNAL_DEMO=1 and loopback origin. Reject nonlocal hosts and cross-origin mutations. Production builds must succeed with mock routes inaccessible.

#### 1B · Build the server boundary first

- In src/lib define the projected entry (id, parentId, kind, title, body, aliases, session, links, revision, unread, canShare, assetAlt), character header and versioned feed. Use opaque string IDs. Keep raw records and audiences in src/server only. Import the fixture exclusively from a server-only module. Reject unknown kinds and invalid references on load. Map fixture parent to parentId, default revision to 1, missing arrays to empty and absent session to null.
- In src/server use a single process-local store shared across route handlers in development. Separate session records from the shared content. Use an opaque HttpOnly same-site cookie to look up a player or DM. No identity from query strings. A clearly labelled demo chooser replaces PINs at this stage. On switch invalidate the old session, cancel requests and clear views before choosing again. Restarting the process may reset the demo.
- Implement getFeed(viewer), search(viewer, query), read(viewer, id, revision), share(viewer, id, revision), preview(dm, character), reveal(dm, id, audience, revision), undo(dm, changeId) and subscribe(viewer, onChange). Resolve viewer on the server for every operation. Use the same projection for player and preview, with preview mutations disabled. Follow docs/architecture.md for paths, error handling and writes. In the demo, undoing a reveal restores the previous audience only if the revision still matches.
- Filter published roots, then children, then edges, then derive display fields. Search only those entries. For the demo use one-second polling while visible, immediate refetch on focus and cleanup on logout. Prevent overlapping reads and stale responses. Compare projections per character to advance only affected versions. Keep notices separate from content. Never send the raw fixture, change log or audience to a player.
- Checkpoint with direct HTTP tests for unbound, player, DM and forged preview. Demonstrate a hidden map and an unknown ID have indistinguishable responses. Assert the Grug response contains no silver fern text, even in linked data.

#### 1C · First playable path

1. Build JournalFrame, TabBar, Search, IllustratedRow, ThreadExcerpt and EntryDetail. Use the CSS tokens and three panels in design.md. Provide accessible HTML headings, focus states and decorative art slots that collapse when missing. Keep reference PNGs outside public and out of client imports.
2. Render Home from the character header and authorized recent roots. Derive demo location from the visible session’s linked place. Group visible observations by parent on Threads. Show brief shared copy, then attributed observations, then visible links on detail. Tapping the wolf row opens the creature. Returning restores scroll and focus. Handle revoked deep links without exposing their old titles.
3. Search from every tab. Verify “ Boston ” ranks Boris above the Lantern Maker body match. Keep the search query in memory and give clear empty results. Do not put private search text in analytics or server logs.
4. Finish World with people, creatures, places and the map when available. Journal shows session entries with links. Library opens chapter text and a zoomable synthetic map with a list equivalent for visible markers. Implement the same detail renderer for links reached from different tabs. Avoid dead tabs or inactive action buttons.
5. Checkpoint at 320, 390 and 430 CSS pixels. Assert no horizontal document overflow, no content obscured by navigation and no prescribed player action. Test large text and long titles. Verify the mockup map is absent before reveal.

#### 1D · Run a session at the table

- On /dm provide visible content selection, exact audience summary, read-only preview, reveal, withdrawal and conflict-aware undo. Keep the demo DM switch outside the player tabs. Show saved and read states separately. Use explicit confirmation for sharing a fact. Keep other facts private.
- Automate [the walkthrough](../START-HERE.md#try-the-result) with three independent Playwright contexts. Assert both UI and network payloads. Check reconnect, repeat delivery, back navigation after revoke, switching to Galador and sharing only the fern. Include a fresh process or isolated fixture per test to avoid order dependence.
- Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run test:e2e` and `npm run build`. Have Playwright start the local demo itself. Separately start the production build on loopback and verify the demo login, DM switch and fixture are inaccessible. Document the launch command, local URL and reset behavior. Capture synthetic Home, Threads, detail and DM preview screenshots.
- Stop here for Cameron’s table review. Report any skipped checks. Do not sign up for hosted services, deploy, or load campaign material during this milestone.

## 2. Real identity and delivery

Use Docker and the Supabase CLI. Run `supabase init` once then `supabase start`. Turn the SQL proposal into a dated migration under supabase/migrations. Configure anonymous sign-in locally. Implement narrow transactional functions and audit checks for every mutation before connecting the UI. Configure private storage and the ticks publication. Use `supabase db reset --local` only against a disposable local project. Use the local database URL printed by the CLI to run `psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/smoke.sql`. Generate TypeScript types after applying migrations.

Set local values in .env.local from the example. Only the Supabase URL and publishable key may be public. Use separate secrets for local, preview and production. Bootstrap the verified DM user via a private administrative step, then create the four characters and set PINs via the DM interface. Never put credentials in seed SQL, Git, screenshots or chat.

Add integration tests for unbound anonymous user, bound player, wrong PIN, throttling, two devices for one character, separate players, reset, expired device, verified DM and forged preview. Query tables directly as restricted roles to ensure denial. Check unauthorized reads of related titles, assets, previews, links, aliases, counts, RPCs, cached pages and ticks. Simulate refresh and network loss mid-reveal, concurrent updates, duplicate request and stale undo. Verify the player route payload and page source contain no hidden data. Run the same fixture expectations against the real adapter.

## 3. DM workflow and content

Complete the editor, import diff, change log and conflict-aware undo. Upload reviewed assets to private Storage. Stage one real session using the DM’s approved player history and compare four perspectives before importing additional sessions. Keep the novel separate. Bring in approved likenesses from Warden Figurines when ready. Confirm Vak and Thrag are wolves. Add a manifest, icons, install instructions and a shell-only offline page.

## 4. Release gate

In CI run npm ci, npm run lint, npm run typecheck, npm test, npm run build and Playwright against isolated services. Check 320, 390 and 430 px widths plus desktop DM. Test keyboard, zoom, reduced motion, screen-reader labels, installed iOS and Android, offline recovery and safe areas. Demonstrate all five product acceptance scenarios. Record timing from DM commit to visible update across ten trials.

Use a separate Vercel preview with synthetic data. Before the personal release verify that public history contains only approved materials, production environment isolation, DM recovery, backups, a tested restore, no test bypass and no content in logs. Apply migrations before switching the compatible application version. If release fails, roll back the app and use a reviewed forward database fix. Do not reset remote databases. No public indexing or analytics. Share the finished URL only with the DM for table testing.

## Delivery checkpoints after the prototype

| Order | Work to deliver | Evidence needed before moving on |
| --- | --- | --- |
| 2A | Local migrations, fixture translator and projection tests | Fresh disposable database applies migrations. Smoke script rolls back cleanly. Each character matches the reference feed. |
| 2B | Real DM sign-in, device binding, PIN rotation and sign-out | Unbound users see nothing. A substitute sees the same character. A revoked device loses access. |
| 2C | Transactional reveal, sharing, undo, file streams and realtime | Repeat the demo with real local services. Verify withdrawn markers and bytes are denied on subsequent requests. |
| 3A | DM composer and audience preview | A shared root with two different observations previews correctly for all four characters. No hidden change reorders another journal. |
| 3B | Staged import and reviewed illustrations | Duplicate batch is a no-op. Conflicts preserve edits. DM approves all four views of one real session before expanding. |
| 4 | Installable phone experience, recovery and private release | Record mobile checks, recovery rehearsal, delivery timings and DM approval. Keep the demo disabled. |

## Work record

### Milestone 1 · Local prototype

Implemented on the `milestone-1-phone-prototype` review branch. The player routes use a server-only fixture projection, opaque HttpOnly demo cookies, per-character versions and visible-page polling. The DM desk supports audience changes, read-only previews, withdrawal and revision-aware undo. Player sharing widens only the selected fact. The application uses original generated field-journal illustrations, with a fallback when a portrait cannot load.

Run locally with Node 24.24.0 and npm.

```sh
npm ci
JOURNAL_DEMO=1 npm run dev
```

Open http://127.0.0.1:3000. Use separate browser profiles for Leafland, Grug and /dm. In both player views open The Lost Expedition and search for Boston. In /dm select Yarrack’s Map, keep Leafland selected, review and confirm. Only Leafland gains the map link. Open it, then undo the change in the DM log. Verify the link and search result disappear. A restart resets the process-local store and sessions.

### Verification

- `npm ci` completed with the committed lockfile.
- `npm test` passed all 12 reference tests.
- `npm run lint` and `npm run typecheck` passed.
- `npm run test:e2e` passed four tests using Chromium 158 via `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. The standard Playwright browser download returned HTTP 403 in this environment. A locally supplied Chromium executable was used for the successful run.
- Browser tests cover three isolated contexts, targeted reveal and undo, search, sharing, reconnect, character switching, direct HTTP authorization, and widths of 320, 390 and 430 pixels.
- `npm run build` passed. A production server with `JOURNAL_DEMO=1` still returned 404 for session, unlock, journal, DM desk and preview APIs. A client-bundle scan found none of the checked private fixture text.

Screenshots use synthetic data.

| Home | Threads | Detail | DM preview |
| --- | --- | --- | --- |
| [Home](screenshots/home.png) | [Threads](screenshots/threads.png) | [Detail](screenshots/detail.png) | [DM preview](screenshots/dm-preview.png) |

### Limitations and next step

The store is process-local and resets on restart. Demo identity selection is intentionally unauthenticated and restricted to development on loopback. The map is a synthetic placeholder with a text marker list. Leafland retains the original painting with both dire wolves. The other three portraits are provisional demo art. No Supabase, real PINs, hosted services, real campaign content or deployment were configured. Milestone 2 starts with disposable local Supabase migrations and policy tests.

### Issue 2 · Journal presentation and navigation

The original 390 × 844 detail view computed the toolbar as `display: block` in the screenshot build. The shared toolbar now uses an explicit, wrapping flex layout, 44px controls and space below it. Back restores the prior list position and focus. Search remains available in both player and read-only preview views.

The chooser and player footer no longer link to the DM desk. Switch character and Share with party remain available. Open `/dm` directly in a separate local browser profile. Previewing does not mark entries read or allow sharing. The local demo still permits unauthenticated role selection at `/dm`; it is intended for loopback development only.

The binding uses a repeating, fixed-size decorative SVG over a shaded fold. The three new original watercolor portraits use local WebP files with a typed mapping, reserved dimensions and a missing-image fallback. Balasar is shown as a dragonborn and Galador as an elven wizard. Grug’s appearance is provisional. All three new portraits are provisional demo art pending approved likenesses. No private references or campaign files were included.

Screenshots below use synthetic data at 390 × 844. The DM screenshot shows the separate desktop desk.

| Character | Home | Threads | Detail |
| --- | --- | --- | --- |
| Leafland | [Home](screenshots/leafland-home.png) | [Threads](screenshots/leafland-threads.png) | [Detail](screenshots/leafland-detail.png) |
| Grug | [Home](screenshots/grug-home.png) | [Threads](screenshots/grug-threads.png) | [Detail](screenshots/grug-detail.png) |
| Galador | [Home](screenshots/galador-home.png) | [Threads](screenshots/galador-threads.png) | [Detail](screenshots/galador-detail.png) |
| Balasar | [Home](screenshots/balasar-home.png) | [Threads](screenshots/balasar-threads.png) | [Detail](screenshots/balasar-detail.png) |

[Character chooser](screenshots/chooser.png) · [DM preview](screenshots/dm-preview.png)

### Issue 2 verification

Run the checks with Node 24.24.0 and npm. Browser screenshots can be regenerated with `JOURNAL_SCREENSHOTS=docs/screenshots npm run test:e2e` after installing Playwright Chromium. In this environment Chromium 158 was supplied through `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` using an externally installed `@sparticuz/chromium` executable.

The browser suite checks the toolbar at 320, 390 and 430px with normal and 200% text, long headings, keyboard focus, search and Back restoration. It also checks player keyboard navigation and API role denial, read-only DM preview, binding on long pages, all four portraits and missing-art fallback. The original four browser scenarios and 12 reference tests remain in the suite.

The final run passed `npm ci`, all 12 reference tests, lint, typecheck, all 14 browser tests and the production build. With `JOURNAL_DEMO=1` set on the production server, `/dm` and the tested session, journal, unlock, DM desk, preview and change endpoints all returned 404.


### Illustrated journal revision

The updated [visual guide](design.md) supersedes the earlier stitched binding. Keep the original five tabs, character permissions and Threads model. No additional game mechanics. Use the current browser captures in screenshots/ for further changes.

The visible DM desk polls the local server every two seconds. It preserves the reviewed revision during confirmation. “Delivered” in this prototype means accessible in that character’s feed. “Read by” means a device opened the current revision. Neither guarantees a person actually read it. Test by opening Yarrack’s Map as Leafland after a targeted reveal and watching the DM desk update before Undo. Thread recency includes only visible observations.

Next checkpoint is 2A. Prioritize durable identity and storage over further visual polish. The process-local demo still resets on restart. Do not deploy its session picker.


### Milestone 2 · Identity and delivery

Draft implementation covers the local migration, synthetic fixture translation, verified DM MFA, PIN-bound anonymous devices, rotation, projected reads, transactional delivery and private file streaming. The illustrated journal and loopback demo remain available. No hosted service or campaign content has been configured.

#### Disposable local setup

Use Docker and the Supabase CLI with the checked-in configuration. Start a fresh local stack with `supabase start`, then apply migrations with `supabase db reset --local` **only on a disposable local project**. Never reset a hosted database. Set `LOCAL_DATABASE_URL` to the local database URL printed by the CLI. Run `psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/smoke.sql`. Insert the synthetic fixture once into the fresh database with `node scripts/seed-local.mjs`.

Copy .env.example to .env.local and fill in the local URL and keys from the CLI. Generate independent high-entropy values for the three server secrets. Create and verify a local Supabase Auth user privately, then insert that user's ID into journal.dms as the database owner. Sign in at /dm and complete authenticator enrollment and verification. Rotate each character's PIN in the desk before opening a player journal. Never commit keys, passwords, PINs or authenticator secrets. Run `JOURNAL_BACKEND=supabase npm run dev` with the configured origin.

The optional `tests-db/supabase.integration.mjs` requires a fresh disposable local stack, an app running with the Supabase backend on loopback port 3000 or 3100, and `JOURNAL_LOCAL_INTEGRATION=1` with the local environment variables exported. Run `node --test tests-db/supabase.integration.mjs` from a separate shell. It creates synthetic users, exercises HTTP PIN and file access including ranges and withdrawal, and checks Realtime and reconnect. It requires a database without PINs or devices for the tested characters. The test removes records and users it created directly. HTTP-created anonymous users and devices, tick counters and throttle state can remain. Discard the entire disposable local stack after testing. Never run against a hosted stack.

#### Verification and remaining work

- `npm test` passed 13 tests, including the migration and projection checks using embedded PostgreSQL. Separate database tests also passed.
- Lint, TypeScript checking and the production build passed.
- Fourteen Playwright scenarios passed using the loopback demo and locally supplied Chromium. These do not verify Supabase Auth or Storage.
- An on-disk embedded PostgreSQL close and reopen check verified persisted reveal and undo, with character-specific tick changes.
- Docker and the Supabase CLI were unavailable in this environment. The actual Supabase migration, Auth and MFA, HTTP PIN rotation, Storage byte streaming and range behavior, and Realtime delivery still need verification against a disposable local stack. The optional integration script has been extended and syntax checked but has not been run here. Recheck reconnect, concurrent writes and revoked devices against those services before marking 2A–2C complete.

#### Follow-up local verification

- With Node 24.24.0, `npm ci`, `npm test` (13 tests), lint, typecheck and the production build passed. The embedded PostgreSQL test also checks stale undo rejection and tick visibility for bound and unbound users.
- All 14 Playwright demo scenarios passed using a locally installed Chromium from `@sparticuz/chromium`. These cover the demo adapter only.
- Supabase CLI 3.8.0 ran through `npx --yes supabase`. `supabase start` failed because Docker and Podman are unavailable in this execution environment. No local database reset or live integration run was performed.
- Live Auth/MFA, HTTP PIN rotation, Storage streaming and ranges, and Realtime delivery remain pending on a machine with Docker Desktop. Run the disposable local setup and integration checks above before marking Milestone 2 complete.

## Milestones 3 and 4

The content studio adds revision-aware entry editing, private metadata, per-fact audiences, archive and restore, reviewed imports, private attachments and rollback. The player experience includes authenticated media viewing and connection recovery. The installable shell caches only its public offline page and icons. See [imports](imports.md) and the [release checklist](release.md).

### Disposable local setup

Use Docker, the Supabase CLI and the Node version in `.nvmrc`. From a fresh local checkout, run `supabase start`. Apply migrations to the disposable local stack with `supabase db reset --local`. Never reset a hosted database. Set `LOCAL_DATABASE_URL` to the loopback database URL reported by the CLI, run `psql "$LOCAL_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f db/smoke.sql`, then run `node scripts/seed-local.mjs` once on the fresh database.

Copy `.env.example` to `.env.local` and enter the local URL, publishable key and server-only service key. Generate three independent random server secrets. Create and verify a local DM Auth account, then insert its UUID into `journal.dms` as the local database owner. Run `npm run dev`, sign in at `/dm`, complete MFA and set character PINs. Use separate browser profiles for different characters or devices. The [release checklist](release.md) covers production configuration and recovery.

### Verification

```sh
npm ci
npm run lint
npm run typecheck
npm test
npx playwright install --with-deps chromium
npm run test:e2e
npm run build
```

The GitHub Actions workflow also starts a disposable Supabase stack, runs SQL smoke and live integration tests, and runs `npm run test:live` against the app. Its script in `.github/workflows/journal.yml` documents the required loopback-only environment. The live tests create synthetic accounts and modify local data. Never run them against a hosted project. Use a fresh local stack for each run and discard it afterward.

For a fictional multi-session import, apply [session 21](../public/examples/copper-crossing.json), [session 22](../public/examples/copper-crossing-session-22.json) and [session 23](../public/examples/copper-crossing-session-23.json) in order. Review the differences and recipients for each batch. Download the [template](../public/examples/import-template.json) from the repository or the DM desk.

### Release verification record

[GitHub Actions run 51885160171](https://github.com/cameronjohnboyle2-hub/wardens-journal/actions/runs/51885160171) passed both the demo and disposable Supabase jobs for commit `b0d2e3a`. This includes dependency installation, lint, TypeScript, unit and database tests, production build, Playwright demo scenarios, SQL smoke checks, live Auth/MFA, Storage and Realtime integration, and independent DM and player browser sessions. [Synthetic screenshots](design.md#release-screens) are checked in for review.

The live integration suite now also measures ten synthetic reveal-to-visible deliveries through Realtime and the authorized HTTP projection. Timings are printed in the workflow log. Physical-device installation, accessibility testing with actual assistive technology, hosting configuration and recovery rehearsals remain release-owner checks. No hosted deployment was performed.


### Import revision checks

Run the full workflow after the forward migrations through
`202610010007_import_review.sql`. The database tests cover stale staging,
character-visible revisions, partial application, rollback, session ordering
and confirmation invalidation. The live browser suite exercises independent
DM and player sessions, private attachments and the import workspace at
320, 390, 430, 768 and 1440 pixels. Download the synthetic screenshot
artifact from the successful workflow run for visual review.

## Player leads and evidence

The player view uses three exact, case-sensitive aliases on already visible entries. Add **Available lead** to a short account of a concrete opportunity or **Investigation** to a continuing story. Use **Personal history** for a character's established memories or background. These aliases are visible metadata, never a permission check. Removing a label takes the entry off that shelf while preserving its content. Keep the original entry type.

Use the existing Links field to connect the account to the records, relevant memories and session recaps that support it. Never put another character's private knowledge in shared text. The server filters links and targets before delivery. The interface only groups those visible records. It supplies no questions, objectives or inferred connections.

Verify with tests-e2e/field-guide.spec.ts, which uses a synthetic feed. Check Home, the handout, the evidence link, the Threads archive and an absent target. Without curated entries the previous home and thread index remain available.
