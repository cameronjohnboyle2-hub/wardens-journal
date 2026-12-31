import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

export async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, is_anonymous boolean, email_confirmed_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to anon,authenticated,service_role;
    create schema storage;
    create table storage.objects(bucket_id text);
    alter table storage.objects enable row level security;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/202610010001_journal.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202610010002_content_workflow.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202610010003_import_snapshots.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202610010004_player_revisions.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202610010005_partial_imports.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202610010006_session_numbering.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202610010007_import_review.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202610010008_import_child_visibility.sql',import.meta.url),'utf8'));
  // Test helpers exercise the same confirmation boundary as the UI.
  await db.exec(`
    create function public.test_import_apply(batch uuid,req uuid,selection jsonb) returns jsonb
    language sql as $$ select public.journal_import_confirmed(batch,req,selection,public.journal_import_plan(batch,selection)->>'token') $$;
    create function public.test_batch_apply(batch uuid,keys text[],publish boolean,scope text,slugs text[]) returns jsonb
    language sql as $$ select public.test_import_apply(batch,gen_random_uuid(),coalesce((select jsonb_agg(jsonb_build_object(
     'key',k,'publish',publish,'audience',jsonb_build_object('scope',scope,'to',to_jsonb(slugs)),'allowBroaden',true))
     from unnest(keys) k),'[]')) $$;
  `);
  return db;
}
export async function identity(db, role, sub, aal='aal1') {
  // Role names are fixed by tests, never user input.
  if (!['anon','authenticated','service_role'].includes(role)) throw Error('invalid role');
  await db.exec(`reset role; set request.jwt.claims = '${JSON.stringify({sub,aal})}'; set role ${role}`);
}
