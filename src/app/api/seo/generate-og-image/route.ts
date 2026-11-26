import { NextRequest, NextResponse } from "next/server"
import path from "path"
import { db } from "@/lib/db"
import { generateOgImage } from "@/lib/og-image"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { cacheDelPrefix } from "@/lib/cache"
import { slugify } from "@/lib/taxonomy"

/** Force dynamic — the route uses the AI SDK which can't be cached. */
export const dynamic = "force-dynamic"
/** Increase the max duration — AI image generation can take 10-20s. */
export const maxDuration = 60

/**
 * POST /api/seo/generate-og-image — generate a branded social share card
 * for an article.
 *
 * Body: { articleId?: string, title: string, slug?: string, category?: string,
 *         focusKeyword?: string }
 *
 * If `articleId` is provided, the route loads the article from the DB (using
 * its title/slug/category/focusKeyword) AND updates the article's
 * `ogImageArticle` field with the generated image URL after saving.
 *
 * If no `articleId`, generates from the provided fields (used for the
 * "Generate" button in the article editor before the article is saved).
 *
 * Returns: { url: string, prompt: string }
 *
 * Admin-only. The generation takes ~10-20s (AI image API call + sharp
 * composite).
 */
export async function POST(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))

  // Resolve the article fields — either from the DB (when articleId is
  // provided) or from the request body.
  let title: string
  let slug: string
  let category: string | undefined
  let focusKeyword: string | undefined
  let articleId: string | null = null

  if (body.articleId && typeof body.articleId === "string") {
    // Load from DB — use the saved title/slug/category/focusKeyword.
    const a = await db.article.findUnique({
      where: { id: body.articleId },
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        focusKeyword: true,
        articleCategories: { include: { category: { select: { slug: true } } } },
      },
    })
    if (!a) {
      return NextResponse.json({ error: "Article not found" }, { status: 404 })
    }
    title = a.title
    slug = a.slug
    // Prefer the primary category from the join table; fall back to the
    // legacy category column (JSON array) — parse the first slug.
    category = a.articleCategories[0]?.category.slug
    if (!category) {
      try {
        const parsed = JSON.parse(a.category)
        if (Array.isArray(parsed) && parsed.length > 0) {
          category = parsed[0]
        }
      } catch {
        // Legacy single-string value.
        category = a.category || undefined
      }
    }
    focusKeyword = a.focusKeyword || undefined
    articleId = a.id
  } else {
    // Use the body fields directly.
    title = String(body.title || "").trim()
    slug = String(body.slug || slugify(title)).trim()
    category = body.category || undefined
    focusKeyword = body.focusKeyword || undefined
  }

  if (!title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 })
  }
  if (!slug) {
    slug = slugify(title)
  }

  // Generate the image — saves to db/og/{slug}.png (the persistent Fly volume
  // mount at /app/db in production). Must NOT use public/uploads/ — the Caddy
  // gateway proxies /uploads/* to the legacy host. Must NOT use public/og/ —
  // Next.js standalone only serves build-time public files, and the ephemeral
  // container filesystem is wiped on every redeploy. db/og/ persists across
  // deploys AND is served by the /og/[slug] route handler (which reads from
  // disk at request time).
  const outputPath = path.join(process.cwd(), "db", "og", `${slug}.png`)
  try {
    const result = await generateOgImage({
      title,
      slug,
      category,
      focusKeyword,
      outputPath,
    })

    // If we have an articleId, update the article's ogImageArticle field.
    if (articleId) {
      await db.article.update({
        where: { id: articleId },
        data: { ogImageArticle: result.url },
      })
      cacheDelPrefix("articles:list:")
    }

    return NextResponse.json({
      url: result.url,
      prompt: result.prompt,
      articleId: articleId || undefined,
      fallback: result.fallback || false,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error("[generate-og-image] failed:", message)
    return NextResponse.json(
      { error: "Image generation failed", detail: message.slice(0, 200) },
      { status: 500 },
    )
  }
}
