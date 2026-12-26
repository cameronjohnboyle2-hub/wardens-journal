import pg from 'pg';
import { fixtureSql } from './fixture-sql.mjs';
const url=process.env.LOCAL_DATABASE_URL;
if(!url) throw Error('Set LOCAL_DATABASE_URL to the disposable local Supabase database.');
const parsed=new URL(url);
if(!['127.0.0.1','localhost','[::1]'].includes(parsed.hostname) ||
   !['54322','54329'].includes(parsed.port) || parsed.pathname!=='/postgres')
  throw Error('Only the local Supabase postgres database on port 54322 or 54329 is supported.');
const db=new pg.Client({connectionString:url});
await db.connect();
try { await db.query(fixtureSql()); console.log('Synthetic fixture inserted.'); }
catch(e) { await db.query('rollback'); throw e; }
finally { await db.end(); }
