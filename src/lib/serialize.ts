import { parseBattingStats, parseBowlingStats, parseCategories, parsePowerPlayOvers, parseScorecard } from "./types"
import type { Article, Author, Banner, Category, Gallery, LeagueAdmin, Match, Page, PhotoItem, Player, Redirect, Scorer, Series, SidebarBlock, SiteAdmin, Tag, Team, Video } from "./types"
import type { Prisma } from "@prisma/client"

/** Safely convert a Prisma DateTime field to ISO string. PostgreSQL (via
 *  PgBouncer) returns DateTime fields as strings, not Date objects — so
 *  calling .toISOString() directly fails. This wrapper handles both. */
function toISO(x: Date | string | number | null | undefined): string {
  if (!x) return ""
  if (typeof x === "string") return x
  if (x instanceof Date) return x.toISOString()
  return new Date(x).toISOString()
}

export function serializeTeam(t: Prisma.TeamGetPayload<Record<string, never>>): Team {
  return {
    id: t.id,
    name: t.name,
    shortName: t.shortName,
    country: t.country,
    primaryColor: t.primaryColor,
    accentColor: t.accentColor,
    logoUrl: t.logoUrl,
    description: t.description,
    createdAt: toISO(t.createdAt),
    updatedAt: toISO(t.updatedAt),
  }
}

export function serializePlayer(
  p: Prisma.PlayerGetPayload<{ include: { team: true } }>
): Player {
  return {
    id: p.id,
    name: p.name,
    teamId: p.teamId,
    role: p.role,
    isCaptain: p.isCaptain,
    isKeeper: p.isKeeper,
    battingStyle: p.battingStyle,
    bowlingStyle: p.bowlingStyle,
    battingStats: parseBattingStats(p.battingStats),
    bowlingStats: parseBowlingStats(p.bowlingStats),
    bio: p.bio,
    imageUrl: p.imageUrl,
    team: p.team ? serializeTeam(p.team) : undefined,
    createdAt: toISO(p.createdAt),
    updatedAt: toISO(p.updatedAt),
  }
}

export function serializeSeries(
  s: Prisma.SeriesGetPayload<{ include?: { tournamentTeams?: { include: { team: true } } } }>
): Series {
  return {
    id: s.id,
    name: s.name,
    shortName: s.shortName,
    format: s.format,
    season: s.season,
    startDate: toISO(s.startDate),
    endDate: toISO(s.endDate),
    status: s.status,
    description: s.description,
    ballType: s.ballType,
    category: s.category,
    level: s.level,
    playersPerTeam: s.playersPerTeam,
    squadLimit: s.squadLimit,
    logoUrl: s.logoUrl,
    winPoints: s.winPoints,
    lossPoints: s.lossPoints,
    tiePoints: s.tiePoints,
    abandonedPoints: s.abandonedPoints,
    bonusPoints: s.bonusPoints,
    rankCriteria: s.rankCriteria,
    numberOfGroups: s.numberOfGroups,
    powerPlayEnabled: s.powerPlayEnabled,
    powerPlayOvers: parsePowerPlayOvers(s.powerPlayOvers),
    teams: (s as any).tournamentTeams?.map((tt: any) => serializeTeam(tt.team)) ?? [],
    createdAt: toISO(s.createdAt),
    updatedAt: toISO(s.updatedAt),
  }
}

export function serializeMatch(
  m: Prisma.MatchGetPayload<{ include: { team1: true; team2: true; series: true } }>
): Match {
  return {
    id: m.id,
    seriesId: m.seriesId,
    team1Id: m.team1Id,
    team2Id: m.team2Id,
    format: m.format,
    matchNo: m.matchNo,
    status: m.status,
    venue: m.venue,
    city: m.city,
    startDate: toISO(m.startDate),
    result: m.result,
    manOfMatch: m.manOfMatch,
    umpires: m.umpires,
    tvUmpire: m.tvUmpire,
    referee: m.referee,
    tossWinnerId: m.tossWinnerId,
    tossDecision: m.tossDecision,
    weather: m.weather,
    scorecard: parseScorecard(m.scorecard),
    liveStateJson: m.liveStateJson ?? "",
    team1: m.team1 ? serializeTeam(m.team1) : undefined,
    team2: m.team2 ? serializeTeam(m.team2) : undefined,
    series: m.series ? serializeSeries(m.series) : null,
    createdAt: toISO(m.createdAt),
    updatedAt: toISO(m.updatedAt),
  }
}

/**
 * Serialize an Article row. Accepts the raw Prisma row OR a row that has
 * been eagerly loaded with `articleCategories.category`, `articleTags.tag`,
 * and `authorRef` relations — when the relations are present, the
 * `categoryObjects`, `tagObjects`, and `authorObject` fields are populated
 * on the response.
 *
 * The legacy `categories: string[]` (slugs) + `tags: string` (CSV) +
 * `author: string` fields are always populated from the legacy columns for
 * backward compatibility.
 */
export function serializeArticle(
  a: Prisma.ArticleGetPayload<{
    include?: {
      articleCategories?: { include: { category: true } }
      articleTags?: { include: { tag: true } }
      authorRef?: boolean
    }
  }>,
): Article {
  const categoryObjects: Category[] | undefined =
    (a as any).articleCategories
      ? (a as any).articleCategories
          .map((ac: any) => ac.category)
          .filter(Boolean)
          .map((c: any) => serializeCategory(c))
      : undefined
  const tagObjects: Tag[] | undefined =
    (a as any).articleTags
      ? (a as any).articleTags
          .map((at: any) => at.tag)
          .filter(Boolean)
          .map((t: any) => serializeTag(t))
      : undefined
  const authorObject: Author | null | undefined =
    (a as any).authorRef !== undefined
      ? ((a as any).authorRef ? serializeAuthor((a as any).authorRef) : null)
      : undefined

  return {
    id: a.id,
    title: a.title,
    slug: a.slug,
    excerpt: a.excerpt,
    content: a.content,
    imageUrl: a.imageUrl,
    imageCaption: a.imageCaption,
    categories: parseCategories(a.category),
    author: a.author,
    tags: a.tags,
    featured: a.featured,
    published: a.published,
    publishedAt: toISO(a.publishedAt),
    createdAt: toISO(a.createdAt),
    updatedAt: toISO(a.updatedAt),
    seoTitle: a.seoTitle ?? null,
    seoDescription: a.seoDescription ?? null,
    focusKeyword: a.focusKeyword ?? null,
    canonicalUrl: a.canonicalUrl ?? null,
    ogImageUrl: a.ogImageUrl ?? null,
    ogImageArticle: a.ogImageArticle ?? null,
    robotsIndex: a.robotsIndex,
    robotsFollow: a.robotsFollow,
    categoryObjects,
    tagObjects,
    authorObject,
  }
}

/** Serialize a Category row. `articleCount` is only populated when the row
 *  was loaded with a `_count` relation; otherwise it's undefined. */
export function serializeCategory(
  c: Prisma.CategoryGetPayload<{
    include?: { _count?: { select: { articles: true } } }
  }>,
): Category {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    color: c.color,
    parentId: c.parentId,
    order: c.order,
    articleCount: (c as any)._count?.articles,
    createdAt: toISO(c.createdAt),
    updatedAt: toISO(c.updatedAt),
  }
}

/** Serialize a Tag row. Same `_count` convention as serializeCategory. */
export function serializeTag(
  t: Prisma.TagGetPayload<{
    include?: { _count?: { select: { articles: true } } }
  }>,
): Tag {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    description: t.description,
    articleCount: (t as any)._count?.articles,
    createdAt: toISO(t.createdAt),
    updatedAt: toISO(t.updatedAt),
  }
}

/** Serialize an Author row. `articleCount` is only populated when the row
 *  was loaded with a `_count` relation. */
export function serializeAuthor(
  a: Prisma.AuthorGetPayload<{
    include?: { _count?: { select: { articles: true } } }
  }>,
): Author {
  return {
    id: a.id,
    name: a.name,
    slug: a.slug,
    bio: a.bio,
    avatarUrl: a.avatarUrl,
    role: a.role,
    twitterHandle: a.twitterHandle,
    websiteUrl: a.websiteUrl,
    articleCount: (a as any)._count?.articles,
    createdAt: toISO(a.createdAt),
    updatedAt: toISO(a.updatedAt),
  }
}

/** Serialize a custom Page row. */
export function serializePage(
  p: Prisma.PageGetPayload<Record<string, never>>,
): Page {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    content: p.content,
    excerpt: p.excerpt,
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    focusKeyword: p.focusKeyword,
    canonicalUrl: p.canonicalUrl,
    ogImageUrl: p.ogImageUrl,
    robotsIndex: p.robotsIndex,
    robotsFollow: p.robotsFollow,
    showInNav: p.showInNav,
    navOrder: p.navOrder,
    published: p.published,
    publishedAt: toISO(p.publishedAt),
    createdAt: toISO(p.createdAt),
    updatedAt: toISO(p.updatedAt),
  }
}

export function serializeSidebarBlock(
  b: Prisma.SidebarBlockGetPayload<Record<string, never>>
): SidebarBlock {
  return {
    id: b.id,
    title: b.title,
    content: b.content,
    placement: b.placement,
    order: b.order,
    published: b.published,
    createdAt: toISO(b.createdAt),
    updatedAt: toISO(b.updatedAt),
  }
}

export function serializeGallery(
  g: Prisma.GalleryGetPayload<Record<string, never>>
): Gallery {
  let photos: PhotoItem[] = []
  try {
    photos = JSON.parse(g.photos || "[]")
  } catch {
    photos = []
  }
  return {
    id: g.id,
    title: g.title,
    slug: g.slug,
    description: g.description,
    coverImage: g.coverImage,
    photos,
    published: g.published,
    createdAt: toISO(g.createdAt),
    updatedAt: toISO(g.updatedAt),
  }
}

export function serializeScorer(
  s: Prisma.ScorerGetPayload<{ include: { assignments: true } }>
): Scorer {
  return {
    id: s.id,
    username: s.username,
    email: s.email,
    name: s.name,
    active: s.active,
    tournamentIds: s.assignments.map((a) => a.seriesId),
    createdAt: toISO(s.createdAt),
    updatedAt: toISO(s.updatedAt),
  }
}

export function serializeVideo(
  v: Prisma.VideoGetPayload<Record<string, never>>
): Video {
  return {
    id: v.id,
    title: v.title,
    slug: v.slug,
    description: v.description,
    source: (v.source as "youtube" | "upload") || "youtube",
    videoUrl: v.videoUrl,
    youtubeId: v.youtubeId,
    thumbnailUrl: v.thumbnailUrl,
    duration: v.duration,
    category: v.category,
    author: v.author,
    tags: v.tags,
    featured: v.featured,
    published: v.published,
    publishedAt: toISO(v.publishedAt),
    createdAt: toISO(v.createdAt),
    updatedAt: toISO(v.updatedAt),
  }
}

export function serializeLeagueAdmin(
  a: Prisma.LeagueAdminGetPayload<{ include: { assignments: true } }>
): LeagueAdmin {
  return {
    id: a.id,
    username: a.username,
    email: a.email,
    name: a.name,
    active: a.active,
    managedSeriesIds: a.assignments.map((x) => x.seriesId),
    createdAt: toISO(a.createdAt),
    updatedAt: toISO(a.updatedAt),
  }
}

export function serializeSiteAdmin(
  a: Prisma.SiteAdminGetPayload<Record<string, never>>
): SiteAdmin {
  return {
    id: a.id,
    email: a.email,
    name: a.name,
    active: a.active,
    createdAt: toISO(a.createdAt),
    updatedAt: toISO(a.updatedAt),
  }
}


export function serializeBanner(
  b: Prisma.BannerGetPayload<Record<string, never>>
): Banner {
  return {
    id: b.id,
    type: (b.type as Banner["type"]) ?? "image",
    title: b.title,
    placement: b.placement,
    order: b.order,
    published: b.published,
    startDate: b.startDate ? toISO(b.startDate) : null,
    endDate: b.endDate ? toISO(b.endDate) : null,
    impressions: b.impressions,
    clicks: b.clicks,
    weight: b.weight,
    imageUrl: b.imageUrl,
    linkUrl: b.linkUrl,
    altText: b.altText,
    adsenseClient: b.adsenseClient,
    adsenseSlot: b.adsenseSlot,
    adsenseFormat: b.adsenseFormat,
    responsive: b.responsive,
    htmlContent: b.htmlContent,
    createdAt: toISO(b.createdAt),
    updatedAt: toISO(b.updatedAt),
  }
}

export function serializeRedirect(
  r: Prisma.RedirectGetPayload<Record<string, never>>
): Redirect {
  return {
    id: r.id,
    fromPath: r.fromPath,
    toUrl: r.toUrl,
    status: r.status,
    note: r.note,
    hits: r.hits,
    createdAt: toISO(r.createdAt),
    updatedAt: toISO(r.updatedAt),
  }
}
