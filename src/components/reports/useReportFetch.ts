"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CACHE_TTL_MS = 15_000;

interface CacheEntry {
  data: unknown;
  timestamp: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
let cacheGeneration = 0;

/** Clear all cached report responses (used by the Refresh action). */
export function clearReportCache(): void {
  cacheGeneration += 1;
  cache.clear();
  inflight.clear();
}

function readCache<T>(url: string): { data: T; fresh: boolean } | null {
  const entry = cache.get(url);
  if (!entry) return null;
  return {
    data: entry.data as T,
    fresh: Date.now() - entry.timestamp < CACHE_TTL_MS,
  };
}

async function requestReportJson<T>(url: string, force: boolean): Promise<T> {
  if (!force) {
    const cached = readCache<T>(url);
    if (cached?.fresh) return cached.data;

    const existing = inflight.get(url);
    if (existing) return existing as Promise<T>;
  }

  const generation = cacheGeneration;
  const promise = fetch(url, { cache: "no-store" })
    .then(async (response) => {
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          (json as { error?: string })?.error ||
            `Request failed (${response.status})`
        );
      }
      return json as T;
    })
    .then((data) => {
      if (generation === cacheGeneration) {
        cache.set(url, { data, timestamp: Date.now() });
      }
      return data;
    });

  if (!force) {
    inflight.set(url, promise);
    promise
      .finally(() => {
        if (inflight.get(url) === promise) inflight.delete(url);
      })
      .catch(() => {
        // The original promise rejection is handled by the caller.
      });
  }

  return promise;
}

/** Fetch shared report JSON using the same cache/in-flight dedupe as the hook. */
export async function fetchReportJson<T>(url: string): Promise<T> {
  return requestReportJson<T>(url, false);
}

export function useReportFetch<T>(
  url: string,
  refreshKey: number,
  options?: { keepPreviousData?: boolean }
) {
  const keepPreviousData = options?.keepPreviousData ?? false;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const refreshRef = useRef(refreshKey);
  const lastUrlRef = useRef<string | null>(null);

  const retry = useCallback(() => setRetryToken((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    const force = refreshRef.current !== refreshKey;
    refreshRef.current = refreshKey;

    const lastUrl = lastUrlRef.current;
    lastUrlRef.current = url;
    const cached = readCache<T>(url);

    if (!force && cached) {
      setData(cached.data);
      setError(null);
      if (cached.fresh) {
        setLoading(false);
        return () => {
          cancelled = true;
        };
      }
    } else if (!force) {
      if (!keepPreviousData) setData(null);
    } else if (lastUrl !== url) {
      if (!keepPreviousData) setData(null);
    }

    setLoading(true);
    if (cached || force) setError(null);

    requestReportJson<T>(url, force)
      .then((json) => {
        if (cancelled) return;
        setData(json);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Request failed";
        if (cached) {
          // Keep showing the last good data; the component only shows the
          // full error state when no data is available.
          setError(message);
        } else {
          setData(null);
          setError(message);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [url, refreshKey, retryToken, keepPreviousData]);

  return { data, loading, error, retry };
}
