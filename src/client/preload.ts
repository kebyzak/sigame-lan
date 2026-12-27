import { useEffect, useRef } from 'react';
import type { GameView } from '../shared/types';

const PARALLEL = 3;

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

/**
 * Downloads the current round's question media into the Cache API (served by sw.js).
 * Reruns on reconnect, which also re-reports progress after a server restart.
 * Without a secure context (plain-HTTP LAN) there is no Cache API, and media loads on demand as before.
 */
export function usePreload(view: GameView | null, connected: boolean, report?: (key: string, done: number, total: number) => void) {
  const pre = view?.preload ?? null;
  const preRef = useRef(pre);
  preRef.current = pre;
  const reportRef = useRef(report);
  reportRef.current = report;

  useEffect(() => {
    const p = preRef.current;
    if (!p || !connected || !('caches' in window)) return;
    let alive = true;
    const name = `media-${p.key.split(':')[0]}`;
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('media-') && k !== name) await caches.delete(k);
      const cache = await caches.open(name);
      const queue = [...p.urls];
      let done = 0;
      const send = () => alive && reportRef.current?.(p.key, done, p.urls.length);
      send();
      // shortcut: a failed file stays missing until the next reconnect or round; add retries if flaky networks show up.
      const worker = async () => {
        while (alive && queue.length) {
          const url = queue.shift()!;
          try {
            if (!(await cache.match(url))) await cache.add(url);
            done++;
            send();
          } catch {
            /* stays undone; the question loads it from the network */
          }
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [pre?.key, connected]);
}
