import type { MetadataRoute } from "next";
import { site } from "@/lib/config/site";

// Tudo indexável; o sitemap lista só as páginas públicas existentes (lib/config/site.ts).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${site.url}/sitemap.xml`,
  };
}
