import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

/**
 * Live board: the API pushes a bare "changed" event when your applications or queue change anywhere
 * (another tab, the extension, a forwarded email). We refetch; the event itself carries no data.
 */
export function useLiveUpdates(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;
    const es = new EventSource("/api/events", { withCredentials: true });
    const onChange = () => {
      for (const key of ["applications", "queue", "saved", "feed"]) qc.invalidateQueries({ queryKey: [key] });
    };
    es.addEventListener("changed", onChange);
    return () => es.close();
  }, [enabled, qc]);
}

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    addEventListener("online", up);
    addEventListener("offline", down);
    return () => {
      removeEventListener("online", up);
      removeEventListener("offline", down);
    };
  }, []);
  return online;
}

export const CACHE_KEY = "jobradar-cache";
