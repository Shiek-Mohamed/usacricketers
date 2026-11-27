import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeArticle } from "@/lib/serialize"
import { cacheWrap, cacheDelPrefix } from "@/lib/cache"
import { rateLimit } from "@/lib/rate-limit"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { ci } from "@/lib/search"
import {
  resolveCategoryIds,
  resolveTagIds,
  syncArticleTaxonomy,
  parseTagsCsv,
  resolveAuthor,
  slugify as taxonomySlugify,
} from "@/lib/taxonomy"
import type { Prisma } from "@prisma/client"

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100
const LIST_TTL = 10_000 // 10s — short so fresh posts appear quickly

/** Shared include clause so every serializer call sees the join-table
 *  relations + the author relation and populates `categoryObjects`,
 *  `tagObjects`, and `authorObject`. */
const ARTICLE_INCLUDE = {
  articleCategories: { include: { category: true } },
  articleTags: { include: { tag: true } },
  authorRef: true,
} satisfies Prisma.ArticleInclude

function parsePagination(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1)
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(searchParams.get("pageSize") ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE)
  )
  const category = searchParams.get("category") || undefined
  const featured = searchParams.get("featured") === "true" ? true : undefined
  const q = searchParams.get("q")?.trim() || undefined
  const tag = searchParams.get("tag")?.trim() || undefined
  return { page, pageSize, category, featured, q, tag }
}

export async function GET(req: NextRequest) {
  // Rate limit (public list endpoint)
  const limited = rateLimit(req, { limit: 120, windowMs: 60_000 })
  if (limited) return limited

  // Single-article-by-slug lookup (used by the public article detail page)
  const { searchParams } = new URL(req.url)
  const slug = searchParams.get("slug")
  if (slug) {
    const article = await db.article.findUnique({
      where: { slug },
      include: ARTICLE_INCLUDE,
    })
    if (!article)
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    const res = NextResponse.json(serializeArticle(article))
    res.headers.set(
      "Cache-Control",
      "public, s-maxage=60, stale-while-revalidate=300"
    )
    return res
  }

  const { page, pageSize, category, featured, q, tag } = parsePagination(req)

  // Filtering by category or tag uses the join tables when the value looks
  // like a slug (no spaces / commas). For legacy callers passing a display
  // name, fall back to the legacy substring match on the JSON/CSV column.
  const where: Prisma.ArticleWhereInput = {
    published: true,
    publishedAt: { lte: new Date() },
  }
  if (category) {
    const catSlug = taxonomySlugify(category)
    if (catSlug && catSlug === category) {
      // Slug — use the join table for an exact match.
      where.articleCategories = {
        some: { category: { slug: catSlug } },
      }
    } else {
      // Legacy display-name substring match (case-insensitive via ci()).
      where.category = ci(category)
    }
  }
  if (featured) where.featured = true
  if (tag) {
    const tagSlug = taxonomySlugify(tag)
    if (tagSlug && tagSlug === tag) {
      where.articleTags = {
        some: { tag: { slug: tagSlug } },
      }
    } else {
      where.tags = ci(tag)
    }
  }
  if (q) {
    where.OR = [
      { title: ci(q) },
      { excerpt: ci(q) },
      { content: ci(q) },
      { tags: ci(q) },
    ]
  }

  // Cache the page result so repeated list loads don't re-hit the DB.
  const cacheKey = `articles:list:p=${page}:s=${pageSize}:c=${category ?? ""}:f=${featured ? 1 : 0}:q=${q ?? ""}:t=${tag ?? ""}`
  const result = await cacheWrap(cacheKey, async () => {
    const [items, total] = await Promise.all([
      db.article.findMany({
        where,
        orderBy: { publishedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: ARTICLE_INCLUDE,
      }),
      db.article.count({ where }),
    ])
    return {
      items: items.map(serializeArticle),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  }, LIST_TTL)

  const res = NextResponse.json(result)
  res.headers.set(
    "Cache-Control",
    "public, s-maxage=60, stale-while-revalidate=300"
  )
  return res
}

export async function POST(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const body = await req.json()
  const slug = body.slug || taxonomySlugify(body.title)

  // Normalize incoming categories + tags. Accept both the new array shape
  // (`tags: string[]` of slugs/names) and the legacy shapes:
  //   • categories: string[] (slugs) — same as before
  //   • category: string       — single slug, wrapped to [string]
  //   • tags: string           — CSV string, split into string[]
  //   • tags: string[]         — already-array shape (new)
  const incomingCategories: string[] = Array.isArray(body.categories)
    ? body.categories
    : body.category
      ? [body.category]
      : ["news"]
  const incomingTags: string[] = Array.isArray(body.tags)
    ? body.tags
    : typeof body.tags === "string"
      ? parseTagsCsv(body.tags)
      : []

  // Resolve to entity IDs (creates Category/Tag entities on the fly).
  const { ids: categoryIds, slugs: categorySlugs } = await resolveCategoryIds(incomingCategories)
  const { ids: tagIds, slugs: tagSlugs } = await resolveTagIds(incomingTags)

  // Resolve the author reference — accepts authorId, authorSlug, or the
  // legacy author: string. Returns the Author entity ID + the display name
  // (which we also write to the legacy `author: String` column).
  const author = await resolveAuthor({
    authorId: body.authorId,
    authorSlug: body.authorSlug,
    author: body.author,
  })
  const authorId = author?.id ?? null
  const authorName = author?.name || body.author || "USA Cricketers staff"

  const article = await db.article.create({
    data: {
      title: body.title,
      slug,
      excerpt: body.excerpt || "",
      content: body.content || "",
      imageUrl: body.imageUrl || null,
      imageCaption: body.imageCaption || null,
      // Legacy columns kept in sync — slug array JSON + CSV string + author name.
      category: JSON.stringify(categorySlugs.length > 0 ? categorySlugs : ["news"]),
      author: authorName,
      authorId,
      tags: tagSlugs.join(", "),
      featured: !!body.featured,
      published: body.published !== false,
      publishedAt: body.publishedAt ? new Date(body.publishedAt) : new Date(),
      // SEO overrides — all optional, fall back to safe defaults
      seoTitle: body.seoTitle || null,
      seoDescription: body.seoDescription || null,
      focusKeyword: body.focusKeyword || null,
      canonicalUrl: body.canonicalUrl || null,
      ogImageUrl: body.ogImageUrl || null,
      robotsIndex: body.robotsIndex !== false,
      robotsFollow: body.robotsFollow !== false,
    },
    include: ARTICLE_INCLUDE,
  })

  // Write the join-table rows. Done after the create so we have the article ID.
  await syncArticleTaxonomy(article.id, categoryIds, tagIds)

  // Re-fetch with the joins populated so the response includes
  // `categoryObjects` + `tagObjects` + `authorObject`.
  const withTaxonomy = await db.article.findUnique({
    where: { id: article.id },
    include: ARTICLE_INCLUDE,
  })

  // Invalidate cached list pages so the new post appears immediately.
  cacheDelPrefix("articles:list:")
  cacheDelPrefix("categories:list:")
  cacheDelPrefix("tags:list:")
  cacheDelPrefix("authors:list:")
  return NextResponse.json(serializeArticle(withTaxonomy ?? article), { status: 201 })
}
