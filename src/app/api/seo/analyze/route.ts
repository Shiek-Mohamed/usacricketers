import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { analyzeArticle } from "@/lib/seo"
import { requireSiteAdmin } from "@/lib/scorer-auth"

/**
 * POST /api/seo/analyze — run the SEO analyzer on an article draft.
 *
 * Accepts either:
 *   • { id } — analyze an existing article by ID (loads from DB).
 *   • { title, excerpt, content, slug, imageUrl, seoTitle, seoDescription,
 *       focusKeyword, ogImageUrl, ogImageArticle, canonicalUrl } — analyze
 *       an unsaved draft (used by the live preview in the article editor).
 *
 * Returns the full SeoAnalysisResult (score, issues, suggestions, lengths).
 * Admin-only.
 */
export async function POST(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))

  // Mode 1: analyze an existing article by ID.
  if (body.id && typeof body.id === "string") {
    const a = await db.article.findUnique({ where: { id: body.id } })
    if (!a) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }
    return NextResponse.json(analyzeArticle(a))
  }

  // Mode 2: analyze a draft from the request body.
  const result = analyzeArticle({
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
  })

  return NextResponse.json(result)
}
