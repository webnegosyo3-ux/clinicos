/**
 * Verifies the Supabase connection without printing secrets.
 *
 * Checks, in order:
 * 1. Required environment variables are present in .env.local.
 * 2. The REST endpoint of the project answers.
 * 3. The anon key is accepted.
 * 4. The schema migration has been applied (queries public.clinics).
 *
 * Usage: npm run check:supabase
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

const ENV_PATH = path.join(process.cwd(), ".env.local");

function readEnvFile(file) {
  const env = {};
  for (const line of file.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

// Plain `node` does not load .env.local, so read it as a fallback source.
let fileEnv = {};
try {
  fileEnv = readEnvFile(await readFile(ENV_PATH, "utf8"));
} catch {
  console.log(`Env file: ${ENV_PATH} not found`);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || fileEnv.NEXT_PUBLIC_SUPABASE_URL;
const anonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  fileEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || fileEnv.SUPABASE_SERVICE_ROLE_KEY;

let fail = 0;

if (!url || !anonKey) {
  console.error(
    "MISSING: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set in .env.local."
  );
  process.exit(1);
}

console.log(`Project URL: ${url}`);
console.log(`Anon key: present (${anonKey.slice(0, 12)}...)`);

if (!serviceRoleKey) {
  console.log("Service role key: not set (optional, server-side only)");
} else {
  console.log(`Service role key: present (${serviceRoleKey.slice(0, 12)}...)`);
}

// 1. Reachability of the REST endpoint.
let response;
try {
  response = await fetch(`${url}/rest/v1/clinics?select=id&limit=1`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
  });
} catch (error) {
  console.error(`FAIL: could not reach ${url} (${error.message})`);
  process.exit(1);
}

console.log(`REST /rest/v1/clinics -> HTTP ${response.status}`);

if (response.status === 401 || response.status === 403) {
  console.error("FAIL: anon key rejected. Check NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  fail = 1;
}

if (response.status === 404 || response.status === 400) {
  const body = await response.text();
  console.error(
    `FAIL: project reachable, but the clinics table is missing. Run the migration in supabase/migrations/0001_clinic_os_init.sql. Body: ${body.slice(0, 300)}`
  );
  fail = 1;
}

if (response.ok) {
  const rows = await response.json();
  console.log(
    `OK: migration applied. Query returned ${Array.isArray(rows) ? rows.length : 0} clinic row(s) visible to the anon key (RLS hides owned rows).`
  );
}

process.exit(fail);
