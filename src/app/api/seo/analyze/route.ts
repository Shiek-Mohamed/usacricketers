import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { analyzeArticle } from "@/lib/seo"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import type { InternalLink, SuggestedLink, SeoAnalysisResult } from "@/lib/types"

/**
 * POST /api/seo/analyze — run the SEO analyzer on an article draft.
 *
 * Accepts either:
 *   • { id } — analyze an existing article by ID (loads from DB).
 *   • { title, excerpt, content, slug, imageUrl, seoTitle, seoDescription,
 *       focusKeyword, ogImageUrl, ogImageArticle, canonicalUrl } — analyze
 *       an unsaved draft (used by the live preview in the article editor).
 *
 * Returns the full SeoAnalysisResult (score, issues, suggestions, lengths,
 * internalLinks with validity, brokenLinks, suggestedLinks).
 *
 * Admin-only. The DB-backed link validity + suggestion lookups only run
 * on this server route — the pure-function `analyzeArticle()` in lib/seo.ts
 * leaves `valid` null + `suggestedLinks` empty so it can be reused in
 * contexts without DB access.
 */
export async function POST(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))

  // Resolve the article to analyze — either by ID (existing) or from the
  // draft body. We need the focus keyword, tags, categories, + slug for
  // the suggestion engine below.
  let articleInput: Parameters<typeof analyzeArticle>[0] & {
    id?: string
    tagSlugs?: string[]
    categorySlugs?: string[]
  }

  // Mode 1: analyze an existing article by ID. Load the full row with the
  // join-table includes so we can use the article's tags + categories for
  // suggestion scoring.
  if (body.id && typeof body.id === "string") {
    const a = await db.article.findUnique({
      where: { id: body.id },
      include: {
        articleCategories: { include: { category: true } },
        articleTags: { include: { tag: true } },
        authorRef: true,
      },
    })
    if (!a) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }
    articleInput = {
      id: a.id,
      title: a.title,
      excerpt: a.excerpt,
      content: a.content,
      slug: a.slug,
      imageUrl: a.imageUrl,
      seoTitle: a.seoTitle,
      seoDescription: a.seoDescription,
      focusKeyword: a.focusKeyword,
      ogImageUrl: a.ogImageUrl,
      ogImageArticle: a.ogImageArticle,
      canonicalUrl: a.canonicalUrl,
      robotsIndex: a.robotsIndex,
      tagSlugs: a.articleTags.map((at) => at.tag.slug),
      categorySlugs: a.articleCategories.map((ac) => ac.category.slug),
    }
  } else {
    // Mode 2: analyze a draft from the request body.
    articleInput = {
      title: body.title || "",
      excerpt: body.excerpt || "",
      content: body.content || "",
      slug: body.slug || "",
      imageUrl: body.imageUrl || null,
      seoTitle: body.seoTitle || null,
      seoDescription: body.seoDescription || null,
      focusKeyword: body.focusKeyword || null,
      ogImageUrl: body.ogImageUrl || null,
      ogImageArticle: body.ogImageArticle || null,
      canonicalUrl: body.canonicalUrl || null,
      robotsIndex: body.robotsIndex !== false,
      // Optional taxonomy hints for suggestion scoring — the editor passes
      // the currently-selected category/tag slugs.
      tagSlugs: Array.isArray(body.tagSlugs) ? body.tagSlugs : [],
      categorySlugs: Array.isArray(body.categorySlugs) ? body.categorySlugs : [],
    }
  }

  // Run the pure-function analyzer first — gets score, issues, suggestions,
  // + the extracted internalLinks (with valid=null).
  const result: SeoAnalysisResult = analyzeArticle(articleInput)

  // ─── DB-backed link validity check ────────────────────────────────────
  // For each extracted internal link, look up the slug in the appropriate
  // table to determine if it resolves to published content. Group by type
  // so we issue at most one query per type (batch the slugs).
  const linksByType = new Map<InternalLink["type"], InternalLink[]>()
  for (const link of result.internalLinks) {
    if (!link.slug) {
      // No slug could be extracted (e.g. URL doesn't match a known prefix)
      // — mark as invalid since we can't verify it.
      link.valid = false
      continue
    }
    const arr = linksByType.get(link.type) ?? []
    arr.push(link)
    linksByType.set(link.type, arr)
  }

  const validityChecks: Promise<void>[] = []

  // Articles — must be published + publishedAt <= now.
  const articleLinks = linksByType.get("article") ?? []
  if (articleLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const slugs = articleLinks.map((l) => l.slug)
        const found = await db.article.findMany({
          where: { slug: { in: slugs }, published: true, publishedAt: { lte: new Date() } },
          select: { slug: true },
        })
        const foundSet = new Set(found.map((a) => a.slug))
        for (const l of articleLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }

  // Categories — must exist.
  const categoryLinks = linksByType.get("category") ?? []
  if (categoryLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const slugs = categoryLinks.map((l) => l.slug)
        const found = await db.category.findMany({
          where: { slug: { in: slugs } },
          select: { slug: true },
        })
        const foundSet = new Set(found.map((c) => c.slug))
        for (const l of categoryLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }

  // Tags — must exist.
  const tagLinks = linksByType.get("tag") ?? []
  if (tagLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const slugs = tagLinks.map((l) => l.slug)
        const found = await db.tag.findMany({
          where: { slug: { in: slugs } },
          select: { slug: true },
        })
        const foundSet = new Set(found.map((t) => t.slug))
        for (const l of tagLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }

  // Authors — must exist.
  const authorLinks = linksByType.get("author") ?? []
  if (authorLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const slugs = authorLinks.map((l) => l.slug)
        const found = await db.author.findMany({
          where: { slug: { in: slugs } },
          select: { slug: true },
        })
        const foundSet = new Set(found.map((a) => a.slug))
        for (const l of authorLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }

  // Matches, players, teams — existence check. Matches don't have a
  // published flag, so any existing match counts as valid.
  const matchLinks = linksByType.get("match") ?? []
  if (matchLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const ids = matchLinks.map((l) => l.slug)
        const found = await db.match.findMany({
          where: { id: { in: ids } },
          select: { id: true },
        })
        const foundSet = new Set(found.map((m) => m.id))
        for (const l of matchLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }
  const playerLinks = linksByType.get("player") ?? []
  if (playerLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const ids = playerLinks.map((l) => l.slug)
        const found = await db.player.findMany({
          where: { id: { in: ids } },
          select: { id: true },
        })
        const foundSet = new Set(found.map((p) => p.id))
        for (const l of playerLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }
  const teamLinks = linksByType.get("team") ?? []
  if (teamLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const ids = teamLinks.map((l) => l.slug)
        const found = await db.team.findMany({
          where: { id: { in: ids } },
          select: { id: true },
        })
        const foundSet = new Set(found.map((t) => t.id))
        for (const l of teamLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }
  // Series — look up by slug.
  const seriesLinks = linksByType.get("series") ?? []
  if (seriesLinks.length > 0) {
    validityChecks.push(
      (async () => {
        const slugs = seriesLinks.map((l) => l.slug)
        const found = await db.series.findMany({
          where: { slug: { in: slugs } },
          select: { slug: true },
        })
        const foundSet = new Set(found.map((s) => s.slug))
        for (const l of seriesLinks) {
          l.valid = foundSet.has(l.slug)
        }
      })(),
    )
  }

  await Promise.all(validityChecks)

  // Populate brokenLinks from the validity results.
  result.brokenLinks = result.internalLinks
    .filter((l) => l.valid === false)
    .map((l) => l.url)
  if (result.brokenLinks.length > 0) {
    result.issues.brokenInternalLinks = true
    // Re-deduct the score (the pure-function analyzer left it at 100-minus
    // other issues; now subtract the broken-links penalty too).
    result.score = Math.max(0, result.score - 6)
    // Add a suggestion for the broken links.
    result.suggestions.push({
      severity: "bad",
      message: `${result.brokenLinks.length} broken internal link${result.brokenLinks.length === 1 ? "" : "s"} found — fix or remove the URL${result.brokenLinks.length === 1 ? "" : "s"} (see the Internal Links panel).`,
    })
  }

  // ─── Suggested articles to link to ────────────────────────────────────
  // Score candidate articles by:
  //   +3 per shared tag
  //   +2 per shared category
  //   +4 if the candidate's title contains the current article's focus keyword
  //   +1 if the candidate's focus keyword matches the current article's
  // Exclude the current article + articles already linked in the content.
  const alreadyLinkedSlugs = new Set(
    result.internalLinks
      .filter((l) => l.type === "article")
      .map((l) => l.slug),
  )
  const currentSlug = articleInput.slug
  const currentTagSlugs = new Set(articleInput.tagSlugs ?? [])
  const currentCategorySlugs = new Set(articleInput.categorySlugs ?? [])
  const currentKeyword = (articleInput.focusKeyword || "").toLowerCase().trim()

  // Load up to 50 candidate articles — published, with their tags + categories.
  // Skip the current article + already-linked articles.
  const excludeSlugs = new Set<string>([currentSlug, ...alreadyLinkedSlugs])
  const candidates = await db.article.findMany({
    where: {
      published: true,
      publishedAt: { lte: new Date() },
      slug: { notIn: Array.from(excludeSlugs) },
    },
    select: {
      id: true,
      title: true,
      slug: true,
      imageUrl: true,
      publishedAt: true,
      focusKeyword: true,
      articleTags: { include: { tag: { select: { slug: true } } } },
      articleCategories: { include: { category: { select: { slug: true } } } },
    },
    orderBy: { publishedAt: "desc" },
    take: 100,
  })

  const scored: SuggestedLink[] = []
  for (const c of candidates) {
    let score = 0
    const reasons: string[] = []
    const sharedTags = c.articleTags
      .map((at) => at.tag.slug)
      .filter((t) => currentTagSlugs.has(t))
    if (sharedTags.length > 0) {
      score += sharedTags.length * 3
      reasons.push(`${sharedTags.length} shared tag${sharedTags.length === 1 ? "" : "s"}`)
    }
    const sharedCats = c.articleCategories
      .map((ac) => ac.category.slug)
      .filter((cat) => currentCategorySlugs.has(cat))
    if (sharedCats.length > 0) {
      score += sharedCats.length * 2
      reasons.push(`${sharedCats.length} shared categor${sharedCats.length === 1 ? "y" : "ies"}`)
    }
    if (currentKeyword && c.title.toLowerCase().includes(currentKeyword)) {
      score += 4
      reasons.push("title matches focus keyword")
    }
    if (
      currentKeyword &&
      (c.focusKeyword || "").toLowerCase() === currentKeyword
    ) {
      score += 1
      reasons.push("same focus keyword")
    }
    if (score > 0) {
      scored.push({
        id: c.id,
        title: c.title,
        slug: c.slug,
        markdown: `[${c.title.replace(/[\[\]]/g, "")}](/news/${c.slug})`,
        reason: reasons.join(" · "),
        score,
        imageUrl: c.imageUrl,
        publishedAt: c.publishedAt instanceof Date
          ? c.publishedAt.toISOString()
          : String(c.publishedAt),
      })
    }
  }

  // Sort by score desc, then by publishedAt desc (fresher first on ties).
  scored.sort((a, b) => b.score - a.score || b.publishedAt.localeCompare(a.publishedAt))
  result.suggestedLinks = scored.slice(0, 6)

  return NextResponse.json(result)
}
