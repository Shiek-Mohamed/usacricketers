import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

/**
 * Edge middleware — applies DB-managed 301/302 redirects from the SEO
 * Studio Redirects tab to every inbound request before it hits the page
 * renderer.
 *
 * The redirect rules are loaded via a tiny internal API call
 * (/api/seo/redirects-lookup) so this stays as an Edge function (no direct
 * Prisma access — Prisma uses Node-only APIs). Rules are cached in-process
 * for 60 seconds via a module-level Map so we don't pay the lookup latency
 * on every request.
 */

interface RedirectRule {
  fromPath: string
  toUrl: string
  status: number
}

let cache: { at: number; rules: RedirectRule[] } | null = null
const TTL_MS = 60_000

async function loadRules(req: NextRequest): Promise<RedirectRule[]> {
  const now = Date.now()
  if (cache && now - cache.at < TTL_MS) return cache.rules

  // Use the request's own origin so the lookup always hits the same server
  // instance — no cross-origin call. The lookup endpoint is public + cached
  // (rules are not secret — they're listed in robots.txt anyway).
  const origin = req.nextUrl.origin
  try {
    const res = await fetch(`${origin}/api/seo/redirects-lookup`, {
      // No-cache so middleware always sees fresh rules within the TTL window
      // above. The lookup endpoint itself caches its DB response for 30s.
      cache: "no-store",
    })
    if (!res.ok) throw new Error(`lookup failed: ${res.status}`)
    const rules = (await res.json()) as RedirectRule[]
    cache = { at: now, rules }
    return rules
  } catch {
    // Network/origin issue — fall back to whatever cache we have, or empty.
    return cache?.rules ?? []
  }
}

export async function middleware(req: NextRequest) {
  // Only check redirects for navigations + crawlers — skip preflight, asset
  // requests, and Next internals. `req.nextUrl.pathname` excludes the query
  // string already.
  const path = req.nextUrl.pathname

  // Skip Next internals + asset paths — they should never be redirected.
  if (
    path.startsWith("/_next/") ||
    path.startsWith("/__next") ||
    path.startsWith("/favicon") ||
    path.includes(".")
  ) {
    return NextResponse.next()
  }

  // Normalize the incoming path the same way the API normalizes on write:
  // strip trailing slash (except for the bare root "/"), preserve case
  // (the matcher is case-insensitive so we lowercase both sides below).
  const normalized = path.replace(/\/+$/, "") || "/"

  const rules = await loadRules(req)
  if (rules.length === 0) return NextResponse.next()

  const lowerPath = normalized.toLowerCase()
  const match = rules.find((r) => r.fromPath.toLowerCase() === lowerPath)
  if (!match) return NextResponse.next()

  // Determine the destination URL — if it's a relative path, preserve the
  // current query string so deep-link params survive the redirect.
  const isAbsolute = /^https?:\/\//i.test(match.toUrl)
  const location = isAbsolute
    ? match.toUrl
    : match.toUrl + req.nextUrl.search

  return NextResponse.redirect(new URL(location, req.nextUrl.origin), {
    status: match.status,
    headers: {
      // Mirrored on the response so the audit log can attribute hits.
      "X-Redirect-From": path,
      "X-Redirect-Rule": match.fromPath,
    },
  })
}

export const config = {
  // Run on everything except API routes (handled separately), Next internals,
  // and static asset files. The bare root + /news/* + /matches/* etc. are the
  // paths where historical URLs would be redirected from.
  matcher: ["/((?!api/|_next/|_static/|_vercel|favicon\\.ico|.*\\..*).*)"],
}
