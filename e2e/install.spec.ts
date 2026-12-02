import { expect, test } from "@playwright/test";

test("l'invitation à installer apparaît d'elle-même, « Plus tard » la repousse", async ({ page }) => {
  await page.addInitScript(() => {
    // The browser fires this by itself on Android/Chrome; here we simulate it once the page has loaded.
    window.addEventListener("load", () => {
      const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: () => Promise<void> };
      event.prompt = async () => undefined;
      window.dispatchEvent(event);
    });
  });
  await page.goto("/");
  const prompt = page.getByRole("dialog", { name: "Installer l'application" });
  await expect(prompt).toBeVisible({ timeout: 8000 });
  await expect(prompt.getByRole("button", { name: "Installer" })).toBeVisible();
  await prompt.getByRole("button", { name: "Plus tard" }).click();
  await expect(prompt).toBeHidden();
  await page.reload();
  await page.waitForTimeout(5000);
  await expect(prompt).toBeHidden();
});
