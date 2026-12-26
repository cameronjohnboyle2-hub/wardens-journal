# The Warden’s Journal

A private, illustrated field journal for one D&D table. Players browse their character’s knowledge across Home, Threads, World, Journal and Library. The DM manages entries, audiences, private attachments and reviewed imports.

## Local demo

Use the Node version in `.nvmrc`.

```sh
npm ci
JOURNAL_DEMO=1 npm run dev
```

Open [the journal](http://127.0.0.1:3000) and [the DM desk](http://127.0.0.1:3000/dm) in separate browser profiles. The local demo resets on restart and is disabled in production. For persistent identity, editing and imports, follow the [disposable Supabase setup](docs/build.md#disposable-local-setup).

## Project guide

| Document | Purpose |
| --- | --- |
| [Start here](START-HERE.md) | Review walkthrough |
| [Working agreement](AGENTS.md) | Development and privacy rules |
| [Product](docs/product.md) | Player and DM acceptance criteria |
| [Design and screens](docs/design.md) | Visual direction and screenshots |
| [Architecture](docs/architecture.md) | Identity, permissions and delivery |
| [Imports](docs/imports.md) | JSON format and reviewed workflow |
| [Build and verification](docs/build.md) | Local setup and checks |
| [Release checklist](docs/release.md) | Hosting, recovery, backups and rollback |
| [Revision progress](docs/revision-progress.md) | Implementation and verification checkpoints |

Imports support persistent partial review, per-entry audiences, revision conflicts and application rollback. Sessions support integer parts such as 7.1 and 7.10. See the [import guide](docs/imports.md) for the format and confirmation workflow.

See the [revision screenshots](docs/screenshots/revision/) for the current import, DM and player screens.

The example campaign and screen captures use development fixtures. Keep real campaign material, unpublished artwork and credentials outside Git. No hosting has been configured.
