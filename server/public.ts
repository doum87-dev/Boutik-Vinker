import { existsSync, writeFileSync } from "node:fs";
import { PUBLIC_FILE, publicUrls } from "./publicUrls.ts";

/**
 * Sets the public addresses used in invitation links (no restart needed):
 *   npm run server:public -- https://adresse-app https://adresse-serveur
 * Without arguments, prints the current ones.
 */

const envFile = new URL("./.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const [app, server] = process.argv.slice(2);
if (app && server) {
  for (const url of [app, server]) if (!/^https?:\/\//i.test(url)) throw new Error(`Adresse invalide : ${url}`);
  writeFileSync(PUBLIC_FILE, JSON.stringify({ appUrl: app.replace(/\/+$/, ""), serverUrl: server.replace(/\/+$/, "") }, null, 2) + "\n");
}
const now = publicUrls();
console.log(`Application : ${now.appUrl || "(non définie)"}`);
console.log(`Serveur     : ${now.serverUrl || "(non défini)"}`);
