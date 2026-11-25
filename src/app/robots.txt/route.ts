import { db } from "@/lib/db"
import { buildSeoSettings, DEFAULT_SEO_SETTINGS, SEO_SETTING_KEYS } from "@/lib/seo"
import { headers } from "next/headers"

export const dynamic = "force-dynamic"

/**
 * /robots.txt — dynamically rendered from the SiteSetting `robotsTxtRaw`
 * key (managed in SEO Studio → Settings). Falls back to the default
 * robots.txt shipped in lib/seo.ts if no row exists.
 *
 * The `Sitemap:` line is rewritten to an absolute URL (https://<host>/sitemap.xml)
 * so it always points to the canonical sitemap regardless of how the editor
 * wrote it in the textarea (Google requires absolute URLs in robots.txt).
 */
export async function GET() {
  let raw = DEFAULT_SEO_SETTINGS.robotsTxtRaw
  try {
    const rows = await db.siteSetting.findMany({
      where: { key: { in: SEO_SETTING_KEYS as readonly string[] } },
    })
    const settings = buildSeoSettings(rows)
    if (settings.robotsTxtRaw) raw = settings.robotsTxtRaw
  } catch {
    // DB unavailable — use the default
  }

  // Resolve absolute base URL for the sitemap directive.
  let baseUrl = process.env.SITE_URL || process.env.NEXT_PUBLIC_BASE_URL || ""
  if (!baseUrl) {
    try {
      const h = await headers()
      const host = h.get("x-forwarded-host") || h.get("host")
      if (host) {
        const isLocal = host.includes("localhost") || host.includes("127.0.0.1")
        baseUrl = `${isLocal ? "http" : "https"}://${host}`
      }
    } catch {
      // headers() unavailable in this context — leave baseUrl empty
    }
  }

  // Find any Sitemap: line and ensure it's absolute. If the editor wrote
  // a relative path like "Sitemap: /sitemap.xml", prepend the base URL.
  // If they wrote an absolute URL, leave it alone. If no Sitemap: line
  // exists at all, append one pointing to /sitemap.xml.
  const lines = raw.split(/\r?\n/)
  let hasSitemapLine = false
  const out = lines.map((line) => {
    const m = line.match(/^sitemap:\s*(.+)$/i)
    if (!m) return line
    hasSitemapLine = true
    let url = m[1].trim()
    if (url.startsWith("/")) {
      url = baseUrl ? `${baseUrl}${url}` : url
    }
    return `Sitemap: ${url}`
  })
  if (!hasSitemapLine && baseUrl) {
    out.push("", `Sitemap: ${baseUrl}/sitemap.xml`)
  }

  const body = out.join("\n")
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  })
}
