import { describe, expect, test } from "vitest";
import { backupAlerts, backupName, backupsToDelete } from "./backup.ts";

describe("sauvegardes", () => {
  test("le nom contient la date et l'heure UTC, et se trie comme le temps", () => {
    expect(backupName(new Date("2026-11-29T02:15:07Z"))).toBe("boutik-20261129-021507.dump");
    expect(backupName(new Date("2026-12-01T00:00:00Z")) > backupName(new Date("2026-11-30T23:59:59Z"))).toBe(true);
  });

  test("seules les plus anciennes au-delà du nombre gardé sont supprimées", () => {
    const names = ["boutik-20261127-020000.dump", "boutik-20261129-020000.dump", "boutik-20261128-020000.dump", "notes.txt", "boutik-20261126-020000.dump"];
    expect(backupsToDelete(names, 2)).toEqual(["boutik-20261126-020000.dump", "boutik-20261127-020000.dump"]);
    expect(backupsToDelete(names, 10)).toEqual([]);
  });

  test("ne touche jamais aux fichiers qui ne sont pas des sauvegardes", () => {
    expect(backupsToDelete(["notes.txt", "photo.jpg"], 1)).toEqual([]);
  });

  test("alerte s'il n'y a aucune sauvegarde ou si la dernière est trop ancienne", () => {
    const now = new Date("2026-11-29T12:00:00Z").getTime();
    expect(backupAlerts(null, null, now).map((a) => a.text)).toEqual(["Aucune sauvegarde de la base n'existe encore."]);
    expect(backupAlerts("2026-11-28T08:00:00Z", null, now)[0].text).toBe("Aucune sauvegarde depuis 28 heures.");
    expect(backupAlerts("2026-11-29T02:00:00Z", null, now)).toEqual([]);
  });

  test("signale un échec de la dernière sauvegarde", () => {
    const now = new Date("2026-11-29T12:00:00Z").getTime();
    const alerts = backupAlerts("2026-11-29T02:00:00Z", "pg_dump est introuvable", now);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].text).toContain("pg_dump est introuvable");
  });
});
