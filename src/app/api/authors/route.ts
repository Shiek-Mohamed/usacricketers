import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeAuthor } from "@/lib/serialize"
import { cacheWrap, cacheDelPrefix } from "@/lib/cache"
import { rateLimit } from "@/lib/rate-limit"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify } from "@/lib/taxonomy"
import { ci } from "@/lib/search"
import type { Prisma } from "@prisma/client"

/**
 * GET /api/authors — list authors.
 *
 * Query params:
 *   • withCounts=true — include article count per author (published only)
 *   • q — substring filter on name (case-insensitive)
 *   • limit — max results (default 100, max 500)
 *
 * Public + cached for 60s.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { limit: 120, windowMs: 60_000 })
  if (limited) return limited

  const { searchParams } = new URL(req.url)
  const withCounts = searchParams.get("withCounts") === "true"
  const q = searchParams.get("q")?.trim() || undefined
  const limit = Math.min(500, Math.max(1, Number(searchParams.get("limit") ?? 100) || 100))

  const cacheKey = `authors:list:q=${q ?? ""}:c=${withCounts ? 1 : 0}:l=${limit}`
  const authors = await cacheWrap(cacheKey, async () => {
    const where: Prisma.AuthorWhereInput = {}
    if (q) where.name = ci(q)
    if (!withCounts) {
      return db.author.findMany({
        where,
        orderBy: [{ name: "asc" }],
        take: limit,
      })
    }
    // With counts — load authors + a single groupBy for published-article
    // counts (Prisma's _count doesn't support relation filters).
    const [authorRows, counts] = await Promise.all([
      db.author.findMany({
        where,
        orderBy: [{ name: "asc" }],
        include: { _count: { select: { articles: true } } },
        take: limit,
      }),
      db.article.groupBy({
        by: ["authorId"],
        where: {
          published: true,
          publishedAt: { lte: new Date() },
          NOT: { authorId: null },
        },
        _count: { _all: true },
      }),
    ])
    const countMap = new Map(
      counts.map((c) => [c.authorId as string, c._count._all]),
    )
    return authorRows.map((a) => ({
      ...a,
      _count: { articles: countMap.get(a.id) ?? 0 },
    }))
  }, 60_000)

  const res = NextResponse.json(authors.map(serializeAuthor))
  res.headers.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300")
  return res
}

/**
 * POST /api/authors — create a new author. Admin-only.
 * Body: { name, slug?, bio?, avatarUrl?, role?, twitterHandle?, websiteUrl? }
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

  const existing = await db.author.findUnique({ where: { slug } })
  if (existing) {
    return NextResponse.json(
      { error: `Author with slug "${slug}" already exists` },
      { status: 409 },
    )
  }
  // Also check name collision (name is @unique).
  const existingByName = await db.author.findUnique({ where: { name } })
  if (existingByName) {
    return NextResponse.json(
      { error: `Author with name "${name}" already exists` },
      { status: 409 },
    )
  }

  const a = await db.author.create({
    data: {
      name,
      slug,
      bio: String(body.bio || ""),
      avatarUrl: body.avatarUrl || null,
      role: String(body.role || "Staff Writer"),
      twitterHandle: body.twitterHandle || null,
      websiteUrl: body.websiteUrl || null,
    },
  })
  cacheDelPrefix("authors:list:")
  return NextResponse.json(serializeAuthor(a), { status: 201 })
}
