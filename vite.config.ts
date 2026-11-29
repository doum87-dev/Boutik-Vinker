import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Build stamp (month-day hour-minute, UTC) shown on the entry screens to tell which version a phone runs.
const BUILD = new Date().toISOString().slice(5, 16).replace(/[-:T]/g, "");

export default defineConfig({
  base: "./",
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png"],
      manifest: {
        id: "./",
        name: "Boutik-Vinker",
        short_name: "Boutik",
        description: "Stock et ventes pour supérette, utilisable hors ligne.",
        lang: "fr",
        dir: "ltr",
        display: "standalone",
        orientation: "any",
        background_color: "#FFFFFF",
        theme_color: "#0AA5CA",
        start_url: "./",
        scope: "./",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,ico,webmanifest}"],
        navigateFallback: "index.html",
        // Same domain as the sync server: opening /admin must reach the console, not the app shell.
        navigateFallbackDenylist: [/^\/admin/],
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  server: {
    allowedHosts: [".devtunnels.ms", ".trycloudflare.com"],
  },
  preview: {
    allowedHosts: [".devtunnels.ms", ".trycloudflare.com"],
  },
});
