# Release and recovery checklist

This repository is prepared for review. No hosting or production database is provisioned by these instructions. Obtain the owner’s approval before changing a hosted environment.

## Hosting

Use a full-stack Next.js Node deployment with Supabase Auth, Postgres, private Storage and Realtime. Vercel is a compatible option. Pin the Node version in `.nvmrc`, install with `npm ci`, and build with `npm run build`. Use the normal Next.js server runtime, including for the API routes and streamed files. Confirm native `sharp` and `@node-rs/argon2` binaries work on the target platform. The application limits uploads to 4 MiB to leave room for multipart overhead on function hosts.

A static GitHub Pages export cannot run the authenticated server routes. For ChatGPT Sites or another host, first verify support for the Next.js server runtime, server-only secrets, cookies, outbound Supabase connections, streaming responses and native dependencies. If those are unavailable, retain a compatible full-stack host for the app. A static landing page can link to it. Do not expose the service role key to a browser.

## Environment and database

- Create an isolated Supabase project for each environment. Enable anonymous Auth for character devices, email/password Auth for the DM, TOTP MFA and Realtime for `public.journal_ticks`. Configure the Auth site URL and approved redirect URLs for the chosen HTTPS origin. Disable public signup if the configured Auth settings allow anonymous sign-in independently, and verify both flows in a disposable environment.
- Set `JOURNAL_BACKEND=supabase` and `JOURNAL_ORIGIN` to the exact HTTPS origin without a trailing slash. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the project’s public values before building. Set `SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_PIN_PEPPER`, `JOURNAL_NETWORK_SECRET` and `JOURNAL_VERIFICATION_SECRET` as server-only secrets. Generate distinct high-entropy secrets for each environment. Keep them out of logs and source control.
- Configure the trusted reverse proxy to overwrite client-supplied forwarding headers. Verify rate limiting with real client addresses. Rotating the PIN pepper requires resetting character PINs. Rotating the verification secret invalidates recent verification cookies.
- Review all files in `supabase/migrations` and take a backup before applying migrations. On an explicitly selected project, use the Supabase migration workflow (`supabase db push` after confirming the linked project). Check migration history and grants. Never run a reset against a hosted project. Check that `journal-private` is private and `journal_ticks` is in the Realtime publication.
- Create and verify the DM Auth account through the project’s administrative interface. As the database owner, insert only its verified user UUID into `journal.dms`. Sign in at `/dm`, enroll and verify TOTP, then set each character PIN. Share PINs privately. Test access with two devices and separate characters.
- Keep `JOURNAL_DEMO` unset. Review the synthetic smoke tests and make sure no private data or secrets appear in public assets, logs, build output or browser responses.

## Acceptance before release

1. Run the GitHub Actions checks and the production build. Verify migrations and live integration in a disposable project first. Review the PR and approve any real content separately.
2. Test sign-in, MFA recovery, PIN rotation, private uploads and permission withdrawal. Check a player cannot access the DM desk, another character’s entry or attachment, or an unpublished draft. Confirm a revoked item disappears after reconnect.
3. Install the PWA on physical iOS and Android devices. Check safe areas, keyboard focus, screen-reader labels, 200% text, reduced motion, 320/390/430 px layouts, tablet and desktop. Disconnect and reconnect. Only the public offline notice and icons are cached by the service worker.
4. Rehearse backup and restore in an isolated project. Confirm private Storage objects and Auth recovery are covered. Record recovery owners and procedures.
5. After approval, deploy the compatible application and migrations in a reviewed window. Verify health, permissions, live delivery and logs. Keep the previous application release available for rollback.

## DM recovery

Keep the account email and MFA recovery method under the owner’s control. If the authenticator is lost, use the Supabase project administrator’s documented Auth recovery tools to verify the owner and remove the lost factor, then enroll a replacement. Confirm the account remains allowlisted in `journal.dms`. Revoke affected sessions and rotate character PINs if compromise is suspected. Never bypass MFA in application code. Test recovery with a disposable account first.

## Backup and restore

Schedule encrypted, access-controlled database backups with the provider’s supported tools. Include Auth data and migration history according to the provider’s recovery procedure. Back up private Storage object bytes separately, with their object keys and integrity hashes. Database backups alone do not contain those bytes. Restrict backup access and test retention and restoration regularly.

Restore into an isolated project using the provider’s supported procedure. Restore objects under their original keys, verify hashes, permissions and bucket privacy, and check Auth identity mappings and migration history. Test the DM and two player views before any cutover. Keep a record of the recovery point and any missing data.

## Rollback

Roll the application back to the last compatible release if the new release fails. Database changes require a reviewed forward migration or an approved restore plan. Check compatibility before switching versions. Never reset a hosted database to roll back an application. Import rollback is available in the DM desk and refuses to overwrite later edits.

PDF attachments are downloaded with a restrictive response policy. The application checks type, size and obvious active content. Review and sanitize PDFs before uploading them. Already downloaded content cannot be recalled after a permission withdrawal.


## Import review release checks

- Apply all forward migrations in order to a disposable environment first.
- Verify a private draft, a selected-character fact and a party entry in
  independent player sessions. Confirm a private note does not change player
  revisions or delivery ticks.
- Stage competing proposals and confirm stale changes cannot overwrite the
  current entry. Test partial application, reopening and selective rollback.
- Verify session 7.1 and 7.10 sort distinctly, and review the final audience
  summary before confirming publication.
- Confirm the full workflow passed for the exact PR head before release.
