import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeTag } from "@/lib/serialize"
import { cacheDelPrefix } from "@/lib/cache"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify } from "@/lib/taxonomy"
import type { Prisma } from "@prisma/client"

/** GET /api/tags/[id] — fetch a single tag by ID. Admin-only. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const { id } = await params
  const t = await db.tag.findUnique({ where: { id } })
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json(serializeTag(t))
}

/**
 * PUT /api/tags/[id] — update a tag. Admin-only.
 *
 * Body accepts partial fields. Renaming the tag updates the `name` on the
 * entity. When the slug changes, all references via the join table stay
 * intact (the join rows reference the tag ID, not the slug). However, the
 * legacy `Article.tags` CSV column is NOT updated — admins should re-save
 * affected articles to sync the legacy data.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const data: Prisma.TagUpdateInput = {}

  if (typeof body.name === "string") {
    const name = body.name.trim()
    if (!name) return NextResponse.json({ error: "Name cannot be empty" }, { status: 400 })
    data.name = name
  }
  if (typeof body.slug === "string") {
    const slug = body.slug.trim() || slugify(body.name || "")
    if (!slug) return NextResponse.json({ error: "Slug cannot be empty" }, { status: 400 })
    const collision = await db.tag.findUnique({ where: { slug } })
    if (collision && collision.id !== id) {
      return NextResponse.json(
        { error: `Another tag already uses slug "${slug}"` },
        { status: 409 },
      )
    }
    data.slug = slug
  }
  if (typeof body.description === "string") data.description = body.description

  try {
    const t = await db.tag.update({ where: { id }, data })
    cacheDelPrefix("tags:list:")
    cacheDelPrefix("articles:list:")
    return NextResponse.json(serializeTag(t))
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
}

/**
 * DELETE /api/tags/[id] — delete a tag. Admin-only.
 *
 * Cascades to ArticleTag join rows (onDelete: Cascade), so articles are
 * unlinked but not deleted.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  try {
    await db.tag.delete({ where: { id } })
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  cacheDelPrefix("tags:list:")
  cacheDelPrefix("articles:list:")
  return NextResponse.json({ ok: true })
}
