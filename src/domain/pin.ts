/**
 * PINs are synced to every device, so they are stored salted and hashed
 * (PBKDF2-SHA256), never in clear. A plain 4-digit value is a legacy record:
 * it still verifies and is upgraded on the next successful sign-in.
 * Four digits stay weak against someone holding the data: the secrecy of the
 * sync link is what protects the shop.
 */

const ITERATIONS = 150_000;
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
