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

1. Open the DM desk, choose Imports, and paste JSON or load a file. Validate and stage it privately.
2. Review additions, modifications, duplicates and conflicts. Duplicates need no action. A conflict indicates that the journal changed after staging or since the last import. Compare the versions, keep the current entry, or explicitly refresh the proposal and review it again.
3. Select only the additions and modifications you approve. Choose whether to keep them as DM drafts or publish to the selected characters or party. Check each child’s audience and parent access. Existing published entries require explicit publication when modified through import.
4. Review the action and confirm. All selected changes commit together. A failed dependency or conflict leaves that selection unapplied. Other applications remain intact.
5. Preview each character in the live desk. Use batch history to roll back an applied batch if needed. Rollback refuses when a later edit conflicts. It preserves the audit record and archives newly created entries.

Reimporting the same normalized batch reuses its record. Omitted entries are never deleted. A batch remains open for incremental review. Apply a subset, reopen it, and continue with pending entries. Each application can be rolled back independently, or all remaining applications can be rolled back together. Rollback refuses to overwrite later edits. Refreshing a conflict creates a new comparison that must be reviewed and confirmed. Keeping the current entry skips the proposal. Attach reviewed files separately in Entries.

## Instructions for an AI preparation agent

1. Work only from material the DM has explicitly approved for processing. Keep source files and output in a private location outside Git. Never send material to an unapproved service.
2. Read the template and schema above. Separate shared accounts from independently learned observations. Give each sensitive fact its own child entry and put DM-only context in `note`. Do not infer that a character knows something.
3. Reuse stable keys for established entities, link related entries, and cite the source with a short session reference. Keep aliases and player text free of secrets. Mark uncertain claims as uncertain in the text or ask the DM to resolve them.
4. Produce one UTF-8 JSON batch per session. Do not include audience, publication flags, credentials, raw transcripts or artwork. Check all keys and references against the intended journal.
5. Validate locally through the private staging UI. Return the batch and a short list of unresolved questions to the DM. The DM reviews differences and approves audiences and publication.
