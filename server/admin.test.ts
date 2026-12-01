import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { checkAdminKey, computeAlerts, type ShopOverview } from "./admin.ts";

describe("clé d'administrateur", () => {
  const key = "une-cle-admin-assez-longue-123";

  test("la bonne clé est acceptée", () => {
    expect(checkAdminKey(key, key)).toBe(true);
  });

  test("une mauvaise clé ou un type inattendu est refusé", () => {
    expect(checkAdminKey(key, "autre-cle-admin-assez-longue")).toBe(false);
    expect(checkAdminKey(key, "")).toBe(false);
    expect(checkAdminKey(key, undefined)).toBe(false);
    expect(checkAdminKey(key, 12345)).toBe(false);
  });

  test("sans clé configurée (ou trop courte) la console est fermée", () => {
    expect(checkAdminKey(undefined, "x")).toBe(false);
    expect(checkAdminKey("", "")).toBe(false);
    expect(checkAdminKey("court", "court")).toBe(false);
  });
});

const NOW = new Date("2026-11-29T12:00:00Z").getTime();

function shop(over: Partial<ShopOverview> = {}): ShopOverview {
  return {
    id: "s1",
    name: "Chez Awa",
    createdAt: "2026-11-01T08:00:00Z",
    suspended: false,
    ownerDevices: 1,
    tillDevices: 2,
    online: 1,
    dormant: 0,
    lastSeen: "2026-11-29T11:59:00Z",
    lastActivity: "2026-11-29T11:59:00Z",
    operations: 120,
    salesDay: 10,
    salesWeek: 60,
    pendingInvites: 0,
    ownerAccounts: 1,
    sellerAccounts: 2,
    ...over,
  };
}

describe("alertes de la tour de contrôle", () => {
  test("une boutique en bonne santé n'a aucune alerte", () => {
    expect(computeAlerts([shop()], NOW)).toEqual([]);
  });

  test("une boutique sans appareil depuis plus d'une heure est signalée", () => {
    const alerts = computeAlerts([shop({ ownerDevices: 0, tillDevices: 0, operations: 0, online: 0, lastActivity: null, createdAt: "2026-11-29T09:00:00Z" })], NOW);
    expect(alerts.map((alert) => alert.text)).toEqual(["Aucun appareil connecté : l'invitation du gérant n'a pas été utilisée."]);
  });

  test("une boutique toute neuve n'alerte pas encore", () => {
    expect(computeAlerts([shop({ ownerDevices: 0, tillDevices: 0, operations: 0, online: 0, lastActivity: null, createdAt: "2026-11-29T11:30:00Z" })], NOW)).toEqual([]);
  });

  test("sans gérant actif ou sans activité depuis 7 jours, l'alerte est prioritaire", () => {
    const alerts = computeAlerts([shop({ dormant: 1 }), shop({ id: "s2", name: "B", ownerAccounts: 0, lastActivity: "2026-11-10T10:00:00Z" })], NOW);
    expect(alerts[0].level).toBe("warn");
    expect(alerts.some((alert) => alert.text.includes("Aucun gérant actif"))).toBe(true);
    expect(alerts.some((alert) => alert.text.includes("Aucune activité depuis 19 jours"))).toBe(true);
    expect(alerts[alerts.length - 1].level).toBe("info");
  });

  test("une boutique suspendue est indiquée sans fausse alerte d'inactivité", () => {
    const alerts = computeAlerts([shop({ suspended: true, lastActivity: "2026-11-01T10:00:00Z" })], NOW);
    expect(alerts.map((alert) => alert.level)).toEqual(["info"]);
  });
});

describe("politique de sécurité de la page d'administration", () => {
  const html = readFileSync(new URL("./admin.html", import.meta.url), "utf8");

  test("le script de la page est autorisé par son empreinte, sans 'unsafe-inline'", async () => {
    const { adminCsp } = await import("./csp.ts");
    const { createHash } = await import("node:crypto");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
    expect(script.length).toBeGreaterThan(100);
    const policy = adminCsp(html);
    const scriptSrc = policy.split("; ").find((part) => part.startsWith("script-src")) ?? "";
    expect(scriptSrc).toContain(`'sha256-${createHash("sha256").update(script).digest("base64")}'`);
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(scriptSrc).not.toContain("unsafe-eval");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("connect-src 'self'");
  });

  test("la page n'a ni script externe ni gestionnaire d'événement en ligne (la politique les bloquerait)", () => {
    expect(html).not.toMatch(/<script[^>]*\ssrc=/);
    expect(html).not.toMatch(/\son[a-z]+\s*=\s*["']/i);
    expect(html).not.toMatch(/javascript:/i);
  });
});
