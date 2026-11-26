import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializePage } from "@/lib/serialize"
import { cacheWrap, cacheDelPrefix } from "@/lib/cache"
import { rateLimit } from "@/lib/rate-limit"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify as taxonomySlugify } from "@/lib/taxonomy"
import type { Prisma } from "@prisma/client"

const NAV_TTL = 60_000 // 60s — nav is rendered on every page, keep it cheap

/**
 * GET /api/pages — list custom pages.
 *
 * Query params:
 *   • nav=true  — only published + showInNav pages, ordered by navOrder
 *     (public, CDN-cached — used by the site header/footer nav).
 *   • all=true  — include drafts + unpublished (admin-only — used by the
 *     admin Pages list view).
 *   • neither   — published pages only (public, for sitemap/archive use).
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const nav = searchParams.get("nav") === "true"
  const all = searchParams.get("all") === "true"

  // Drafts are admin-only.
  if (all) {
    const admin = requireSiteAdmin(req)
    if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
    const rows = await db.page.findMany({
      orderBy: [{ showInNav: "desc" }, { navOrder: "asc" }, { updatedAt: "desc" }],
      take: 500,
    })
    return NextResponse.json(rows.map(serializePage))
  }

  if (nav) {
    // Nav subset — cached (rendered on every page load).
    const rows = await cacheWrap("pages:nav", async () => {
      return db.page.findMany({
        where: { published: true, publishedAt: { lte: new Date() }, showInNav: true },
        orderBy: [{ navOrder: "asc" }, { title: "asc" }],
        take: 50,
      })
    }, NAV_TTL)
    const res = NextResponse.json(rows.map(serializePage))
    res.headers.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300")
    return res
  }

  // Default: published pages only (public listing).
  const limited = rateLimit(req, { limit: 120, windowMs: 60_000 })
  if (limited) return limited
  const rows = await db.page.findMany({
    where: { published: true, publishedAt: { lte: new Date() } },
    orderBy: [{ navOrder: "asc" }, { title: "asc" }],
    take: 500,
  })
  const res = NextResponse.json(rows.map(serializePage))
  res.headers.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300")
  return res
}

/**
 * POST /api/pages — create a new custom page. Admin-only.
 *
 * Body: { title, slug?, content?, excerpt?, seoTitle?, seoDescription?,
 *         focusKeyword?, canonicalUrl?, ogImageUrl?, robotsIndex?,
 *         robotsFollow?, showInNav?, navOrder?, published?, publishedAt? }
 *
 * Slug collision → 409. SEO overrides follow the same nullable pattern as
 * articles (empty string → null so the renderer falls back to defaults).
 */
export async function POST(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const title = String(body.title || "").trim()
  if (!title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 })
  }
  const slug = String(body.slug || taxonomySlugify(title)).trim() || taxonomySlugify(title)
  if (!slug) {
    return NextResponse.json({ error: "Could not derive slug" }, { status: 400 })
  }

  // Check for slug collision.
  const existing = await db.page.findUnique({ where: { slug } })
  if (existing) {
    return NextResponse.json(
      { error: `A page with slug "${slug}" already exists` },
      { status: 409 },
    )
  }

  const p = await db.page.create({
    data: {
      title,
      slug,
      content: String(body.content || ""),
      excerpt: String(body.excerpt || ""),
      seoTitle: body.seoTitle || null,
      seoDescription: body.seoDescription || null,
      focusKeyword: body.focusKeyword || null,
      canonicalUrl: body.canonicalUrl || null,
      ogImageUrl: body.ogImageUrl || null,
      robotsIndex: body.robotsIndex !== false,
      robotsFollow: body.robotsFollow !== false,
      showInNav: !!body.showInNav,
      navOrder: typeof body.navOrder === "number" ? body.navOrder : 100,
      published: body.published !== false,
      publishedAt: body.publishedAt ? new Date(body.publishedAt) : new Date(),
    },
  })
  cacheDelPrefix("pages:")
  return NextResponse.json(serializePage(p), { status: 201 })
}
