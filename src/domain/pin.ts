/**
 * PINs are synced to every device, so they are stored salted and hashed
 * (PBKDF2-SHA256), never in clear. A plain 4-digit value is a legacy record:
 * it still verifies and is upgraded on the next successful sign-in.
 * A code is short, so it cannot be made safe against someone who holds the hash and can try every code:
 * what protects it is the length (six digits), the slow hash, and the server withholding owners' and
 * seller-legacy verifiers from tills. The lock-out in lockout.ts only slows down someone using the screen.
 */

/** New codes have six digits. Older codes keep four until their owner changes them (a seller without `pinLength`). */
export const PIN_LENGTH = 6;
export const LEGACY_PIN_LENGTH = 4;

/** How many digits this seller's code has: six for a code set since the change, four for an older one. */
export function pinLengthOf(seller: { pinLength?: number }): number {
  return seller.pinLength === PIN_LENGTH ? PIN_LENGTH : LEGACY_PIN_LENGTH;
}

/**
 * Codes anyone tries first: one repeated digit, a run (123456, 654321, 135791: same step every time, wrapping
 * past 9), a short block repeated (121212, 123123), or a few well-known ones.
 */
export function isWeakPin(pin: string): boolean {
  if (!/^\d+$/.test(pin) || pin.length < 2) return false;
  const digits = [...pin].map(Number);
  const step = (digits[1] - digits[0] + 10) % 10;
  if (digits.every((digit, index) => index === 0 || (digit - digits[index - 1] + 10) % 10 === step)) return true;
  for (let size = 1; size <= pin.length / 2; size += 1) {
    if (pin.length % size === 0 && pin === pin.slice(0, size).repeat(pin.length / size)) return true;
  }
  return ["112233", "159753", "147258", "258369", "123321", "010203", "696969", "007007"].includes(pin);
}

/** Slower than before: a code is checked once per sign-in, while someone holding the data must try every code. */
const ITERATIONS = 310_000;
const PREFIX = "pbkdf2";

export function isHashedPin(stored: string): boolean {
  return stored.startsWith(`${PREFIX}$`);
}

function subtle() {
  const api = globalThis.crypto?.subtle;
  if (!api) throw new Error("Cet appareil ne peut pas protéger le code (ouvrez l'application en https).");
  return api;
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await subtle().importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as ArrayBuffer, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(pin, salt, ITERATIONS);
  return `${PREFIX}$${ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  if (!isHashedPin(stored)) return stored === pin;
  const [, rounds, salt, expected] = stored.split("$");
  const iterations = Number(rounds);
  if (!Number.isInteger(iterations) || iterations < 1 || !salt || !expected) return false;
  const actual = toBase64(await derive(pin, fromBase64(salt), iterations));
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < actual.length; index++) diff |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  return diff === 0;
}
