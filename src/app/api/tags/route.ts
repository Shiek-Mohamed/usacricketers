import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeTag } from "@/lib/serialize"
import { cacheWrap, cacheDelPrefix } from "@/lib/cache"
import { rateLimit } from "@/lib/rate-limit"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify } from "@/lib/taxonomy"
import { ci } from "@/lib/search"
import type { Prisma } from "@prisma/client"

/**
 * GET /api/tags — list tags.
 *
 * Query params:
 *   • q — substring filter on name (case-insensitive)
 *   • withCounts=true — include article count per tag
 *   • limit — max results (default 100, max 500)
 *   • minCount — only return tags with at least N articles (only valid
 *     with withCounts=true)
 *
 * Public + cached for 60s.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { limit: 120, windowMs: 60_000 })
  if (limited) return limited

  const { searchParams } = new URL(req.url)
  const q = searchParams.get("q")?.trim() || undefined
  const withCounts = searchParams.get("withCounts") === "true"
  const limit = Math.min(500, Math.max(1, Number(searchParams.get("limit") ?? 100) || 100))
  const minCount = Math.max(0, Number(searchParams.get("minCount") ?? 0) || 0)

  const cacheKey = `tags:list:q=${q ?? ""}:c=${withCounts ? 1 : 0}:l=${limit}:m=${minCount}`
  const tags = await cacheWrap(cacheKey, async () => {
    const where: Prisma.TagWhereInput = {}
    if (q) where.name = ci(q)
    if (!withCounts) {
      return db.tag.findMany({
        where,
        orderBy: [{ name: "asc" }],
        take: limit,
      })
    }
    // With counts — load tags + a single groupBy for published-article counts.
    const [tagRows, counts] = await Promise.all([
      db.tag.findMany({
        where,
        orderBy: [{ name: "asc" }],
        include: { _count: { select: { articles: true } } },
        take: withCounts && minCount > 0 ? 500 : limit, // over-fetch when filtering by minCount
      }),
      db.articleTag.groupBy({
        by: ["tagId"],
        where: {
          article: {
            published: true,
            publishedAt: { lte: new Date() },
          },
        },
        _count: { _all: true },
      }),
    ])
    const countMap = new Map(counts.map((c) => [c.tagId, c._count._all]))
    return tagRows
      .map((t) => ({
        ...t,
        _count: { articles: countMap.get(t.id) ?? 0 },
      }))
      .filter((t) => (minCount > 0 ? (t._count.articles as number) >= minCount : true))
      .slice(0, limit)
  }, 60_000)

  const res = NextResponse.json(tags.map(serializeTag))
  res.headers.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300")
  return res
}

/**
 * POST /api/tags — create a new tag. Admin-only.
 * Body: { name, slug?, description? }
 */
export async function POST(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const name = String(body.name || "").trim()
  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 })
  }
  const slug = String(body.slug || slugify(name)).trim() || slugify(name)
  if (!slug) {
    return NextResponse.json({ error: "Could not derive slug" }, { status: 400 })
  }

  const existing = await db.tag.findUnique({ where: { slug } })
  if (existing) {
    return NextResponse.json(
      { error: `Tag with slug "${slug}" already exists` },
      { status: 409 },
    )
  }

  const t = await db.tag.create({
    data: {
      name,
      slug,
      description: String(body.description || ""),
    },
  })
  cacheDelPrefix("tags:list:")
  return NextResponse.json(serializeTag(t), { status: 201 })
}
