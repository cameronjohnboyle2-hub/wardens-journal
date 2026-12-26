# Start here

The Warden’s Journal is a private illustrated companion for a single table. The five player tabs are Home, Threads, World, Journal and Library. The DM desk is at `/dm`.

## Try it locally

Use the Node version in `.nvmrc`.

```sh
npm ci
JOURNAL_DEMO=1 npm run dev
```

Open [the local journal](http://127.0.0.1:3000) and [the DM desk](http://127.0.0.1:3000/dm). Use separate browser profiles for independent identities. The loopback demo has no authentication and resets when the server restarts. It is disabled in production. For real authentication, content editing and imports, use the [disposable Supabase setup](docs/build.md#disposable-local-setup).

## Review

- [Current screens](docs/design.md#release-screens)
- [Content import format and preparation workflow](docs/imports.md)
- [Release, recovery and rollback checklist](docs/release.md)
- [Architecture and trust boundaries](docs/architecture.md)
- [Verification record and local setup](docs/build.md)

Use synthetic material for development. Keep actual transcripts, unpublished art, PINs and credentials outside Git.
