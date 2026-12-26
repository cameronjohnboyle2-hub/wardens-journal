# The Warden’s Journal

[Start here in Antigravity](START-HERE.md) · [Detailed build plan](docs/build.md)

A private phone companion for one Aurelia table. A player should be able to find a forgotten name, open the map just handed to them, or remember what they promised someone before the conversation moves on.

**Status** · Milestone 2 identity and delivery are in draft review. Local Supabase end-to-end verification remains pending. No hosted services or live campaign data are configured.

| Read in order | Use it for |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Working agreement and first assignment |
| [Product](docs/product.md) | Player and DM flows, content boundaries, acceptance criteria |
| [Design](docs/design.md) | Approved field journal, UI rules and screen states |
| [Architecture](docs/architecture.md) | Identity, filtered reads, live delivery, mutations and storage |
| [Postgres reference](db/reference.sql) | Proposed schema, deny-by-default access and read model |
| [Build plan](docs/build.md) | Setup, milestones, integration tests and release checks |
| [Test fixture](tests/scenario.json) | Synthetic example for offline development |
| [Access tests](tests/visibility.test.mjs) | Run with `node --test` without installing packages |

| Home | Threads | Detail |
| --- | --- | --- |
| ![Home](docs/screenshots/home.png) | ![Threads](docs/screenshots/threads.png) | ![Detail](docs/screenshots/detail.png) |

[DM desk with read-only preview](docs/screenshots/dm-preview.png)

The panels show Home, Threads and thread detail. This repository is public. Use synthetic examples here and keep real player data, unpublished artwork, transcripts and secrets outside Git.


## Run the local prototype

Use Node 24.24.0 (see `.nvmrc`), then run

```sh
npm ci
JOURNAL_DEMO=1 npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Use separate browser profiles for Leafland, Grug and the [DM desk](http://127.0.0.1:3000/dm). Follow [the walkthrough](START-HERE.md#try-the-result). Restart the server to reset all demo changes and sessions. The demo is disabled in production.

See [the work record](docs/build.md#work-record) for verification, limitations and screenshots.


For disposable local Supabase setup and verification, see [Milestone 2](docs/build.md#milestone-2--identity-and-delivery).
