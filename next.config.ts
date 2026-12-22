import type { NextConfig } from "next";

// Cabeçalhos de segurança aplicados a todas as rotas.
// A Content-Security-Policy ainda não é definida aqui: com nonce, ela exige renderização dinâmica,
// e a decisão será tomada junto com a autenticação (ver docs/arquitetura/ARQUITETURA_INICIAL.md).
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Enriquecimento das fichas (lib/modulos/taxonomia/conhecer.ts): lido do disco pela rota do perfil.
  outputFileTracingIncludes: {
    "/api/v1/especies/*": ["./lib/conteudo/enriquecimento/especies.json", "./lib/conteudo/enriquecimento/curadoria.json"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Busca e mapa passaram a ser uma só ferramenta, na página inicial. Os endereços antigos continuam valendo: os
  // parâmetros (?q=, ?especie=, ?municipio=…) seguem para o destino. Temporário (307) enquanto o piloto evolui.
  redirects() {
    return [
      { source: "/explorar", destination: "/", permanent: false },
      { source: "/mapa", destination: "/", permanent: false },
    ];
  },
};

export default nextConfig;
