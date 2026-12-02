import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "server/**/*.test.ts"],
    setupFiles: ["fake-indexeddb/auto"],
    // The Postgres tests share one disposable database and empty its tables: one file at a time.
    fileParallelism: false,
  },
});
