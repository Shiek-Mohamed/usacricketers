import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeArticle } from "@/lib/serialize"
import { cacheDelPrefix } from "@/lib/cache"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import {
  resolveCategoryIds,
  resolveTagIds,
  syncArticleTaxonomy,
  parseTagsCsv,
  resolveAuthor,
} from "@/lib/taxonomy"
import type { Prisma } from "@prisma/client"

/** Same include clause as the list route — ensures every article response
 *  carries `categoryObjects`, `tagObjects`, + `authorObject`. */
const ARTICLE_INCLUDE = {
  articleCategories: { include: { category: true } },
  articleTags: { include: { tag: true } },
  authorRef: true,
} satisfies Prisma.ArticleInclude

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const article = await db.article.findUnique({
    where: { id },
    include: ARTICLE_INCLUDE,
  })
  if (!article) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json(serializeArticle(article))
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  const body = await req.json()

  // Build the update payload. Only fields explicitly present in the body
  // are written (partial PUT — protects SEO fields from being clobbered
  // when the editor saves just the title, etc.).
  const data: Prisma.ArticleUpdateInput = {}

  if (body.title !== undefined) data.title = body.title
  if (body.slug !== undefined) data.slug = body.slug
  if (body.excerpt !== undefined) data.excerpt = body.excerpt
  if (body.content !== undefined) data.content = body.content
  if (body.imageUrl !== undefined) data.imageUrl = body.imageUrl || null
  if (body.imageCaption !== undefined) data.imageCaption = body.imageCaption ?? null
  if (body.featured !== undefined) data.featured = !!body.featured
  if (body.published !== undefined) data.published = body.published !== false
  if (body.publishedAt !== undefined) {
    data.publishedAt = body.publishedAt ? new Date(body.publishedAt) : undefined
  }

  // Author handling — accept authorId, authorSlug, or the legacy
  // author: string. When any author field is provided, resolve to the
  // Author entity ID + update the legacy `author: String` column in sync.
  const authorTouched =
    body.authorId !== undefined ||
    body.authorSlug !== undefined ||
    body.author !== undefined
  if (authorTouched) {
    const author = await resolveAuthor({
      authorId: body.authorId,
      authorSlug: body.authorSlug,
      author: body.author,
    })
    if (author) {
      // Use the relation connect — Prisma sets the FK column automatically.
      // Don't ALSO set `data.authorId` — Prisma forbids setting both the
      // FK column and the relation in the same update.
      data.authorRef = { connect: { id: author.id } }
      data.author = author.name
    } else {
      // Author explicitly cleared (e.g. empty author string).
      data.authorRef = { disconnect: true }
      data.author = body.author || "USA Cricketers staff"
    }
  }

  // Category handling — accept `categories: string[]` or `category: string`
  // (legacy single-value form). When provided, resolve to entity IDs +
  // update the legacy `category` JSON column in sync.
  let categoryIds: string[] | null = null
  if (Array.isArray(body.categories) || body.category !== undefined) {
    const incoming: string[] = Array.isArray(body.categories)
      ? body.categories
      : body.category
        ? [body.category]
        : []
    const resolved = await resolveCategoryIds(incoming)
    categoryIds = resolved.ids
    data.category = JSON.stringify(
      resolved.slugs.length > 0 ? resolved.slugs : ["news"],
    )
  }

  // Tag handling — accept `tags: string[]` (new) or `tags: string` (legacy
  // CSV). When provided, resolve to entity IDs + update the legacy `tags`
  // CSV column in sync.
  let tagIds: string[] | null = null
  if (body.tags !== undefined) {
    const incoming: string[] = Array.isArray(body.tags)
      ? body.tags
      : typeof body.tags === "string"
        ? parseTagsCsv(body.tags)
        : []
    const resolved = await resolveTagIds(incoming)
    tagIds = resolved.ids
    data.tags = resolved.slugs.join(", ")
  }

  // SEO overrides — only update fields that are explicitly present in the
  // payload (so a partial PUT updating just `title` doesn't blow away the
  // SEO data). `robotsIndex`/`robotsFollow` use explicit checks because
  // their valid values include `false`.
  if (body.seoTitle !== undefined) data.seoTitle = body.seoTitle || null
  if (body.seoDescription !== undefined) data.seoDescription = body.seoDescription || null
  if (body.focusKeyword !== undefined) data.focusKeyword = body.focusKeyword || null
  if (body.canonicalUrl !== undefined) data.canonicalUrl = body.canonicalUrl || null
  if (body.ogImageUrl !== undefined) data.ogImageUrl = body.ogImageUrl || null
  if (body.robotsIndex !== undefined) data.robotsIndex = !!body.robotsIndex
  if (body.robotsFollow !== undefined) data.robotsFollow = !!body.robotsFollow

  const article = await db.article.update({
    where: { id },
    data,
    include: ARTICLE_INCLUDE,
  })

  // Sync the join tables IF the categories or tags were updated in this
  // request. Either both lists are present (replace) or neither was touched
  // (leave existing joins alone).
  if (categoryIds !== null || tagIds !== null) {
    // For whichever side wasn't updated, load the current IDs from the DB
    // so we don't accidentally wipe it.
    let existingCatIds: string[] | null = null
    let existingTagIds: string[] | null = null
    if (categoryIds === null) {
      existingCatIds = await db.articleCategory.findMany({
        where: { articleId: id },
        select: { categoryId: true },
      }).then((rows) => rows.map((r) => r.categoryId))
    }
    if (tagIds === null) {
      existingTagIds = await db.articleTag.findMany({
        where: { articleId: id },
        select: { tagId: true },
      }).then((rows) => rows.map((r) => r.tagId))
    }
    await syncArticleTaxonomy(
      id,
      categoryIds ?? existingCatIds ?? [],
      tagIds ?? existingTagIds ?? [],
    )
    // Re-fetch so the response reflects the new join rows.
    const refreshed = await db.article.findUnique({
      where: { id },
      include: ARTICLE_INCLUDE,
    })
    cacheDelPrefix("articles:list:")
    cacheDelPrefix("categories:list:")
    cacheDelPrefix("tags:list:")
    cacheDelPrefix("authors:list:")
    return NextResponse.json(serializeArticle(refreshed ?? article))
  }

  cacheDelPrefix("articles:list:")
  if (authorTouched) cacheDelPrefix("authors:list:")
  return NextResponse.json(serializeArticle(article))
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  try {
    // Join rows cascade-delete with the article (onDelete: Cascade), so we
    // only need to delete the article itself. authorId is SetNull so the
    // Author entity is preserved.
    await db.article.delete({ where: { id } })
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  cacheDelPrefix("articles:list:")
  cacheDelPrefix("categories:list:")
  cacheDelPrefix("tags:list:")
  cacheDelPrefix("authors:list:")
  return NextResponse.json({ ok: true })
}
