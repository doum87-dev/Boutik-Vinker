import { useCallback, useState } from "react";

/** A true/false setting remembered on this device (localStorage), safe when storage is blocked. */
export function usePersistedFlag(key: string, initial: boolean): [boolean, () => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? initial : stored === "1";
    } catch {
      return initial;
    }
  });
  const toggle = useCallback(() => {
    setValue((current) => {
      const next = !current;
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* not remembered */
      }
      return next;
    });
  }, [key]);
  return [value, toggle];
}

/** Wide screen (computer, tablet): extra blocks are shown by default. On a phone they start hidden so the list is reachable at once. */
export function wideScreen(): boolean {
  try {
    return window.matchMedia("(min-width: 900px)").matches;
  } catch {
    return true;
  }
}
