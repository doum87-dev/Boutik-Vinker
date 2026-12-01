/**
 * Progressive lock-out of the PIN screen, kept in the browser's storage so that reloading the page does not
 * reset it. One counter for the whole device (not per seller), so trying each seller in turn does not help.
 *
 * It slows down someone using the screen. It cannot stop someone who reads the stored hashes and tries codes
 * elsewhere: that is what the six-digit length, the slow hash and the server withholding verifiers are for.
 */

export interface LockState {
  /** Wrong codes in a row. */
  fails: number;
  /** Epoch ms until which the screen refuses codes. */
  until: number;
  /** Epoch ms of the last wrong code. */
  last: number;
}

export const NO_LOCK: LockState = { fails: 0, until: 0, last: 0 };
export const LOCK_KEY = "boutik-vinker-pin-lock";
/** After this long without a wrong code the count starts again. */
export const FORGET_AFTER_MS = 24 * 3_600_000;

/** Seconds to wait after the nth wrong code in a row: none for the first two, then 5 s growing to an hour. */
export function waitSeconds(fails: number): number {
  if (fails < 3) return 0;
  const schedule = [5, 15, 30, 60, 300, 900]; // fails 3 to 8
  return fails - 3 < schedule.length ? schedule[fails - 3] : 3600;
}

export function isLocked(state: LockState, now: number): boolean {
  return state.until > now;
}

export function remainingSeconds(state: LockState, now: number): number {
  return Math.max(0, Math.ceil((state.until - now) / 1000));
}

export function afterFailure(state: LockState, now: number): LockState {
  const base = now - state.last > FORGET_AFTER_MS ? NO_LOCK : state;
  const fails = base.fails + 1;
  return { fails, until: now + waitSeconds(fails) * 1000, last: now };
}

/** "5 secondes", "2 minutes", "1 heure". */
export function waitLabel(seconds: number): string {
  if (seconds < 60) return `${seconds} seconde${seconds > 1 ? "s" : ""}`;
  if (seconds < 3600) {
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} minute${minutes > 1 ? "s" : ""}`;
  }
  return "1 heure";
}

export function readLock(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): LockState {
  try {
    const parsed = JSON.parse(storage?.getItem(LOCK_KEY) ?? "null") as Partial<LockState> | null;
    if (parsed && Number.isFinite(parsed.fails) && Number.isFinite(parsed.until) && Number.isFinite(parsed.last)) {
      return { fails: Number(parsed.fails), until: Number(parsed.until), last: Number(parsed.last) };
    }
  } catch {
    /* unreadable: start clean */
  }
  return NO_LOCK;
}

export function writeLock(state: LockState, storage: Pick<Storage, "setItem" | "removeItem"> | undefined = safeStorage()): void {
  try {
    if (state.fails === 0) storage?.removeItem(LOCK_KEY);
    else storage?.setItem(LOCK_KEY, JSON.stringify(state));
  } catch {
    /* private mode: the lock-out then lasts as long as the page */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
