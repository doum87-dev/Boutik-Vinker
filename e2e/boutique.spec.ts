import { expect, test, type Page } from "@playwright/test";

test("parcours stock, vente et tableau de bord", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Nom de la boutique").fill("Supérette Test");
  await page.getByLabel("Votre nom").fill("Awa");
  await page.getByLabel("Code PIN").fill("258014");
  await page.getByLabel("Confirmer le code").fill("258014");
  await page.getByRole("button", { name: "Créer la boutique" }).click();
  await expect(page.getByRole("heading", { name: /, Awa/ })).toBeVisible();

  await test.step("ajouter un produit", async () => {
    await page.getByRole("link", { name: "Produits" }).click();
    await page.getByRole("link", { name: "Nouveau produit" }).click();
    await page.getByLabel("Nom", { exact: true }).fill("Eau Awa");
    await page.getByLabel("Catégorie", { exact: true }).selectOption("Boissons");
    await page.getByLabel("Unité de base").fill("bouteille");
    await page.getByLabel("Prix de vente").fill("500");
    await page.getByLabel("Seuil d'alerte").fill("2");
    await page.getByRole("button", { name: "Enregistrer le produit" }).click();
    await expect(page.getByRole("heading", { name: "Eau Awa" })).toBeVisible();
  });

  await test.step("réapprovisionner", async () => {
    await page.getByRole("link", { name: "Stock" }).click();
    await page.getByRole("button", { name: "Nouvelle entrée" }).click();
    await page.getByLabel("Produit 1").selectOption({ label: "Eau Awa" });
    await page.getByLabel("Fournisseur").fill("Marché de Marcory");
    await page.getByLabel("Quantité 1").fill("5");
    await page.getByLabel("Prix d'achat 1").fill("300");
    await page.getByRole("button", { name: "Enregistrer l'entrée" }).click();
    await page.getByRole("tab", { name: "Entrées" }).click();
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
    await expect(page.getByRole("region", { name: "Bénéfice", exact: true })).toContainText("400");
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
  await page.getByLabel("Nom de la boutique").fill(storeName);
  await page.getByLabel("Votre nom").fill("Awa");
  await page.getByLabel("Code PIN").fill("258014");
  await page.getByLabel("Confirmer le code").fill("258014");
  await page.getByRole("button", { name: "Créer la boutique" }).click();
  await expect(page.getByRole("heading", { name: /, Awa/ })).toBeVisible();
}

test("le gérant annule une vente et accorde une remise", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Essayer avec un exemple" }).click();
  const revenue = page.getByRole("region", { name: "Chiffre d'affaires" });
  await expect(revenue).toBeVisible();
  const amount = async () => Number((await revenue.locator("strong").innerText()).replace(/\D/g, ""));
  const before = await amount();

  await test.step("annuler le dernier ticket, avec un motif obligatoire", async () => {
    const firstTicket = page.locator("article.ticket-row").first();
    const price = Number((await firstTicket.locator(".ticket-amount").innerText()).replace(/\D/g, ""));
    await firstTicket.getByRole("button", { name: "Annuler", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Annuler cette vente" });
    await expect(dialog.getByRole("button", { name: "Annuler la vente" })).toBeDisabled();
    await dialog.getByLabel("Motif de l'annulation").fill("Erreur de saisie");
    await dialog.getByRole("button", { name: "Annuler la vente" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Annulée", { exact: true }).first()).toBeVisible();
    await expect.poll(amount).toBe(before - price);
    await expect(page.getByLabel("Remises et annulations").getByText("Ventes annulées")).toBeVisible();
  });

  await test.step("accorder une remise avec motif, le reçu la montre", async () => {
    await page.getByRole("link", { name: "Vente", exact: true }).click();
    await page.getByRole("button", { name: "Ajouter Savon Azur" }).click();
    await page.getByText("Remise sur le ticket (gérant)").click();
    await page.getByLabel("Montant de la remise").fill("100");
    await expect(page.getByRole("alert")).toContainText("motif");
    await expect(page.getByRole("button", { name: /Encaisser/ })).toBeDisabled();
    await page.getByLabel("Motif de la remise").fill("Client fidèle");
    await expect(page.getByRole("button", { name: /Encaisser/ })).toBeEnabled();
    await page.getByRole("button", { name: /Encaisser/ }).click();
    await expect(page.getByRole("dialog", { name: "Vente enregistrée" })).toBeVisible();
    await page.getByRole("button", { name: "Voir le reçu" }).click();
    const receipt = page.getByRole("dialog", { name: "Reçu" });
    await expect(receipt).toContainText("Remise (Client fidèle)");
    await expect(receipt).toContainText("150");
    await page.getByRole("button", { name: "Fermer" }).click();
  });

  await test.step("l'historique garde la vente annulée, marquée et non comptée", async () => {
    await page.goto("/#/ventes");
    await expect(page.getByRole("heading", { name: "Historique des ventes" })).toBeVisible();
    await expect(page.getByText(/annulée.*non comptée/).first()).toBeVisible();
    await expect(page.getByText("Annulée par Awa Koné").first()).toBeVisible();
    await expect(page.getByText(/Remise de .*100.* · Client fidèle/).first()).toBeVisible();
  });
});

test("les codes ont 6 chiffres et le blocage après des erreurs survit au rechargement", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Nom de la boutique").fill("Supérette Codes");
  await page.getByLabel("Votre nom").fill("Awa");
  await page.getByLabel("Code PIN").fill("123456");
  await page.getByLabel("Confirmer le code").fill("123456");
  await page.getByRole("button", { name: "Créer la boutique" }).click();
  await expect(page.getByRole("alert")).toContainText("trop simple");
  await page.getByLabel("Code PIN").fill("258014");
  await page.getByLabel("Confirmer le code").fill("258014");
  await page.getByRole("button", { name: "Créer la boutique" }).click();
  await expect(page.getByRole("heading", { name: /, Awa/ })).toBeVisible();

  const press = async (code: string) => {
    for (const digit of code) await page.locator(".pin-pad button", { hasText: new RegExp(`^${digit}$`) }).click();
  };
  // Le code est vérifié par un calcul lent (PBKDF2) pendant lequel le clavier ignore les touches : on attend le verdict.
  const pressWrong = async (code: string) => {
    await press(code);
    await expect(page.locator(".pin-dots i.on")).toHaveCount(0);
  };
  await page.getByRole("button", { name: "Verrouiller" }).first().click();
  await expect(page.locator(".pin-dots i")).toHaveCount(6);

  await test.step("trois mauvais codes verrouillent l'écran", async () => {
    await pressWrong("999999");
    await expect(page.getByRole("alert")).toContainText("Code incorrect");
    await pressWrong("888888");
    await pressWrong("777777");
    await expect(page.getByRole("alert")).toContainText("Patientez");
    // On fige l'horloge : sur une machine chargée, 5 s réelles pourraient s'écouler avant le rechargement.
    await page.clock.install({ time: new Date() });
    await page.clock.pauseAt(new Date(Date.now() + 1000));
  });

  await test.step("recharger la page ne remet pas le compteur à zéro", async () => {
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("Patientez");
    await press("258014"); // le bon code est refusé tant que l'écran est verrouillé
    await expect(page.getByRole("alert")).toContainText("Patientez");
    await expect(page.getByRole("heading", { name: /, Awa/ })).toHaveCount(0);
  });

  await test.step("une fois l'attente passée, le bon code ouvre et remet le compteur à zéro", async () => {
    await page.clock.fastForward(6000);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await press("258014");
    await expect(page.getByRole("heading", { name: /, Awa/ })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("boutik-vinker-pin-lock"))).toBeNull();
  });
});

test("le gérant enregistre une dépense, un prêt, et le bénéfice net suit", async ({ page }) => {
  await onboard(page, "Supérette Dépenses");
  await page.goto("/#/depenses");
  await expect(page.getByRole("heading", { name: "Dépenses et fonds" })).toBeVisible();

  await test.step("une dépense en espèces", async () => {
    await page.getByRole("button", { name: "+ Dépense" }).click();
    await page.getByLabel("Montant (FCFA)").fill("15000");
    await page.getByLabel("Catégorie", { exact: true }).selectOption("Salaires");
    await page.getByLabel("Description").fill("Salaire d'Awa");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(page.getByRole("region", { name: "Résumé" })).toContainText("15 000");
    await expect(page.getByRole("region", { name: "Journal" })).toContainText("Salaires · Salaire d'Awa");
  });

  await test.step("un prêt reçu, puis une échéance", async () => {
    await page.getByRole("button", { name: "+ Prêt reçu" }).click();
    await page.getByLabel("Montant (FCFA)").fill("100000");
    await page.getByLabel("Prêteur").fill("Tonton Moussa");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await page.getByRole("button", { name: /Rembourser · reste/ }).click();
    await page.getByLabel("Montant (FCFA)").fill("30000");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(page.getByRole("region", { name: "Résumé" })).toContainText("70 000");
  });

  await test.step("annuler exige un motif", async () => {
    await page.getByRole("region", { name: "Journal" }).locator("article").filter({ hasText: "Salaires" }).getByRole("button", { name: "Annuler" }).click();
    const dialog = page.getByRole("dialog", { name: "Annuler cette ligne" });
    await expect(dialog.getByRole("button", { name: "Annuler la ligne" })).toBeDisabled();
    await dialog.getByLabel("Motif de l'annulation").fill("Erreur de saisie");
    await dialog.getByRole("button", { name: "Annuler la ligne" }).click();
    await expect(page.getByRole("region", { name: "Résumé" })).toContainText("Dépenses0");
  });

  await test.step("le pointage tient compte des mouvements de la journée", async () => {
    await page.getByRole("button", { name: "+ Dépense" }).click();
    await page.getByLabel("Montant (FCFA)").fill("2500");
    await page.getByLabel("Description").fill("Transport");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await page.goto("/#/pointage");
    await expect(page.getByText("Espèces").first()).toBeVisible();
    await expect(page.getByText(/Dépenses|dépenses/).first()).toBeVisible();
  });

  await test.step("le bénéfice net est sur l'accueil", async () => {
    await page.goto("/#/");
    await expect(page.getByRole("region", { name: "Bénéfice net" })).toContainText("2 500");
  });
});
