"use client";

import { useSyncExternalStore } from "react";

/** Objeto guardado neste navegador e acompanhado pela tela, inclusive quando muda em outra aba. */
export function createStored<T extends object>(key: string, defaults: T) {
  const changed = `mudou:${key}`;
  let cachedRaw: string | null = null;
  let cached = defaults;

  function read(): T {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
      if (raw !== cachedRaw) cached = raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
    } catch {
      cached = defaults;
    }
    cachedRaw = raw;
    return cached;
  }
  function subscribe(onChange: () => void) {
    window.addEventListener(changed, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(changed, onChange);
      window.removeEventListener("storage", onChange);
    };
  }
  return {
    read,
    use: () => useSyncExternalStore(subscribe, read, () => defaults),
    /** false quando o navegador não deixa guardar; nesse caso nada muda. */
    write(changes: Partial<T>) {
      try {
        localStorage.setItem(key, JSON.stringify({ ...read(), ...changes }));
      } catch {
        return false;
      }
      window.dispatchEvent(new Event(changed));
      return true;
    },
  };
}
