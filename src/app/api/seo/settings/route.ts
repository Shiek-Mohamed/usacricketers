import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import {
  buildSeoSettings,
  DEFAULT_SEO_SETTINGS,
  SEO_SETTING_KEYS,
} from "@/lib/seo"
import { requireSiteAdmin } from "@/lib/scorer-auth"
import { cacheWrap, cacheDel } from "@/lib/cache"

/**
 * GET /api/seo/settings — return the global SEO settings, merged with
 * defaults for any missing key. Public (so the renderer can read
 * `defaultOgImage` / `twitterHandle` / etc. on first paint without waiting
 * for an admin session) — the values are not secret.
 */
export async function GET() {
  const settings = await cacheWrap("seo:settings", async () => {
    const rows = await db.siteSetting.findMany({
      where: { key: { in: SEO_SETTING_KEYS as readonly string[] } },
    })
    return buildSeoSettings(rows)
  }, 60_000)

  return NextResponse.json(settings)
}

/**
 * PUT /api/seo/settings — replace the global SEO settings. Accepts a partial
 * SeoSettings object; only keys in SEO_SETTING_KEYS are persisted. Any key
 * not in the payload is left untouched. Admin-only.
 */
export async function PUT(req: NextRequest) {
  const admin = requireSiteAdmin(req)
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const body = (await req.json().catch(() => ({}))) as Partial<typeof DEFAULT_SEO_SETTINGS>

  // Upsert each provided key. Skip keys not in the whitelist so a stray
  // field can't pollute the SiteSetting table.
  const writes: Promise<unknown>[] = []
  for (const k of SEO_SETTING_KEYS) {
    if (k in body) {
      const value = String((body as Record<string, unknown>)[k] ?? "")
      writes.push(
        db.siteSetting.upsert({
          where: { key: k },
          create: { key: k, value },
          update: { value },
        }),
      )
    }
  }
  await Promise.all(writes)

  // Re-read to return the full merged settings object.
  const rows = await db.siteSetting.findMany({
    where: { key: { in: SEO_SETTING_KEYS as readonly string[] } },
  })
  const merged = buildSeoSettings(rows)

  cacheDel("seo:settings")
  return NextResponse.json(merged)
}
