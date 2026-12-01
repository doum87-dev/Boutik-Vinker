import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// La politique réellement envoyée par Caddy, lue dans deploy/Caddyfile : si la politique est durcie sans
// que l'application suive (ou l'inverse), ce test échoue au lieu de laisser un écran blanc en production.
const policy = readFileSync(new URL("../deploy/Caddyfile", import.meta.url), "utf8").match(/header Content-Security-Policy "([^"]+)"/)?.[1] ?? "";

// Sans service worker, chaque requête passe par le test, qui y ajoute l'en-tête comme le ferait Caddy.
test.use({ serviceWorkers: "block" });

test("l'application tourne sous la politique de sécurité du Caddyfile, sans aucune violation", async ({ page }) => {
  expect(policy).toContain("script-src 'self'");
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (/content security policy|refused to (load|execute|apply|connect)/i.test(message.text())) consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (event) => (window as unknown as { __csp: string[] }).__csp.push(`${event.violatedDirective} ← ${event.blockedURI || "inline"}`));
  });
  await page.route("**/*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": policy } });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Essayer avec un exemple" }).click();
  await expect(page.getByRole("region", { name: "Chiffre d'affaires" })).toBeVisible();

  for (const route of ["#/vente", "#/produits", "#/stock", "#/stock?onglet=mouvements", "#/ventes", "#/rapports", "#/pointage", "#/vendeurs", "#/reglages", "#/plus"]) {
    await page.goto(`/${route}`);
    await page.waitForTimeout(250);
  }

  await test.step("une vente avec remise, le reçu, le thème, l'export Excel", async () => {
    await page.goto("/#/vente");
    await page.getByRole("button", { name: "Ajouter Savon Azur" }).click();
    await page.getByText("Remise sur le ticket (gérant)").click();
    await page.getByLabel("Montant de la remise").fill("50");
    await page.getByLabel("Motif de la remise").fill("Client fidèle");
    await page.getByRole("button", { name: /Encaisser/ }).click();
    await page.getByRole("button", { name: "Voir le reçu" }).click();
    await expect(page.getByRole("dialog", { name: "Reçu" })).toBeVisible();
    await page.getByRole("button", { name: "Fermer" }).click();
    await page.locator(".theme-btn").click();
    await page.locator(".theme-btn").click();
    await page.goto("/#/produits");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Excel" }).click();
    await download;
  });

  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
