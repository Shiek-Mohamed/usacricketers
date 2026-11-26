import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { db } from "@/lib/db"
import { serializePage } from "@/lib/serialize"
import { effectiveTitle, effectiveDescription, effectiveImage } from "@/lib/seo"
import { getLeagueHomepageData } from "@/lib/league-data"
import { LeagueHomepage } from "@/components/league/league-homepage"
import { CustomPageView } from "@/components/site/views/custom-page-view"
import type { Page } from "@/lib/types"

// Reserved slugs that should NOT be treated as league lookups OR custom
// pages. These match existing routes (Next.js handles those first) or are
// system paths that should 404.
const RESERVED_SLUGS = new Set([
  "api",
  "admin",
  "uploads",
  "_next",
  "league",
  "sitemap",
  "robots",
  "favicon",
  "score",
  "news",
  "authors",
  "matches",
  "players",
  "teams",
])

export const dynamic = "force-dynamic"

/** Look up a custom Page by slug. Returns the serialized Page or null. */
async function fetchCustomPage(slug: string): Promise<Page | null> {
  try {
    const p = await db.page.findUnique({
      where: { slug },
    })
    if (!p || !p.published || p.publishedAt > new Date()) return null
    return serializePage(p)
  } catch {
    return null
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  if (RESERVED_SLUGS.has(slug)) return {}

  // Step 1: check for a custom Page.
  const page = await fetchCustomPage(slug)
  if (page) {
    const title = effectiveTitle(page)
    const description = effectiveDescription(page)
    const image = effectiveImage(page)
    return {
      title: `${title} — usacricketers`,
      description,
      openGraph: {
        title,
        description,
        type: "website",
        url: `/${slug}`,
        images: image ? [{ url: image }] : [],
      },
      alternates: { canonical: page.canonicalUrl || `/${slug}` },
      twitter: {
        card: image ? "summary_large_image" : "summary",
        title,
        description,
        images: image ? [image] : [],
      },
      robots: {
        index: page.robotsIndex,
        follow: page.robotsFollow,
      },
    }
  }

  // Step 2: fall through to the league lookup.
  let data: Awaited<ReturnType<typeof getLeagueHomepageData>> = null
  try {
    data = await getLeagueHomepageData(slug)
  } catch {
    return {}
  }
  if (!data) return {}
  return {
    title: `${data.league.name} — League Hub | USACricketers`,
    description: `Official hub for ${data.league.name}: fixtures, results, standings, and player statistics for the ${data.league.season} season.`,
  }
}

/**
 * Root-level catch-all route: /<slug>
 *
 * Resolution order:
 *   1. Custom Page (from the Page table) — /about, /privacy, /advertise, etc.
 *   2. League (Series) lookup — CricClubs-style /LeagueName URLs
 *   3. 404
 *
 * Reserved slugs (api, admin, uploads, news, authors, etc.) skip both
 * lookups and return 404 — they're handled by their own route handlers.
 */
export default async function RootSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  if (RESERVED_SLUGS.has(slug)) {
    notFound()
  }

  // Step 1: custom Page lookup.
  const page = await fetchCustomPage(slug)
  if (page) {
    return <CustomPageView page={page} />
  }

  // Step 2: league lookup (existing behavior).
  let data: Awaited<ReturnType<typeof getLeagueHomepageData>> = null
  try {
    data = await getLeagueHomepageData(slug)
  } catch (err) {
    console.warn(`[/${slug}] league lookup threw (likely DateTime bug), serving 404:`, err)
    notFound()
  }
  if (!data) {
    notFound()
  }

  return (
    <LeagueHomepage
      data={data}
      leagueName={data.league.name.toUpperCase()}
      leagueShortName={
        data.league.format ? `${data.league.format} LEAGUE` : "CRICKET LEAGUE"
      }
      leagueInitials={data.league.shortName.slice(0, 2).toUpperCase()}
      season={data.league.season}
    />
  )
}
