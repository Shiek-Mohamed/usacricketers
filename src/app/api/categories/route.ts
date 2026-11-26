import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeCategory } from "@/lib/serialize"
import { cacheWrap, cacheDelPrefix } from "@/lib/cache"
import { rateLimit } from "@/lib/rate-limit"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify } from "@/lib/taxonomy"

/**
 * GET /api/categories — list all categories, sorted by `order` then name.
 * Public + cached for 60s. Accepts `?withCounts=true` to include the
 * article count per category (slightly more expensive — joins + group-by).
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { limit: 120, windowMs: 60_000 })
  if (limited) return limited

  const { searchParams } = new URL(req.url)
  const withCounts = searchParams.get("withCounts") === "true"

  const categories = await cacheWrap("categories:list:" + (withCounts ? "c" : "n"), async () => {
    // Prisma's _count doesn't support relation filters (where inside _count),
    // so when withCounts=true we load the categories then issue a single
    // groupBy query to get the published-article count per category.
    if (!withCounts) {
      return db.category.findMany({
        orderBy: [{ order: "asc" }, { name: "asc" }],
      })
    }
    const [cats, counts] = await Promise.all([
      db.category.findMany({
        orderBy: [{ order: "asc" }, { name: "asc" }],
        include: { _count: { select: { articles: true } } },
      }),
      // Separate groupBy for published-only counts — much cheaper than
      // per-category findMany calls.
      db.articleCategory.groupBy({
        by: ["categoryId"],
        where: {
          article: {
            published: true,
            publishedAt: { lte: new Date() },
          },
        },
        _count: { _all: true },
      }),
    ])
    const countMap = new Map(counts.map((c) => [c.categoryId, c._count._all]))
    return cats.map((c) => ({
      ...c,
      // Override the raw _count.articles (which includes drafts) with the
      // published-only count from the groupBy. Falls back to 0 if no
      // published articles are linked.
      _count: {
        articles: countMap.get(c.id) ?? 0,
      },
    }))
  }, 60_000)

  const res = NextResponse.json(categories.map(serializeCategory))
  res.headers.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300")
  return res
}

/**
 * POST /api/categories — create a new category. Admin-only.
 * Body: { name, slug?, description?, color?, parentId?, order? }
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

  // Check for slug collision
  const existing = await db.category.findUnique({ where: { slug } })
  if (existing) {
    return NextResponse.json(
      { error: `Category with slug "${slug}" already exists` },
      { status: 409 },
    )
  }

  const c = await db.category.create({
    data: {
      name,
      slug,
      description: String(body.description || ""),
      color: String(body.color || "#1e2a5e"),
      parentId: body.parentId || null,
      order: typeof body.order === "number" ? body.order : 100,
    },
  })
  cacheDelPrefix("categories:list:")
  return NextResponse.json(serializeCategory(c), { status: 201 })
}
