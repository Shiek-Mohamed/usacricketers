import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { cacheWrap } from "@/lib/cache"

/**
 * GET /api/seo/redirects-lookup — compact, public list of all redirect
 * rules, returned as {fromPath, toUrl, status}[]. Consumed by the edge
 * middleware (src/middleware.ts) to apply redirects on every request.
 *
 * Public because redirect rules aren't secret (they're listed in robots.txt
 * anyway and the redirect target is visible in the HTTP response). Cached
 * in-process for 30 seconds so the middleware doesn't hit the DB on every
 * request.
 */
export async function GET() {
  const rules = await cacheWrap(
    "seo:redirects:list",
    async () => {
      const rows = await db.redirect.findMany({
        select: { fromPath: true, toUrl: true, status: true },
        orderBy: { createdAt: "desc" },
      })
      return rows.map((r) => ({
        fromPath: r.fromPath,
        toUrl: r.toUrl,
        status: r.status,
      }))
    },
    30_000,
  )

  const res = NextResponse.json(rules)
  res.headers.set("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60")
  return res
}
