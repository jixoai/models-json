import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vitest/config";
import { siteDataPlugin } from "./vite-site-data.ts";

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "site-v2-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "</head>",
        '    <meta http-equiv="Content-Security-Policy" content="' + CSP + '" />\n  </head>',
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), siteDataPlugin(), contentSecurityPolicy()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@oracle-pricing": fileURLToPath(new URL("../site/assets/lib/pricing.mjs", import.meta.url)),
      "@oracle-store": fileURLToPath(new URL("../site/assets/lib/store.mjs", import.meta.url)),
      "@oracle-data": fileURLToPath(new URL("../site/assets/lib/data.mjs", import.meta.url)),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    manifest: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
