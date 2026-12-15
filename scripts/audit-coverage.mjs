#!/usr/bin/env node
/**
 * Audit coverage checker.
 *
 * Compares tables that the app writes to (detected from `supabase.from(...)`
 * calls followed by insert/update/upsert/delete) against the tables enabled in
 * `audit_entity_registry` (or the migration seed when no DB credentials exist).
 *
 * Usage:
 *   node scripts/audit-coverage.mjs
 *   node scripts/audit-coverage.mjs --strict   # exit 1 when gaps exist
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const MIGRATION_DIR = join(ROOT, "supabase", "migrations");
const WRITE_VERBS = /\.(insert|update|upsert|delete)\s*\(/;
const FROM_CALL = /\.from\(\s*["'`]([A-Za-z0-9_]+)["'`]\s*\)/g;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry)) out.push(full);
  }
  return out;
}

function loadEnvLocal() {
  const env = {};
  try {
    const text = readFileSync(join(ROOT, ".env.local"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      env[match[1]] = value;
    }
  } catch {
    // no .env.local
  }
  return env;
}

function auditedFromMigrations() {
  const tables = new Set();
  try {
    for (const file of readdirSync(MIGRATION_DIR)) {
      if (!file.endsWith(".sql")) continue;
      const text = readFileSync(join(MIGRATION_DIR, file), "utf8");
      const regex =
        /^\s*\('([a-z0-9_]+)',\s*'(fleet|workshop|inventory|finance|users|system)'/gm;
      let match;
      while ((match = regex.exec(text)) !== null) tables.add(match[1]);
    }
  } catch {
    // no migrations
  }
  return tables;
}

async function auditedFromDatabase(env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;

  try {
    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase
      .from("audit_entity_registry")
      .select("table_name, aliases, enabled");

    if (error || !data) return null;

    const enabled = new Set();
    const aliases = new Set();
    for (const row of data) {
      if (!row.enabled) continue;
      enabled.add(row.table_name);
      for (const alias of row.aliases ?? []) aliases.add(alias);
    }
    return { enabled, aliases };
  } catch {
    return null;
  }
}

function findWrites() {
  const writes = new Map(); // table -> Set<relative file>
  for (const file of walk(SRC)) {
    const text = readFileSync(file, "utf8");
    let match;
    FROM_CALL.lastIndex = 0;
    while ((match = FROM_CALL.exec(text)) !== null) {
      const window = text.slice(match.index, match.index + 900);
      if (!WRITE_VERBS.test(window)) continue;
      const table = match[1];
      const rel = relative(ROOT, file);
      if (!writes.has(table)) writes.set(table, new Set());
      writes.get(table).add(rel);
    }
  }
  return writes;
}

const env = loadEnvLocal();
const writes = findWrites();
const db = await auditedFromDatabase(env);
const audited = db?.enabled ?? auditedFromMigrations();
const aliases = db?.aliases ?? new Set();

const known = new Set([...audited, ...aliases]);

const notAudited = [...writes.keys()]
  .filter((table) => !known.has(table))
  .sort();

const neverWritten = [...audited]
  .filter((table) => !writes.has(table))
  .sort();

console.log("Audit coverage");
console.log("==============");
console.log(`Source:       ${db ? "audit_entity_registry (live)" : "migration seed"}`);
console.log(`Write tables: ${writes.size}`);
console.log(`Audited:      ${audited.size}`);
console.log("");

console.log(`WRITTEN BUT NOT AUDITED (${notAudited.length})`);
if (notAudited.length === 0) {
  console.log("  none");
} else {
  for (const table of notAudited) {
    const files = [...writes.get(table)].slice(0, 4);
    console.log(`  ${table}  <- ${files.join(", ")}${writes.get(table).size > 4 ? " …" : ""}`);
  }
}
console.log("");

console.log(`AUDITED BUT NEVER WRITTEN (${neverWritten.length})`);
if (neverWritten.length === 0) {
  console.log("  none");
} else {
  for (const table of neverWritten) console.log(`  ${table}`);
}
console.log("");

if (aliases.size > 0) {
  console.log(`KNOWN ALIASES: ${[...aliases].sort().join(", ")}`);
  console.log("");
}

if (process.argv.includes("--strict") && notAudited.length > 0) {
  process.exitCode = 1;
}
