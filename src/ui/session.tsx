import { createContext, useContext } from "react";
import type { Seller, Settings } from "../domain/types";

export const SESSION_KEY = "boutik-vinker-session";

export interface SessionValue {
  seller: Seller;
  settings: Settings | null;
  lock: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ value, children }: { value: SessionValue; children: React.ReactNode }) {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Session absente");
  return value;
}

export function readSessionId(): string | null {
  if (typeof sessionStorage === "undefined") return null;
  return sessionStorage.getItem(SESSION_KEY);
}

export function writeSessionId(id: string | null): void {
  if (typeof sessionStorage === "undefined") return;
  if (id) sessionStorage.setItem(SESSION_KEY, id);
  else sessionStorage.removeItem(SESSION_KEY);
}
