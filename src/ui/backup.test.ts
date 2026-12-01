import { describe, expect, test } from "vitest";
import { buildBackup } from "../domain/backup";
import { type BackupDeps, outcomeMessage, performBackup } from "./backup";

function fakes(options: { folder?: string | null; write?: "written" | "needs-permission" | "failed" } = {}) {
  const calls: string[] = [];
  const deps: BackupDeps = {
    build: async () => buildBackup([{ id: "a", type: "sale.create", payload: { id: "s" }, createdAt: "2026-10-01T08:00:00.000Z", deviceId: "d" }], "Supérette Test", new Date("2026-11-03T10:00:00Z")),
    savedFolder: async () => options.folder ?? null,
    writeToFolder: async (fileName, _text, interactive) => {
      calls.push(`folder:${fileName}:${interactive ? "click" : "silent"}`);
      return options.write ?? "written";
    },
    download: (fileName) => calls.push(`download:${fileName}`),
    mark: () => calls.push("mark"),
  };
  return { deps, calls };
}

describe("décision de sauvegarde", () => {
  test("avec un dossier autorisé, la sauvegarde s'écrit sans clic, et compte comme faite", async () => {
    const { deps, calls } = fakes({ folder: "Drive" });
    const outcome = await performBackup(deps, false);
    expect(outcome).toMatchObject({ kind: "folder", folder: "Drive", operations: 1 });
    expect(calls).toEqual(["folder:boutik-sauvegarde-superette-test-2026-11-03.json:silent", "mark"]);
  });

  test("sans clic et sans dossier utilisable, rien n'est téléchargé : le bandeau demande un clic", async () => {
    for (const config of [{ folder: null }, { folder: "Drive", write: "needs-permission" as const }, { folder: "Drive", write: "failed" as const }]) {
      const { deps, calls } = fakes(config);
      expect((await performBackup(deps, false)).kind).toBe("needs-click");
      expect(calls).not.toContain("mark");
      expect(calls.some((call) => call.startsWith("download"))).toBe(false);
    }
  });

  test("avec un clic et sans dossier, c'est un téléchargement", async () => {
    const { deps, calls } = fakes();
    expect(await performBackup(deps, true)).toMatchObject({ kind: "download", operations: 1 });
    expect(calls).toEqual(["download:boutik-sauvegarde-superette-test-2026-11-03.json", "mark"]);
  });

  test("avec un clic, un dossier refusé ou disparu se replie sur le téléchargement", async () => {
    const { deps, calls } = fakes({ folder: "Drive", write: "failed" });
    expect((await performBackup(deps, true)).kind).toBe("download");
    expect(calls).toEqual(["folder:boutik-sauvegarde-superette-test-2026-11-03.json:click", "download:boutik-sauvegarde-superette-test-2026-11-03.json", "mark"]);
  });

  test("une sauvegarde qui n'a atteint aucun fichier ne compte jamais comme faite", async () => {
    const { deps, calls } = fakes({ folder: "Drive", write: "needs-permission" });
    await performBackup(deps, false);
    expect(calls.filter((call) => call === "mark")).toHaveLength(0);
  });

  test("les messages disent où est le fichier", () => {
    expect(outcomeMessage({ kind: "folder", folder: "Drive", fileName: "f.json", operations: 3 })).toMatch(/Drive/);
    expect(outcomeMessage({ kind: "download", fileName: "f.json", operations: 3 })).toMatch(/ailleurs que sur cet appareil/);
  });
});
