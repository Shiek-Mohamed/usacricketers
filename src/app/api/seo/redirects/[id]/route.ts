import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeRedirect } from "@/lib/serialize"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { cacheDelPrefix } from "@/lib/cache"

/**
 * GET /api/seo/redirects/[id] — fetch a single redirect by ID. Admin-only.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const { id } = await params
  const r = await db.redirect.findUnique({ where: { id } })
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json(serializeRedirect(r))
}

/**
 * PUT /api/seo/redirects/[id] — update a redirect. Admin-only.
 *
 * Body: { fromPath?, toUrl?, status?, note? }
 *
 * fromPath normalization mirrors the POST route.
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
    fromPath?: string
    toUrl?: string
    status?: number
    note?: string
  } = {}

  if (typeof body.fromPath === "string") {
    let fromPath = body.fromPath.trim()
    if (!fromPath) {
      return NextResponse.json({ error: "fromPath cannot be empty" }, { status: 400 })
    }
    if (!fromPath.startsWith("/")) fromPath = "/" + fromPath
    fromPath = fromPath.replace(/\/+$/, "") || "/"
    fromPath = fromPath.split("?")[0]
    data.fromPath = fromPath
  }
  if (typeof body.toUrl === "string") {
    if (!body.toUrl.trim()) {
      return NextResponse.json({ error: "toUrl cannot be empty" }, { status: 400 })
    }
    data.toUrl = body.toUrl.trim()
  }
  if (body.status === 301 || body.status === 302) data.status = body.status
  if (typeof body.note === "string") data.note = body.note

  // If fromPath is changing, ensure it doesn't collide with another row.
  if (data.fromPath) {
    const collision = await db.redirect.findUnique({ where: { fromPath: data.fromPath } })
    if (collision && collision.id !== id) {
      return NextResponse.json(
        { error: `Another redirect already uses "${data.fromPath}"` },
        { status: 409 },
      )
    }
  }

  try {
    const r = await db.redirect.update({ where: { id }, data })
    cacheDelPrefix("seo:redirects:")
    return NextResponse.json(serializeRedirect(r))
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
}

/**
 * DELETE /api/seo/redirects/[id] — remove a redirect. Admin-only.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  try {
    await db.redirect.delete({ where: { id } })
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  cacheDelPrefix("seo:redirects:")
  return NextResponse.json({ ok: true })
}
