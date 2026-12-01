import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("sauvegarder la boutique puis la reprendre sur un appareil neuf", async ({ browser }) => {
  const old = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await old.goto("/");
  await old.getByRole("button", { name: "Essayer avec un exemple" }).click();
  const revenue = old.getByRole("region", { name: "Chiffre d'affaires" });
  await expect(revenue).toBeVisible();
  const before = (await revenue.locator("strong").innerText()).replace(/\D/g, "");

  await test.step("sauvegarder depuis les réglages", async () => {
    await old.goto("/#/reglages");
    await expect(old.getByRole("note")).toContainText("Sans serveur");
    await expect(old.getByText("Dernière sauvegarde :")).toContainText("jamais");
    const download = old.waitForEvent("download");
    await old.getByRole("button", { name: "Sauvegarder maintenant" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^boutik-sauvegarde-superette-akwaba-\d{4}-\d{2}-\d{2}\.json$/);
    await file.saveAs("test-results/sauvegarde-e2e.json");
    await expect(old.getByText("Dernière sauvegarde :")).toContainText("aujourd'hui");
    const saved = JSON.parse(readFileSync("test-results/sauvegarde-e2e.json", "utf8")) as { format: string; shopName: string; operations: unknown[] };
    expect(saved).toMatchObject({ format: "boutik-vinker-backup", shopName: "Supérette Akwaba" });
    expect(saved.operations.length).toBeGreaterThan(30);
  });

  const fresh = await (await browser.newContext()).newPage();
  await test.step("sur l'appareil neuf : un fichier illisible est refusé sans rien changer", async () => {
    await fresh.goto("/");
    await fresh.getByLabel("Fichier de sauvegarde").setInputFiles({ name: "n-importe-quoi.json", mimeType: "application/json", buffer: Buffer.from("pas une sauvegarde") });
    await expect(fresh.getByRole("alert")).toContainText("sauvegarde");
    await expect(fresh.getByLabel("Nom de la boutique")).toBeVisible();
  });

  await test.step("la bonne sauvegarde montre son contenu, puis rétablit la boutique", async () => {
    await fresh.getByLabel("Fichier de sauvegarde").setInputFiles("test-results/sauvegarde-e2e.json");
    const group = fresh.getByRole("group", { name: "Contenu de la sauvegarde" });
    await expect(group).toContainText("Supérette Akwaba");
    await expect(group).toContainText("seront ajoutées");
    await group.getByRole("button", { name: "Restaurer" }).click();
    // La boutique existe : l'écran du code remplace l'écran de création.
    await fresh.getByRole("button", { name: /Awa Koné/ }).click();
    for (const digit of "482915") await fresh.locator(".pin-pad button", { hasText: new RegExp(`^${digit}$`) }).click();
    const restored = fresh.getByRole("region", { name: "Chiffre d'affaires" });
    await expect(restored).toBeVisible();
    expect((await restored.locator("strong").innerText()).replace(/\D/g, "")).toBe(before);
  });

  await test.step("restaurer le même fichier une seconde fois n'ajoute rien", async () => {
    await fresh.goto("/#/reglages");
    await fresh.getByLabel("Fichier de sauvegarde").setInputFiles("test-results/sauvegarde-e2e.json");
    const group = fresh.getByRole("group", { name: "Contenu de la sauvegarde" });
    await expect(group).toContainText("Cet appareil a déjà tout");
    await expect(group.getByRole("button", { name: "Restaurer" })).toBeDisabled();
  });
});

test("une semaine sans sauvegarde : le rappel apparaît, « plus tard » le repousse, sauvegarder le règle", async ({ page }) => {
  const eightDaysAgo = Date.now() - 8 * 86_400_000;
  await page.addInitScript((value) => {
    if (!localStorage.getItem("boutik-vinker-backup-first-seen")) localStorage.setItem("boutik-vinker-backup-first-seen", String(value));
  }, eightDaysAgo);
  await page.goto("/");
  await page.getByRole("button", { name: "Essayer avec un exemple" }).click();
  const banner = page.locator(".backup-banner");
  await expect(banner).toContainText("Pensez à sauvegarder");
  await expect(banner).toContainText("jamais");

  await banner.getByRole("button", { name: "Plus tard" }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("region", { name: "Chiffre d'affaires" })).toBeVisible();
  await expect(banner).toHaveCount(0); // repoussé d'un jour, même après rechargement

  await page.evaluate(() => localStorage.setItem("boutik-vinker-backup-snooze", "0"));
  await page.reload();
  await expect(banner).toContainText("Pensez à sauvegarder");
  const download = page.waitForEvent("download");
  await banner.getByRole("button", { name: "Sauvegarder maintenant" }).click();
  await download;
  await expect(banner).toHaveCount(0);
  await expect(page.getByText(/Sauvegarde téléchargée/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Chiffre d'affaires" })).toBeVisible();
  await expect(banner).toHaveCount(0); // sauvegardé : plus de rappel avant une semaine
});
