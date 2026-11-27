import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    target: "es2022",
    sourcemap: false,
    // Two pages: the app and the lab page (reader accuracy on the fictitious receipts).
    rolldownOptions: { input: { main: "index.html", laboratorio: "laboratorio.html" } },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
