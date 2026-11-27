import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { serializeArticle, serializeTeam, serializeSeries, serializeVideo, serializeMatch } from "@/lib/serialize"
import { rateLimit } from "@/lib/rate-limit"
import { ci } from "@/lib/search"

/** GET /api/search?q=... — searches articles, players, teams, series, matches, videos.
 *  Returns 10 results per entity type + a 30s CDN cache for repeated queries.
 *
 *  Case-insensitive on BOTH providers via the `ci()` helper (see @/lib/search):
 *  Postgres uses `mode: "insensitive"` (ILIKE); SQLite's LIKE is already CI. */

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { limit: 30, windowMs: 60_000 })
  if (limited) return limited

  const q = new URL(req.url).searchParams.get("q")?.trim()
  if (!q || q.length < 2) {
    return NextResponse.json({ query: q || "", articles: [], players: [], teams: [], series: [], matches: [], videos: [] })
  }

  const [articles, players, teams, series, matches, videos] = await Promise.all([
    db.article.findMany({
      where: {
        published: true,
        OR: [
          { title: ci(q) },
          { excerpt: ci(q) },
          { tags: ci(q) },
          { content: ci(q) }, // search full article body too
          { author: ci(q) },
        ],
      },
      take: 10,
      orderBy: { publishedAt: "desc" },
    }),
    db.player.findMany({
      where: {
        OR: [
          { name: ci(q) },
          { role: ci(q) },
        ],
      },
      take: 10,
      include: { team: true },
    }),
    db.team.findMany({
      where: {
        OR: [
          { name: ci(q) },
          { shortName: ci(q) },
          { country: ci(q) },
        ],
      },
      take: 10,
    }),
    db.series.findMany({
      where: {
        OR: [
          { name: ci(q) },
          { shortName: ci(q) },
        ],
      },
      take: 10,
      include: { tournamentTeams: { include: { team: true } } },
    }),
    db.match.findMany({
      where: {
        OR: [
          { matchNo: ci(q) },
          { venue: ci(q) },
          { city: ci(q) },
          { result: ci(q) },
        ],
      },
      take: 10,
      orderBy: { startDate: "desc" },
      include: { team1: true, team2: true, series: true },
    }),
    db.video.findMany({
      where: {
        published: true,
        OR: [
          { title: ci(q) },
          { description: ci(q) },
        ],
      },
      take: 10,
      orderBy: { publishedAt: "desc" },
    }),
  ])

  const res = NextResponse.json({
    query: q,
    total: articles.length + players.length + teams.length + series.length + matches.length + videos.length,
    articles: articles.map(serializeArticle),
    players: players.map(p => ({
      id: p.id,
      name: p.name,
      role: p.role,
      teamId: p.teamId,
      teamShortName: p.team?.shortName ?? "",
      imageUrl: p.imageUrl,
    })),
    teams: teams.map(serializeTeam),
    series: series.map(serializeSeries),
    matches: matches.map(serializeMatch),
    videos: videos.map(serializeVideo),
  })
  // Short CDN cache for repeated queries — search is expensive.
  res.headers.set("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60")
  return res
}
