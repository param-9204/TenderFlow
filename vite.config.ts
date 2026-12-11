/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Listen on all interfaces so the app is reachable from the LAN (e.g. http://192.168.4.16:5173).
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: ["radiated-unsettled-credible.ngrok-free.dev"],
  },
  preview: { host: true, port: 4173 },
  build: {
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks: app deploys don't invalidate cached libraries.
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: "supabase",
              test: /node_modules[\\/]@supabase[\\/]/,
              priority: 20,
            },
            {
              name: "ui",
              test: /node_modules[\\/](@radix-ui|lucide-react|sonner|@tanstack)[\\/]/,
              priority: 10,
            },
            // File-viewer libraries stay out of the shared vendor chunk: they load only when the viewer opens.
            { name: "vendor", test: /node_modules[\\/](?!(xlsx|docx-preview|jszip)[\\/])/, priority: 0 },
          ],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    // Pure helpers shared by the edge functions are tested here too.
    include: ["src/**/*.test.{ts,tsx}", "supabase/functions/_shared/**/*.test.ts"],
  },
});
