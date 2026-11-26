import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializePage } from "@/lib/serialize"
import { cacheDelPrefix } from "@/lib/cache"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify as taxonomySlugify } from "@/lib/taxonomy"
import type { Prisma } from "@prisma/client"

/** GET /api/pages/[id] — fetch a single page by ID. Admin-only. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const { id } = await params
  const p = await db.page.findUnique({ where: { id } })
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json(serializePage(p))
}

/**
 * PUT /api/pages/[id] — update a page. Admin-only. Partial update — only
 * fields explicitly present in the body are written (same pattern as the
 * article PUT, so a title-only save doesn't clobber the SEO fields).
 *
 * When `showInNav` or `published` changes, the nav cache is invalidated.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const data: Prisma.PageUpdateInput = {}

  if (body.title !== undefined) {
    const title = String(body.title || "").trim()
    if (!title) return NextResponse.json({ error: "Title cannot be empty" }, { status: 400 })
    data.title = title
  }
  if (body.slug !== undefined) {
    const slug = String(body.slug || "").trim()
    if (!slug) return NextResponse.json({ error: "Slug cannot be empty" }, { status: 400 })
    const collision = await db.page.findUnique({ where: { slug } })
    if (collision && collision.id !== id) {
      return NextResponse.json(
        { error: `Another page already uses slug "${slug}"` },
        { status: 409 },
      )
    }
    data.slug = slug
  }
  if (body.content !== undefined) data.content = String(body.content ?? "")
  if (body.excerpt !== undefined) data.excerpt = String(body.excerpt ?? "")

  // SEO overrides — only when explicitly present (nullable, same as articles).
  if (body.seoTitle !== undefined) data.seoTitle = body.seoTitle || null
  if (body.seoDescription !== undefined) data.seoDescription = body.seoDescription || null
  if (body.focusKeyword !== undefined) data.focusKeyword = body.focusKeyword || null
  if (body.canonicalUrl !== undefined) data.canonicalUrl = body.canonicalUrl || null
  if (body.ogImageUrl !== undefined) data.ogImageUrl = body.ogImageUrl || null
  if (body.robotsIndex !== undefined) data.robotsIndex = !!body.robotsIndex
  if (body.robotsFollow !== undefined) data.robotsFollow = !!body.robotsFollow

  // Navigation + status.
  if (body.showInNav !== undefined) data.showInNav = !!body.showInNav
  if (body.navOrder !== undefined && typeof body.navOrder === "number") {
    data.navOrder = body.navOrder
  }
  if (body.published !== undefined) data.published = body.published !== false
  if (body.publishedAt !== undefined) {
    data.publishedAt = body.publishedAt ? new Date(body.publishedAt) : undefined
  }

  try {
    const p = await db.page.update({ where: { id }, data })
    cacheDelPrefix("pages:")
    return NextResponse.json(serializePage(p))
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
}

/**
 * DELETE /api/pages/[id] — delete a page. Admin-only.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  try {
    await db.page.delete({ where: { id } })
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  cacheDelPrefix("pages:")
  return NextResponse.json({ ok: true })
}
