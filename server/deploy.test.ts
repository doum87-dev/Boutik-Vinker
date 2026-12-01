import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { publicUrls } from "./publicUrls.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/**
 * Guards for the deployment files. Docker is not needed: these catch the mistakes that would
 * only show up on the server (a route Caddy forgets to forward, a variable missing from the template).
 */
describe("fichiers de déploiement", () => {
  test("Caddy renvoie au serveur chacun des chemins que le serveur écoute", () => {
    const source = read("server/index.ts");
    const list = source.match(/\["\/enroll"[^\]]*\]/)?.[0];
    expect(list, "la liste des chemins POST de server/index.ts a changé de forme").toBeTruthy();
    const serverPaths = [...(list as string).matchAll(/"(\/[a-z]+)"/g)].map((match) => match[1]);
    expect(serverPaths).toEqual(expect.arrayContaining(["/enroll", "/sync", "/invite", "/devices", "/admin"]));

    const matcher = read("deploy/Caddyfile").match(/@api path ([^\n]+)/)?.[1] ?? "";
    for (const path of serverPaths) expect(matcher.split(/\s+/), `Caddy ne renvoie pas ${path} au serveur`).toContain(path);
  });

  test("le service worker de l'application ne masque pas la console /admin", () => {
    expect(read("vite.config.ts")).toMatch(/navigateFallbackDenylist:\s*\[\/\^\\\/admin\/\]/);
  });

  test("la politique de sécurité de l'application n'autorise que ses propres scripts", () => {
    const policy = read("deploy/Caddyfile").match(/header Content-Security-Policy "([^"]+)"/)?.[1] ?? "";
    expect(policy, "Content-Security-Policy absente du Caddyfile").not.toBe("");
    const directives = Object.fromEntries(policy.split("; ").map((part) => [part.split(" ")[0], part.split(" ").slice(1)]));
    expect(directives["default-src"]).toEqual(["'self'"]);
    expect(directives["script-src"]).toEqual(["'self'"]); // ni 'unsafe-inline' ni 'unsafe-eval' ni domaine tiers
    expect(directives["connect-src"]).toEqual(["'self'"]);
    expect(directives["object-src"]).toEqual(["'none'"]);
    expect(directives["frame-ancestors"]).toEqual(["'none'"]);
    expect(directives["base-uri"]).toEqual(["'self'"]);
    expect(policy).not.toMatch(/unsafe-eval|\*|https?:/);
  });

  test("la page d'accueil n'a aucun script écrit dans la page ni ressource d'un autre site (la politique les bloquerait)", () => {
    const html = read("index.html");
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>\s*\S/);
    expect(html).not.toMatch(/\son[a-z]+\s*=\s*["']/i);
    expect(html).not.toMatch(/(?:src|href)=["']https?:/i);
  });

  test("toutes les variables du compose figurent dans le modèle .env.example", () => {
    const compose = read("deploy/docker-compose.yml");
    const names = new Set([...compose.matchAll(/\$\{([A-Z_]+)[:}-]/g)].map((match) => match[1]));
    const template = read("deploy/.env.example");
    expect(names.size).toBeGreaterThan(5);
    for (const name of names) expect(template, `${name} manque dans deploy/.env.example`).toMatch(new RegExp(`^${name}=`, "m"));
  });

  test("les secrets sont obligatoires et la base n'est pas publiée", () => {
    const compose = read("deploy/docker-compose.yml");
    expect(compose).toContain("DB_PASSWORD:?");
    expect(compose).toContain("ADMIN_KEY:?");
    expect(compose).toContain("DOMAIN:?");
    // Seul Caddy publie des ports (80 et 443) : jamais la base ni le serveur.
    const ports = [...compose.matchAll(/^\s*-\s*"(\d+):(\d+)(?:\/udp)?"\s*$/gm)].map((match) => match[1]);
    expect(ports.sort()).toEqual(["443", "443", "80"]);
  });

  test("les images utilisent les dossiers et variables que le serveur attend", () => {
    const image = read("deploy/Dockerfile.server");
    expect(image).toContain("BACKUP_DIR=/backups");
    expect(image).toContain("PUBLIC_FILE=/data/public.json");
    expect(image).toContain("postgresql-client-18"); // même version que la base, pour pg_dump
    expect(image).toContain("USER node");
    expect(read("deploy/docker-compose.yml")).toContain("postgres:18");
    expect(read("deploy/Dockerfile.web")).toContain("npm run build");
  });

  test("la politique S3 est un JSON valide limité aux sauvegardes", () => {
    const policy = JSON.parse(read("deploy/aws-s3-policy.json")) as { Statement: Array<{ Action: string[]; Resource: string }> };
    const actions = policy.Statement.flatMap((statement) => statement.Action);
    expect(actions.sort()).toEqual(["s3:GetObject", "s3:ListBucket", "s3:PutObject"]);
    expect(actions.some((action) => action.includes("Delete") || action === "s3:*")).toBe(false);
  });

  test("les secrets ne sont pas dans les fichiers de déploiement versionnés", () => {
    const template = read("deploy/.env.example");
    for (const secret of ["DB_PASSWORD", "ADMIN_KEY", "CALLMEBOT_APIKEY", "ALERT_WEBHOOK_TOKEN"]) {
      expect(template).toMatch(new RegExp(`^${secret}=$`, "m"));
    }
  });
});

describe("adresses publiques sur un volume", () => {
  const saved = { file: process.env.PUBLIC_FILE, app: process.env.APP_URL, server: process.env.PUBLIC_SERVER_URL };
  afterEach(() => {
    for (const [key, value] of [["PUBLIC_FILE", saved.file], ["APP_URL", saved.app], ["PUBLIC_SERVER_URL", saved.server]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("PUBLIC_FILE désigne le fichier lu, et il prime sur les variables d'environnement", () => {
    const dir = mkdtempSync(join(tmpdir(), "boutik-"));
    const file = join(dir, "public.json");
    process.env.PUBLIC_FILE = file;
    process.env.APP_URL = "https://depuis-env.exemple.com/";
    process.env.PUBLIC_SERVER_URL = "https://depuis-env.exemple.com";
    expect(publicUrls()).toEqual({ appUrl: "https://depuis-env.exemple.com", serverUrl: "https://depuis-env.exemple.com" });
    writeFileSync(file, JSON.stringify({ appUrl: "https://app.exemple.com/", serverUrl: "https://sync.exemple.com" }));
    expect(publicUrls()).toEqual({ appUrl: "https://app.exemple.com", serverUrl: "https://sync.exemple.com" });
  });

  test("un fichier illisible retombe sur l'environnement au lieu de planter", () => {
    const dir = mkdtempSync(join(tmpdir(), "boutik-"));
    const file = join(dir, "public.json");
    writeFileSync(file, "{ pas du json");
    process.env.PUBLIC_FILE = file;
    process.env.APP_URL = "https://repli.exemple.com";
    delete process.env.PUBLIC_SERVER_URL;
    expect(publicUrls()).toEqual({ appUrl: "https://repli.exemple.com", serverUrl: "" });
  });
});
