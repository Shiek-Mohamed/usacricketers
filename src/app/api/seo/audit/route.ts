import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { buildAuditRow } from "@/lib/seo"
import { rateLimit } from "@/lib/rate-limit"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import type { SeoAuditSummary } from "@/lib/types"

/**
 * GET /api/seo/audit — site-wide SEO audit. Returns:
 *   • summary: aggregate counts (total articles, missing titles, missing
 *     descriptions, etc.) + score histogram for the dashboard header.
 *   • recentRows: 10 most recently updated articles with their audit row.
 *   • worstRows: 10 lowest-scoring articles (the "fix these first" list).
 *
 * Admin-only. Rate-limited. Not cached — the audit always reflects the
 * current DB state so editors can see their changes immediately.
 */
export async function GET(req: NextRequest) {
  // Public rate-limit applies even to admin endpoints to mitigate brute
  // force on the session cookie.
  const limited = rateLimit(req, { limit: 30, windowMs: 60_000 })
  if (limited) return limited

  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  // Pull all articles — for a cricket CMS the count is in the hundreds,
  // not tens of thousands, so a single query is fine and lets us compute
  // the histogram + worst rows in memory.
  const articles = await db.article.findMany({
    orderBy: { updatedAt: "desc" },
    take: 1000,
  })

  const rows = articles.map(buildAuditRow)

  const summary: SeoAuditSummary = {
    totalArticles: rows.length,
    publishedArticles: rows.filter((r) => r.published).length,
    draftArticles: rows.filter((r) => !r.published).length,
    noindexArticles: rows.filter((r) => r.issues.noindex).length,
    missingTitle: rows.filter((r) => r.issues.missingTitle).length,
    missingDescription: rows.filter((r) => r.issues.missingDescription).length,
    missingImage: rows.filter((r) => r.issues.missingImage).length,
    missingFocusKeyword: rows.filter((r) => r.issues.missingFocusKeyword).length,
    missingInternalLinks: rows.filter((r) => r.issues.noInternalLinks).length,
    avgScore: rows.length === 0
      ? 0
      : Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length),
    scoreBuckets: [
      rows.filter((r) => r.score <= 20).length,
      rows.filter((r) => r.score > 20 && r.score <= 40).length,
      rows.filter((r) => r.score > 40 && r.score <= 60).length,
      rows.filter((r) => r.score > 60 && r.score <= 80).length,
      rows.filter((r) => r.score > 80).length,
    ],
    recentRows: rows.slice(0, 10),
    worstRows: [...rows].sort((a, b) => a.score - b.score).slice(0, 10),
  }

  return NextResponse.json({ summary, rows })
}
