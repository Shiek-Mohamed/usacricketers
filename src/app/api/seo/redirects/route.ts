import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeRedirect } from "@/lib/serialize"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { cacheDelPrefix } from "@/lib/cache"
import { ci } from "@/lib/search"
import type { Prisma } from "@prisma/client"

/**
 * GET /api/seo/redirects — list all redirect rules. Admin-only.
 *
 * Query params:
 *   • q — substring filter on fromPath or toUrl (case-insensitive).
 *   • status — filter by status code (301 or 302).
 */
export async function GET(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const q = searchParams.get("q")?.trim() || undefined
  const status = searchParams.get("status")

  const where: Prisma.RedirectWhereInput = {}
  if (q) {
    where.OR = [
      { fromPath: ci(q) },
      { toUrl: ci(q) },
      { note: ci(q) },
    ]
  }
  if (status === "301" || status === "302") {
    where.status = Number(status)
  }

  const redirects = await db.redirect.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 500,
  })
  return NextResponse.json(redirects.map(serializeRedirect))
}

/**
 * POST /api/seo/redirects — create a new redirect rule. Admin-only.
 *
 * Body: { fromPath, toUrl, status?, note? }
 *
 * `fromPath` is normalized: leading slash enforced, trailing slash stripped,
 * case preserved (the matcher is case-insensitive). If a redirect with the
 * same fromPath already exists, 409 Conflict.
 */
export async function POST(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const rawFrom = String(body.fromPath || "").trim()
  const toUrl = String(body.toUrl || "").trim()
  if (!rawFrom || !toUrl) {
    return NextResponse.json(
      { error: "fromPath and toUrl are required" },
      { status: 400 },
    )
  }

  // Normalize fromPath: ensure leading slash, strip trailing slash + query.
  let fromPath = rawFrom
  if (!fromPath.startsWith("/")) fromPath = "/" + fromPath
  fromPath = fromPath.replace(/\/+$/, "") || "/"
  // Drop any query string — redirects match on pathname only.
  fromPath = fromPath.split("?")[0]

  const status = body.status === 302 ? 302 : 301
  const note = String(body.note || "")

  const existing = await db.redirect.findUnique({ where: { fromPath } })
  if (existing) {
    return NextResponse.json(
      { error: `A redirect from "${fromPath}" already exists` },
      { status: 409 },
    )
  }

  const r = await db.redirect.create({
    data: { fromPath, toUrl, status, note },
  })
  cacheDelPrefix("seo:redirects:")
  return NextResponse.json(serializeRedirect(r), { status: 201 })
}
