import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeAuthor } from "@/lib/serialize"
import { cacheDelPrefix } from "@/lib/cache"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { slugify } from "@/lib/taxonomy"
import type { Prisma } from "@prisma/client"

/** GET /api/authors/[id] — fetch a single author by ID. Admin-only. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const { id } = await params
  const a = await db.author.findUnique({ where: { id } })
  if (!a) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json(serializeAuthor(a))
}

/**
 * PUT /api/authors/[id] — update an author. Admin-only.
 *
 * Body accepts partial fields. Renaming the author updates the `name` on
 * the entity AND syncs the legacy `Article.author: String` column for all
 * of that author's articles (so existing code reading the legacy column
 * sees the new name).
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const data: Prisma.AuthorUpdateInput = {}

  if (typeof body.name === "string") {
    const name = body.name.trim()
    if (!name) return NextResponse.json({ error: "Name cannot be empty" }, { status: 400 })
    // Check name collision (excluding the current row).
    const collision = await db.author.findUnique({ where: { name } })
    if (collision && collision.id !== id) {
      return NextResponse.json(
        { error: `Another author already uses name "${name}"` },
        { status: 409 },
      )
    }
    data.name = name
  }
  if (typeof body.slug === "string") {
    const slug = body.slug.trim() || slugify(body.name || "")
    if (!slug) return NextResponse.json({ error: "Slug cannot be empty" }, { status: 400 })
    const collision = await db.author.findUnique({ where: { slug } })
    if (collision && collision.id !== id) {
      return NextResponse.json(
        { error: `Another author already uses slug "${slug}"` },
        { status: 409 },
      )
    }
    data.slug = slug
  }
  if (typeof body.bio === "string") data.bio = body.bio
  if (body.avatarUrl !== undefined) data.avatarUrl = body.avatarUrl || null
  if (typeof body.role === "string") data.role = body.role
  if (body.twitterHandle !== undefined) data.twitterHandle = body.twitterHandle || null
  if (body.websiteUrl !== undefined) data.websiteUrl = body.websiteUrl || null

  try {
    const a = await db.author.update({ where: { id }, data })
    // If the name changed, sync the legacy `Article.author: String` column
    // for all of this author's articles.
    if (data.name) {
      await db.article.updateMany({
        where: { authorId: id },
        data: { author: data.name },
      })
    }
    cacheDelPrefix("authors:list:")
    cacheDelPrefix("articles:list:")
    return NextResponse.json(serializeAuthor(a))
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
}

/**
 * DELETE /api/authors/[id] — delete an author. Admin-only.
 *
 * Articles referencing the author via `authorId` have their `authorId` set
 * to null (onDelete: SetNull). The legacy `Article.author: String` column
 * is left intact so the byline still shows a name.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  try {
    await db.author.delete({ where: { id } })
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  cacheDelPrefix("authors:list:")
  cacheDelPrefix("articles:list:")
  return NextResponse.json({ ok: true })
}
