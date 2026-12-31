# Reviewed campaign imports

Use the [template](../public/examples/import-template.json) and [Copper Crossing example](../public/examples/copper-crossing.json). The DM desk’s Imports tab also offers downloads. All examples are fictional. Keep actual campaign material outside this repository and its history.

## Format

A batch is a JSON object with exactly three fields.

| Field | Meaning |
| --- | --- |
| `version` | Integer `1` |
| `session` | Positive integer, string such as `"7.1"`, or object such as `{"number":7,"part":1,"title":"Mini"}` |
| `entries` | 1–200 entries, within the 2 MB normalized batch limit |

Session parts are nonnegative integers. Part zero is a regular session. Use a string or object for a part because fractional JSON numbers cannot distinguish 7.1 from 7.10. Titles are optional. Sessions sort by number, then part.

Each entry requires a stable `sourceKey`, `kind` and `title`. Keys use lowercase letters, digits, dots, underscores, colons and hyphens, start with a letter or digit, and have at most 120 characters. Keep the same key when revising the same entry. Assign a new key for a genuinely new entry.

| Optional field | Meaning |
| --- | --- |
| `parentKey` | Root entry’s source key, in this batch or already in the journal. Only one child level is supported. |
| `body` | Player-facing text, up to 100,000 characters. Keep it safe for the intended audience. |
| `aliases` | Up to 30 names safe for everyone who can see this entry |
| `linkKeys` | Up to 100 source keys for related entries |
| `citation` | Private source reference, up to 2,000 characters |
| `note` | Private DM note, up to 10,000 characters |
| `shareable` | Boolean. Only a child `fact` can be shared by a player. |

Kinds are `thread`, `person`, `creature`, `place`, `faction`, `session`, `fact`, `memory`, `chapter`, `map`, `marker` and `handout`. Unknown fields, invalid keys, duplicate keys, unsupported kinds and invalid parent structures are rejected. A missing parent or link prevents the transaction from applying. Include dependencies in the selection or import them first.

## Review and publish

1. Open the DM desk, choose Imports, and paste JSON or load a file. Validate and stage it privately. Reopening the same normalized batch preserves its original review snapshots.
2. Search and filter the entry list. Open an entry to compare its current and proposed values, including private notes and citations. A published entry carries a warning. Duplicates need no action.
3. For a conflict, compare the versions. Keep the current entry to skip the proposal, or refresh the proposal against the current version and review it again. A refresh never publishes anything.
4. Select approved entries. Each entry retains its existing audience and publication state unless you change them. New entries start as private drafts. Assign audiences separately to individual facts and explicitly allow any expansion of an existing audience. Include missing dependencies as drafts when appropriate, or select and publish them separately. Parent visibility must permit the child’s audience.
5. Choose **Review import** to inspect the counts, newly visible entries per character, dependencies and parent changes. Confirm the selection. A changed selection or revision requires a new review. All selected changes commit together.
6. Close and reopen the batch to continue. Pending entries remain available. Roll back an individual application or all remaining applications from batch history. Rollback refuses to overwrite later edits and preserves the audit trail.

Reimporting the same normalized batch reuses its record. Omitted entries are never deleted. Attach reviewed files separately in Entries. An application request can be retried safely with the same request ID.

## Instructions for an AI preparation agent

1. Work only from material the DM has explicitly approved for processing. Keep source files and output in a private location outside Git. Never send material to an unapproved service.
2. Read the template and schema above. Separate shared accounts from independently learned observations. Give each sensitive fact its own child entry and put DM-only context in `note`. Do not infer that a character knows something.
3. Reuse stable keys for established entities, link related entries, and cite the source with a short session reference. Keep aliases and player text free of secrets. Mark uncertain claims as uncertain in the text or ask the DM to resolve them.
4. Produce one UTF-8 JSON batch per session. Do not include audience, publication flags, credentials, raw transcripts or artwork. Check all keys and references against the intended journal.
5. Validate locally through the private staging UI. Return the batch and a short list of unresolved questions to the DM. The DM reviews differences and approves audiences and publication.

## Reviewing a batch with audience suggestions

Open a staged batch and choose **Bulk selection**. Load a separate private guide file or paste this example and choose **Load pasted guide**.

```json
{"version":1,"session":21,"audiences":{"example.place":["balasar","grug"]}}
```

Replace the example key with an entry’s source key. The session number and part must match the batch. Each list names the exact intended characters using the slugs `balasar`, `galador`, `grug` and `leafland`. Omit uncertain keys. Keep the guide private and outside Git. Loading it leaves your selection unchanged.

**Select suggested audiences** marks matching new entries for publication. **Select all new as private drafts** marks every new entry as private. Both actions replace choices for the affected new rows. Edit individual choices afterward. Already applied rows, changes to existing entries and conflicts need separate review. Required new entries are included as private drafts unless selected explicitly. If a parent is private, its child cannot appear for players. Review the parent under Entries first if it was already imported.

Choose **Review import** and check the titles under each character before **Confirm import**. An entry selected for publication can still be hidden by a private parent. Use the Live desk’s read-only player previews to verify visibility.

## Campaign packs

Under Imports, open **Campaign pack import**. Choose a private JSON file with a version of 1 and a sessions array. Every element contains one ordinary batch and its separate guide. Source keys must be unique throughout the pack. Use up to 40 sessions and 2 MB. Include referenced entries within their batch or import them beforehand.

**Stage privately and preview** validates each session through the same review process as an individual import. Expand sessions to check each character’s new titles. Resolve existing changes and mismatched visibility in Entries or individual batch review. **Confirm campaign import** applies reviewed sessions in order, one transaction per session. If interrupted, reload and preview the same pack. Completed entries are skipped. Rollback remains available per application in batch history.
