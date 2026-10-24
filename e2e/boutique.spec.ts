import { expect, test, type Page } from "@playwright/test";

test("parcours stock, vente et tableau de bord", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Nom de la supérette").fill("Supérette Test");
  await page.getByLabel("Votre nom").fill("Awa");
  await page.getByLabel("Code PIN").fill("1234");
  await page.getByLabel("Confirmer le code").fill("1234");
  await page.getByRole("button", { name: "Créer la boutique" }).click();
  await expect(page.getByRole("heading", { name: /, Awa/ })).toBeVisible();

  await test.step("ajouter un produit", async () => {
    await page.getByRole("link", { name: "Produits" }).click();
    await page.getByRole("link", { name: "Nouveau produit" }).click();
    await page.getByLabel("Nom").fill("Eau Awa");
    await page.getByLabel("Catégorie").selectOption("Boissons");
    await page.getByLabel("Unité de base").fill("bouteille");
    await page.getByLabel("Prix de vente").fill("500");
    await page.getByLabel("Seuil d'alerte").fill("2");
    await page.getByRole("button", { name: "Enregistrer le produit" }).click();
    await expect(page.getByRole("heading", { name: "Eau Awa" })).toBeVisible();
  });

  await test.step("réapprovisionner", async () => {
    await page.getByRole("link", { name: "Stock" }).click();
    await page.getByRole("button", { name: "Nouvelle entrée" }).click();
    await page.getByLabel("Produit").selectOption({ label: "Eau Awa" });
    await page.getByLabel("Fournisseur").fill("Marché de Marcory");
    await page.getByLabel("Quantité").fill("5");
    await page.getByLabel("Prix d'achat unitaire").fill("300");
    await page.getByRole("button", { name: "Enregistrer l'entrée" }).click();
    await expect(page.getByText("Marché de Marcory")).toBeVisible();
    await expect(page.getByText(/Stock après entrée/)).toHaveCount(0);
  });

  await test.step("vendre via la liste", async () => {
    await page.getByRole("link", { name: "Vente" }).click();
    await page.getByRole("searchbox", { name: "Rechercher un produit" }).fill("Eau");
    await page.getByRole("button", { name: "Ajouter Eau Awa" }).click();
    await page.getByRole("spinbutton", { name: "Quantité de Eau Awa" }).fill("2");
    await page.getByRole("button", { name: /Encaisser/ }).click();
    await expect(page.getByRole("dialog", { name: "Vente enregistrée" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Vente enregistrée" })).toContainText("1 000");
    await page.getByRole("button", { name: "Nouvelle vente" }).click();
  });

  await test.step("bloquer une vente au-delà du stock", async () => {
    await page.getByRole("button", { name: "Ajouter Eau Awa" }).click();
    await page.getByRole("spinbutton", { name: "Quantité de Eau Awa" }).fill("10");
    await expect(page.getByRole("alert")).toContainText("Stock insuffisant");
    await expect(page.getByRole("button", { name: /Encaisser/ })).toBeDisabled();
  });

  await test.step("totaux du tableau de bord", async () => {
    await page.getByRole("link", { name: "Accueil" }).click();
    await expect(page.getByRole("region", { name: "Chiffre d'affaires" })).toContainText("1 000");
    await expect(page.getByRole("region", { name: "Bénéfice" })).toContainText("400");
    await expect(page.getByRole("region", { name: "Encaissements" })).toContainText("Espèces");
    await expect(page.getByRole("region", { name: "Encaissements" })).toContainText("1 000");
  });
});

test("manifest installable et ouverture hors ligne", async ({ page, context, request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  const body = (await manifest.json()) as { name: string; display: string; lang: string };
  expect(body.name).toBe("Boutik-Vinker");
  expect(body.display).toBe("standalone");
  expect(body.lang).toBe("fr");
  expect((await request.get("/sw.js")).ok()).toBeTruthy();

  await onboard(page, "Supérette Hors ligne");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Supérette Hors ligne", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Vente" })).toBeVisible();
});

async function onboard(page: Page, storeName: string) {
  await page.goto("/");
  await page.getByLabel("Nom de la supérette").fill(storeName);
  await page.getByLabel("Votre nom").fill("Awa");
  await page.getByLabel("Code PIN").fill("1234");
  await page.getByLabel("Confirmer le code").fill("1234");
  await page.getByRole("button", { name: "Créer la boutique" }).click();
  await expect(page.getByRole("heading", { name: /, Awa/ })).toBeVisible();
}
