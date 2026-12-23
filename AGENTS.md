# Working on The Warden’s Journal

Read START-HERE.md, README.md and its linked documents before implementing. This repository is the handoff. No earlier conversation or Drive access is necessary for the first build.

1. Inspect git status and the current milestone. Preserve unrelated changes. If the extracted folder has no Git metadata, initialize local Git there after confirming no enclosing repository. Work in a focused branch and treat all commits as public. Keep real campaign material, private art and credentials outside Git. Use npm with one lockfile, Next.js App Router, strict TypeScript and Tailwind. Implement the first unfinished milestone unless given another task.
2. Make routine choices independently and record meaningful deviations in docs/build.md. Keep scope to one private campaign. No billing, public signup, AI imports, autonomous publishing or general campaign builder.
3. Maintain the illustrated player journal and dark DM desk in docs/design.md using accessible HTML and CSS. Use docs/screenshots for proportions. No flattened screenshot UI. Use Home, Threads, World, Journal, Library in this order. Threads recall events without assigning tasks or scoring progress. Develop with the synthetic fixture until the DM approves real content.
4. Every player response is a projection for one server-verified character. Filter before serialization, search, pagination, caching, notifications and file access. Never place secrets, raw session histories, DM notes or real PINs in fixtures, browser bundles, logs, previews or commits. No hidden content in static pages.
5. Use local Supabase for migrations. db/reference.sql is a proposal, not an applied migration. Test policies as anonymous, each character and DM. Never reset remote data, turn off protections or use production credentials to get tests passing. Keep preview and live environments isolated.
6. Run node --test, then applicable lint, typecheck, integration, browser and production build checks. Report actual results, unfinished work and the next task. Include mobile screenshots for UI changes using fake content only. Update this handoff if the setup changes.

A useful first PR lets someone try the five tabs, search “Boston”, and see a targeted reveal arrive on one simulated phone. Demonstrate the same path against Supabase in the next milestone. Never deploy the mock login.
