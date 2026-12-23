# Open The Warden’s Journal in Antigravity

Unzip the package and open the folder containing this file as the workspace. If using GitHub, open the repository checkout instead. The package already contains the brief, visual reference, example data, SQL proposal and tests. No Drive access, real credentials or live database are needed for the first run.

## Current status

Milestone 1 is ready for local testing. Use the [launch instructions](README.md#run-the-local-prototype) and current [screen references](docs/design.md). The next development checkpoint is 2A in docs/build.md. Preserve the five tabs and the working local demo while developing against disposable local services.

## Try the result

1. In a normal window choose Leafland. In a separate browser profile choose Grug. In a third isolated browser profile, open `http://127.0.0.1:3000/dm` directly and choose Open local DM session. The player chooser and journal have no DM link. Two tabs of one profile share cookies. The local demo permits anyone with access to the loopback server to select a role, including the DM role.
2. On both phones, open The Lost Expedition. Leafland remembers the fern. Grug remembers tracks. Both know the wolves. Search for Boston and open Boris.
3. In the DM desk reveal Yarrack’s Map to Leafland alone. Leave Grug on the thread. Only Leafland gains the map link. Open it, undo the reveal and verify the map disappears, including from search.
4. Ask a player what happened to the expedition. Then ask what they want to do. If the app has already answered the second question, revise the copy.

The handoff is a plan and test model. Run `node --test` now to verify the baseline. The development server and npm scripts arrive during Milestone 1.

