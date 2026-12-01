import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "auto" | "light" | "dark";

const KEY = "boutik-theme";
const ORDER: ThemeChoice[] = ["auto", "light", "dark"];
export const THEME_LABEL: Record<ThemeChoice, string> = { auto: "Auto", light: "Clair", dark: "Sombre" };

export function readTheme(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "auto";
  } catch {
    return "auto";
  }
}

function systemPrefersDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

/** Puts the resolved theme ("light" or "dark") on <html data-theme>, which the stylesheet reads. */
export function applyTheme(choice: ThemeChoice): void {
  const dark = choice === "dark" || (choice === "auto" && systemPrefersDark());
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** Current choice, a function that moves to the next one (Auto, Clair, Sombre), and the follow-the-system listener for "Auto". */
export function useTheme(): { choice: ThemeChoice; next: () => void } {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);

  useEffect(() => {
    applyTheme(choice);
    if (choice !== "auto") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme("auto");
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [choice]);

  const next = useCallback(() => {
    const following = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
    try {
      localStorage.setItem(KEY, following);
    } catch {
      /* private mode: the choice lasts until the page is closed */
    }
    setChoice(following);
  }, [choice]);

  return { choice, next };
}
