import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeCategory } from "@/lib/serialize"
import { cacheDelPrefix } from "@/lib/cache"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify } from "@/lib/taxonomy"

/** GET /api/categories/[id] — fetch a single category by ID. Admin-only. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const { id } = await params
  const c = await db.category.findUnique({ where: { id } })
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json(serializeCategory(c))
}

/**
 * PUT /api/categories/[id] — update a category. Admin-only.
 *
 * Body accepts partial fields. When `name` changes but `slug` isn't
 * provided, the slug is regenerated from the new name (with a uniqueness
 * suffix if needed).
 *
 * Renaming a category updates the `name` on the entity but does NOT rewrite
 * the legacy `Article.category` JSON column — that column stores slugs, and
 * the slug only changes when explicitly requested.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const data: {
    name?: string
    slug?: string
    description?: string
    color?: string
    parentId?: string | null
    order?: number
  } = {}

  if (typeof body.name === "string") {
    const name = body.name.trim()
    if (!name) return NextResponse.json({ error: "Name cannot be empty" }, { status: 400 })
    data.name = name
  }
  if (typeof body.slug === "string") {
    const slug = body.slug.trim() || slugify(body.name || "")
    if (!slug) return NextResponse.json({ error: "Slug cannot be empty" }, { status: 400 })
    // Check slug collision (excluding the current row).
    const collision = await db.category.findUnique({ where: { slug } })
    if (collision && collision.id !== id) {
      return NextResponse.json(
        { error: `Another category already uses slug "${slug}"` },
        { status: 409 },
      )
    }
    data.slug = slug
  } else if (data.name) {
    // Name changed but slug wasn't provided — keep the existing slug.
    // (Editors can change the name without breaking the URL.)
  }
  if (typeof body.description === "string") data.description = body.description
  if (typeof body.color === "string") data.color = body.color
  if (body.parentId !== undefined) data.parentId = body.parentId || null
  if (typeof body.order === "number") data.order = body.order

  try {
    const c = await db.category.update({ where: { id }, data })
    cacheDelPrefix("categories:list:")
    cacheDelPrefix("articles:list:")
    return NextResponse.json(serializeCategory(c))
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
}

/**
 * DELETE /api/categories/[id] — delete a category. Admin-only.
 *
 * Cascades to ArticleCategory join rows (onDelete: Cascade), so articles
 * are unlinked but not deleted. The legacy `Article.category` JSON column
 * is NOT updated — admins should re-save any articles that referenced the
 * deleted category to clean up the legacy data.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  try {
    await db.category.delete({ where: { id } })
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  cacheDelPrefix("categories:list:")
  cacheDelPrefix("articles:list:")
  return NextResponse.json({ ok: true })
}
