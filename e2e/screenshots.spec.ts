import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

test("captures du tableau de bord et de la vente", async ({ page }) => {
  test.skip(!process.env.SHOTS, "Définir SHOTS=1 pour écrire les captures.");
  await mkdir("docs/screenshots", { recursive: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Essayer avec un exemple" }).click();
  await expect(page.getByRole("region", { name: "Chiffre d'affaires" })).toBeVisible();
  await expect(page.getByText("Sel iodé")).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: "docs/screenshots/dashboard-desktop.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "docs/screenshots/dashboard-mobile.png" });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Vente" }).click();
  await page.getByRole("button", { name: "Ajouter Sel iodé" }).click();
  await expect(page.getByRole("spinbutton", { name: "Quantité de Sel iodé" })).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/vente-desktop.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Fermer" }).click();
  await expect(page.getByRole("button", { name: /Panier/ })).toBeVisible();
  await page.screenshot({ path: "docs/screenshots/vente-mobile.png" });
});
