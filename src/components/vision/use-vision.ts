"use client";

// SafeOps Vision client hooks. No SWR / React Query in this repo; these are
// the minimum: a loader with reload, the capabilities map for UI gating, and
// the `?plant=` URL parameter shared by every Vision screen.

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { visionApi } from "@/lib/vision/api";
import type { Capabilities, VisionPermission } from "@/lib/vision/types";

export type AsyncState<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
  setData: (fn: (prev: T | null) => T | null) => void;
};

/**
 * Run `loader` now and whenever `key` changes; keep the last good data on a
 * failed reload. Pass key = null to pause. Optional polling while the tab is
 * visible.
 */
export function useAsync<T>(key: string | null, loader: () => Promise<T>, opts: { pollMs?: number } = {}): AsyncState<T> {
  const [data, setDataState] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reqId = useRef(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const run = useCallback(async () => {
    if (key === null) return;
    const id = ++reqId.current;
    setLoading(true);
    try {
      const d = await loaderRef.current();
      if (id !== reqId.current) return;
      setDataState(d);
      setError(null);
    } catch (e: any) {
      if (id !== reqId.current) return;
      setError(e?.message ?? "Request failed");
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    setDataState(null);
    run();
  }, [run]);

  useEffect(() => {
    if (!opts.pollMs || key === null) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, opts.pollMs);
    return () => clearInterval(t);
  }, [opts.pollMs, key, run]);

  const setData = useCallback((fn: (prev: T | null) => T | null) => setDataState((p) => fn(p)), []);
  return { data, error, loading, reload: run, setData };
}

export type CapabilityState = {
  caps: Capabilities;
  loaded: boolean;
  error: string | null;
  can: (p: VisionPermission) => boolean;
};

/**
 * GET /api/vision/capabilities?plantId= — hides / disables actions the user
 * cannot perform at this plant. Fails closed: until it loads (or if it fails)
 * every action reads as not allowed. The server rejects independently.
 */
export function useVisionCapabilities(plantId: string | null): CapabilityState {
  const st = useAsync<Capabilities>(`caps:${plantId ?? ""}`, () => visionApi.capabilities(plantId));
  const caps = st.data ?? {};
  return {
    caps,
    loaded: st.data !== null,
    error: st.error,
    can: (p: VisionPermission) => caps[p] === true,
  };
}

/** `?plant=` (falls back to `?plantId=`, then the server-resolved default). */
export function usePlantParam(defaultPlantId: string | null): [string | null, (id: string | null) => void] {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const plant = sp?.get("plant") || sp?.get("plantId") || defaultPlantId || null;
  const set = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(sp?.toString() ?? "");
      params.delete("plantId");
      if (id) params.set("plant", id);
      else params.delete("plant");
      params.delete("cursor");
      const s = params.toString();
      router.replace(`${pathname}${s ? `?${s}` : ""}`, { scroll: false });
    },
    [sp, router, pathname]
  );
  return [plant, set];
}

/** Update a set of URL params in place (filters that should survive a reload / be shareable). */
export function useUrlParams(): [URLSearchParams, (patch: Record<string, string | null | undefined>) => void] {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const params = new URLSearchParams(sp?.toString() ?? "");
  const set = useCallback(
    (patch: Record<string, string | null | undefined>) => {
      const next = new URLSearchParams(sp?.toString() ?? "");
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === "") next.delete(k);
        else next.set(k, v);
      }
      const s = next.toString();
      router.replace(`${pathname}${s ? `?${s}` : ""}`, { scroll: false });
    },
    [sp, router, pathname]
  );
  return [params, set];
}

/** A ticking "now" (ms) for stopwatches and relative times. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
