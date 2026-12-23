import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:4000";
if (process.env.VERCEL && !process.env.API_URL) {
  throw new Error("Defina API_URL na Vercel com o endereço da API.");
}

const nextConfig: NextConfig = {
  // Cada servidor de desenvolvimento precisa da própria pasta. Ver scripts/dev-2.mjs.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  cacheComponents: true,
  partialPrefetching: true,
  // O navegador fala só com o domínio do front, então o cookie de sessão é próprio e não há CORS.
  rewrites: async () => [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
