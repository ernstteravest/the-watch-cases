import type { NextConfig } from "next";
import { storagePattern } from "./src/lib/content/media-url";

/** Photos uploaded in /beheer: only from this project's own public website bucket. */
const uploads = storagePattern(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL);

/**
 * Security headers for every page.
 * - CSP is deliberately limited to rules that can't break the site
 *   (no framing, no plugins, forms only to this site); a full script
 *   policy with nonces can follow once third-party scripts are known.
 * - HSTS: browsers only use HTTPS for this domain (Vercel serves HTTPS).
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: uploads ? [uploads] : [],
  },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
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
