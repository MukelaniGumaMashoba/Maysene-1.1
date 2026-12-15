import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { MileageReading } from "./trip-mileage";

/**
 * Shared mileage reading cache used by report detail pages and exports.
 *
 * Readings are keyed by (registration, exact reading timestamp). Historical
 * timestamps are stable and cached longer; recent readings and missing values
 * get a short TTL so new data becomes visible quickly.
 */

export interface MileageCacheKey {
  reg: string;
  at: string;
}

interface MemoryEntry {
  reading: MileageReading;
  expiresAt: number;
}

interface PendingWrite {
  reg: string;
  at: string;
  km: number;
  time: string | null;
  expiresAt: string;
}

const memory = new Map<string, MemoryEntry>();
const inflight = new Map<string, Promise<MileageReading>>();
const pendingWrites = new Map<string, PendingWrite>();

const MAX_MEMORY_ENTRIES = 5000;
const CACHE_READ_CHUNK = 400;
const CACHE_WRITE_CHUNK = 200;
const HISTORY_AGE_MS = 24 * 60 * 60 * 1000;
const LONG_TTL_MS = 24 * 60 * 60 * 1000;
const RECENT_TTL_MS = 10 * 60 * 1000;
const MISS_TTL_MS = 60 * 1000;

function cacheKey(reg: string, atIso: string): string {
  return `${reg}\u0000${atIso}`;
}

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function normalizeMileageAt(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function mileageCacheTtlMs(atIso: string): number {
  const at = new Date(atIso).getTime();
  if (!Number.isFinite(at)) return MISS_TTL_MS;
  return Date.now() - at > HISTORY_AGE_MS ? LONG_TTL_MS : RECENT_TTL_MS;
}

function storeMemory(
  reg: string,
  atIso: string,
  reading: MileageReading,
  expiresAtMs: number
): void {
  const key = cacheKey(reg, atIso);
  if (memory.size >= MAX_MEMORY_ENTRIES && !memory.has(key)) {
    const now = Date.now();
    for (const [entryKey, entry] of memory) {
      if (entry.expiresAt <= now) memory.delete(entryKey);
    }
    if (memory.size >= MAX_MEMORY_ENTRIES) {
      const oldest = memory.keys().next().value;
      if (oldest !== undefined) memory.delete(oldest);
    }
  }
  memory.set(key, { reading, expiresAt: expiresAtMs });
}

export function readMemoryMileage(
  reg: string,
  atIso: string
): MileageReading | undefined {
  const key = cacheKey(reg, atIso);
  const entry = memory.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    memory.delete(key);
    return undefined;
  }
  return entry.reading;
}

/** Load cached readings from Postgres into the in-process cache in one RPC. */
export async function preloadMileageCache(
  keys: MileageCacheKey[]
): Promise<void> {
  const unique = new Map<string, MileageCacheKey>();
  for (const key of keys) {
    if (!key.reg || !key.at) continue;
    const atIso = normalizeMileageAt(key.at);
    if (!atIso) continue;
    const id = cacheKey(key.reg, atIso);
    if (readMemoryMileage(key.reg, atIso) !== undefined) continue;
    unique.set(id, { reg: key.reg, at: atIso });
  }
  if (unique.size === 0) return;

  const supabase = serviceClient();
  if (!supabase) return;

  const all = Array.from(unique.values());
  for (let index = 0; index < all.length; index += CACHE_READ_CHUNK) {
    const chunk = all.slice(index, index + CACHE_READ_CHUNK);
    try {
      const { data, error } = await supabase.rpc("get_report_mileage_cache", {
        p_keys: chunk.map((key) => ({ reg: key.reg, at: key.at })),
      });
      if (error) continue;
      const rows = (Array.isArray(data) ? data : []) as Array<{
        reg: string;
        at: string;
        km: number | string | null;
        mileage_time: string | null;
        expires_at: string;
      }>;
      for (const row of rows) {
        const atIso = normalizeMileageAt(row.at);
        if (!atIso) continue;
        const expiresAt = Date.parse(row.expires_at);
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) continue;
        storeMemory(
          String(row.reg),
          atIso,
          {
            km: row.km == null ? null : Number(row.km),
            time: row.mileage_time ?? null,
          },
          expiresAt
        );
      }
    } catch {
      // Cache read failures must never block report loading.
    }
  }
}

function queueWrite(
  reg: string,
  atIso: string,
  reading: MileageReading,
  expiresAtMs: number
): void {
  if (reading.km == null || !Number.isFinite(reading.km)) return;
  const key = cacheKey(reg, atIso);
  let mileageTime: string | null = null;
  if (reading.time) {
    const parsed = new Date(reading.time);
    if (!Number.isNaN(parsed.getTime())) mileageTime = parsed.toISOString();
  }
  pendingWrites.set(key, {
    reg,
    at: atIso,
    km: reading.km,
    time: mileageTime,
    expiresAt: new Date(expiresAtMs).toISOString(),
  });
}

export async function getCachedMileageReading(
  reg: string,
  atIso: string,
  fetcher: () => Promise<MileageReading>
): Promise<MileageReading> {
  const cached = readMemoryMileage(reg, atIso);
  if (cached) return cached;

  const key = cacheKey(reg, atIso);
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = fetcher()
    .then((reading) => {
      const readingValue: MileageReading = {
        km: reading.km,
        time: reading.time,
      };
      const ttl = reading.km == null ? MISS_TTL_MS : mileageCacheTtlMs(atIso);
      const expiresAtMs = Date.now() + ttl;
      storeMemory(reg, atIso, readingValue, expiresAtMs);
      queueWrite(reg, atIso, readingValue, expiresAtMs);
      return readingValue;
    })
    .catch(() => {
      const readingValue: MileageReading = { km: null, time: null };
      storeMemory(reg, atIso, readingValue, Date.now() + MISS_TTL_MS);
      return readingValue;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}

export async function flushPendingMileageWrites(): Promise<void> {
  if (pendingWrites.size === 0) return;
  const entries = Array.from(pendingWrites.values());
  pendingWrites.clear();

  const supabase = serviceClient();
  if (!supabase) return;

  const nowIso = new Date().toISOString();
  for (let index = 0; index < entries.length; index += CACHE_WRITE_CHUNK) {
    const chunk = entries.slice(index, index + CACHE_WRITE_CHUNK);
    try {
      await supabase.from("report_mileage_cache").upsert(
        chunk.map((entry) => ({
          reg: entry.reg,
          at: entry.at,
          km: entry.km,
          mileage_time: entry.time,
          fetched_at: nowIso,
          expires_at: entry.expiresAt,
        })),
        { onConflict: "reg,at" }
      );
    } catch {
      // Cache write failures must never fail an export.
    }
  }
}
