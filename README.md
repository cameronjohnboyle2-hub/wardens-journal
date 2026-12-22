# The Warden’s Journal

[Start here in Antigravity](START-HERE.md) · [Detailed build plan](docs/build.md)

A private phone companion for one Aurelia table. A player should be able to find a forgotten name, open the map just handed to them, or remember what they promised someone before the conversation moves on.

**Status** · Planning baseline. No application, provisioned services or live campaign data. The first implementation task is [Milestone 1](docs/build.md#1-a-working-phone-prototype).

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

![Home, Threads and detail.](docs/visuals/threads.png)

The panels show Home, Threads and thread detail. This repository is public. Use synthetic examples here and keep real player data, unpublished artwork, transcripts and secrets outside Git.
