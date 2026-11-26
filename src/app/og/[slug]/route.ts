import { NextRequest, NextResponse } from "next/server"
import fs from "fs"
import path from "path"

/**
 * GET /og/[slug] — serves a generated OG social card PNG from
 * `public/og/{slug}` (written by /api/seo/generate-og-image).
 *
 * Why a route handler instead of relying on Next.js's static `public/` file
 * serving? In standalone production mode, Next.js only serves files that
 * existed at BUILD time — runtime-created files in a new `public/og/`
 * subdirectory 404. This handler reads the file from disk at request time so
 * freshly-generated cards are immediately reachable. (Build-time public files
 * like /og-default.png are still served by Next.js's static handler; this
 * route only catches what the static handler misses.)
 *
 * Long immutable cache — the file name is the article slug, so a regenerated
 * card for the same slug overwrites in place and the 1-year cache is safe
 * (consumers get the latest on first load after regen, then cached).
 */
export const dynamic = "force-dynamic"

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params

  // Guard against path traversal — only allow alphanumerics, hyphens, and the
  // .png extension. The generate route writes `{slug}.png` where slug is
  // slugify()'d (already restricted to [a-z0-9-]).
  if (!/^[a-z0-9-]+\.png$/i.test(slug)) {
    return new NextResponse("Not found", { status: 404 })
  }

  const filePath = path.join(process.cwd(), "public", "og", slug)
  if (!fs.existsSync(filePath)) {
    return new NextResponse("Not found", { status: 404 })
  }

  const buffer = fs.readFileSync(filePath)
  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  })
}
