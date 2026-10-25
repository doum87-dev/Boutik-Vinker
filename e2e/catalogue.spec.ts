import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

test("le gérant charge le catalogue de départ", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Nom de la supérette").fill("Supérette Test");
  await page.getByLabel("Votre nom").fill("Awa");
  await page.getByLabel("Code PIN").fill("1234");
  await page.getByLabel("Confirmer le code").fill("1234");
  await page.getByRole("button", { name: "Créer la boutique" }).click();
  await expect(page.getByRole("heading", { name: /, Awa/ })).toBeVisible();

  await page.getByRole("button", { name: "Charger le catalogue de départ" }).click();
  const dialog = page.getByRole("dialog", { name: "Charger le catalogue de départ" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Prix indicatifs/)).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: /Eau minérale Awa 1,5 L/ })).toBeChecked();
  await dialog.getByRole("checkbox", { name: /Allumettes/ }).uncheck();

  if (process.env.SHOTS) {
    await mkdir("docs/screenshots", { recursive: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: "docs/screenshots/catalogue-import.png" });
  }

  await dialog.getByRole("button", { name: /Importer/ }).click();
  await expect(page.getByRole("heading", { name: "Produits" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Eau minérale Awa 1,5 L" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Allumettes" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Riz parfumé" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Huile végétale" })).toBeVisible();
});
