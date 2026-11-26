// Shared type definitions for the Cricket CMS

export type MatchStatus = "upcoming" | "live" | "completed" | "abandoned"
export type MatchFormat = "Test" | "ODI" | "T20I" | "T10" | "T25" | "T30" | "T35"
export type SeriesStatus = "upcoming" | "ongoing" | "completed"

export interface BattingStat {
  matches: number
  innings: number
  runs: number
  highest: string
  average: number
  strikeRate: number
  hundreds: number
  fifties: number
  fours: number
  sixes: number
  notOuts: number
}

export interface BowlingStat {
  matches: number
  innings: number
  balls: number
  runs: number
  wickets: number
  best: string
  economy: number
  average: number
  strikeRate: number
  maidens: number
}

export interface BattingLine {
  name: string
  playerId?: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  dismissal: string
  isBatting: boolean
  isCaptain?: boolean
  isKeeper?: boolean
}

export interface BowlingLine {
  name: string
  playerId?: string
  overs: string
  maidens: number
  runs: number
  wickets: number
  economy: number
  wides: number
  noballs: number
  dots?: number
  foursConceded?: number
  sixesConceded?: number
  isBowling: boolean
}

export interface Innings {
  teamId: string
  teamShortName: string
  total: string
  totalRuns: number
  totalWickets: number
  totalOvers: string
  batting: BattingLine[]
  bowling: BowlingLine[]
  fallOfWickets: string[]
  declared: boolean
  extrasBreakdown?: {
    byes: number
    legByes: number
    wides: number
    noBalls: number
  }
  didNotBat?: { name: string; isCaptain?: boolean; isKeeper?: boolean }[]
  partnerships?: string[]
  isFollowOn?: boolean
  isSuperOver?: boolean
}

export interface Scorecard {
  innings: Innings[]
  note: string
  commentary?: { id: string; over: string; text: string; kind: string; audioUrl?: string }[]
}

// API response types mirror Prisma models but with parsed JSON fields
export interface Article {
  id: string
  title: string
  slug: string
  excerpt: string
  content: string
  imageUrl: string | null
  imageCaption: string | null
  categories: string[]
  author: string
  tags: string
  featured: boolean
  published: boolean
  publishedAt: string
  createdAt: string
  updatedAt: string
  // ─── Per-article SEO overrides (SEO Studio) ────────────────────────────
  seoTitle?: string | null
  seoDescription?: string | null
  focusKeyword?: string | null
  canonicalUrl?: string | null
  ogImageUrl?: string | null
  ogImageArticle?: string | null
  robotsIndex: boolean
  robotsFollow: boolean
  // ─── Taxonomy entities (resolved from join tables) ─────────────────────
  // `categories` above (string[] of slugs) is kept for backward compat;
  // `categoryObjects` carries the full entity for rendering archive links.
  categoryObjects?: Category[]
  tagObjects?: Tag[]
  // ─── Author entity (resolved from authorId FK) ─────────────────────────
  // `author` above (string) is kept for backward compat; `authorObject`
  // carries the full entity for rendering the byline + profile link.
  authorObject?: Author | null
}

/** A category entity. `parent` is omitted in the API response — use the
 *  flat `parentId` for hierarchy lookups. */
export interface Category {
  id: string
  name: string
  slug: string
  description: string
  color: string
  parentId: string | null
  order: number
  articleCount?: number // only populated when the API is asked for counts
  createdAt: string
  updatedAt: string
}

/** A tag entity. */
export interface Tag {
  id: string
  name: string
  slug: string
  description: string
  articleCount?: number // only populated when the API is asked for counts
  createdAt: string
  updatedAt: string
}

/** An author / contributor entity. Each author has an indexable profile
 *  page at /authors/[slug]. */
export interface Author {
  id: string
  name: string
  slug: string
  bio: string
  avatarUrl: string | null
  role: string
  twitterHandle: string | null
  websiteUrl: string | null
  articleCount?: number // only populated when the API is asked for counts
  createdAt: string
  updatedAt: string
}

/** A custom standalone page (e.g. /about, /privacy, /advertise) created by
 *  admins via the CMS. Rendered server-side at /[slug] with full SEO
 *  metadata + JSON-LD. */
export interface Page {
  id: string
  title: string
  slug: string
  content: string
  excerpt: string
  // SEO overrides
  seoTitle: string | null
  seoDescription: string | null
  focusKeyword: string | null
  canonicalUrl: string | null
  ogImageUrl: string | null
  robotsIndex: boolean
  robotsFollow: boolean
  // Navigation + status
  showInNav: boolean
  navOrder: number
  published: boolean
  publishedAt: string
  createdAt: string
  updatedAt: string
}

export interface Team {
  id: string
  name: string
  shortName: string
  country: string
  primaryColor: string
  accentColor: string
  logoUrl?: string | null
  description: string
  createdAt: string
  updatedAt: string
}

export interface Player {
  id: string
  name: string
  teamId: string
  role: string
  isCaptain: boolean
  isKeeper: boolean
  battingStyle: string
  bowlingStyle: string
  battingStats: BattingStat
  bowlingStats: BowlingStat | null
  bio: string
  imageUrl: string
  team?: Team
  createdAt: string
  updatedAt: string
}

/** A power-play over-range segment, e.g. overs 1–6 (powerPlay 1). */
export interface PowerPlaySegment {
  from: number
  to: number
}

export interface Series {
  id: string
  name: string
  shortName: string
  format: string
  season: string
  startDate: string
  endDate: string
  status: string
  description: string
  ballType: string
  category: string
  level: string
  playersPerTeam: number
  squadLimit: number
  logoUrl: string | null
  winPoints: number
  lossPoints: number
  tiePoints: number
  abandonedPoints: number
  bonusPoints: number
  rankCriteria: string
  // Group/stage structure (1 = single group / round-robin).
  numberOfGroups: number
  // Power-play configuration. powerPlayOvers is parsed from the JSON string
  // column into a PowerPlaySegment[] for the API response.
  powerPlayEnabled: boolean
  powerPlayOvers: PowerPlaySegment[]
  teams: Team[]
  createdAt: string
  updatedAt: string
}

export interface Match {
  id: string
  seriesId: string | null
  team1Id: string
  team2Id: string
  format: string
  matchNo: string
  status: string
  venue: string
  city: string
  startDate: string
  result: string
  manOfMatch: string | null
  // Match officials — comma-separated on-field umpires + TV umpire + referee.
  umpires: string
  tvUmpire: string
  referee: string
  // Toss — optional. tossWinnerId is a team id; tossDecision is "bat" or "bowl".
  tossWinnerId: string | null
  tossDecision: string | null
  weather: string | null
  scorecard: Scorecard | null
  liveStateJson: string
  team1?: Team
  team2?: Team
  series?: Series | null
  createdAt: string
  updatedAt: string
}

export type ViewKey =
  | "home"
  | "matches"
  | "match-detail"
  | "live-blog"
  | "news"
  | "article-detail"
  | "interviews"
  | "series"
  | "series-detail"
  | "bracket"
  | "teams"
  | "team-detail"
  | "players"
  | "player-detail"
  | "player-timeline"
  | "stats"
  | "rankings"
  | "player-comparison"
  | "schedule"
  | "photos"
  | "gallery-detail"
  | "videos"
  | "video-detail"
  | "search"
  | "feedback"
  | "pricing"
  | "dls"
  | "admin-dashboard"
  | "admin-login"
  | "admin-reset-password"
  | "admin-articles"
  | "admin-article-edit"
  | "admin-matches"
  | "admin-players"
  | "admin-teams"
  | "admin-series"
  | "admin-sidebar"
  | "admin-import"
  | "admin-galleries"
  | "admin-videos"
  | "admin-banners"
  | "admin-scorers"
  | "admin-league-admins"
  | "admin-feedback"
  | "live-scorer"
  | "scorer-login"
  | "scorer-landing"
  | "scorer-home"
  | "league-admin-login"
  | "league-admin-signup"
  | "league-admin-home"
  | "league-admin-series-edit"
  | "league-admin-matches"
  | "league-admin-scorers"
  | "league-admin-teams"
  | "league-admin-players"
  | "league-admin-standings"
  | "league-admin-settings"
  | "league-admin-stats"
  | "league-admin-officials"
  | "admin-import-league"
  | "admin-seo"
  | "admin-pages"
  | "admin-page-edit"

export interface NavState {
  view: ViewKey
  id: string | null
}

export interface PaginatedArticles {
  items: Article[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface SidebarBlock {
  id: string
  title: string
  content: string
  placement: string // "all" or comma-separated page types
  order: number
  published: boolean
  createdAt: string
  updatedAt: string
}

export interface PhotoItem {
  src: string
  caption: string
}

export interface Gallery {
  id: string
  title: string
  slug: string
  description: string
  coverImage: string
  photos: PhotoItem[]
  published: boolean
  createdAt: string
  updatedAt: string
}

export interface Video {
  id: string
  title: string
  slug: string
  description: string
  source: "youtube" | "upload"
  videoUrl: string
  youtubeId: string
  thumbnailUrl: string
  duration: string
  category: string
  author: string
  tags: string
  featured: boolean
  published: boolean
  publishedAt: string
  createdAt: string
  updatedAt: string
}

export function parseBattingStats(json: string): BattingStat {
  try {
    const p = JSON.parse(json || "{}")
    return {
      matches: p.matches ?? 0,
      innings: p.innings ?? 0,
      runs: p.runs ?? 0,
      highest: p.highest ?? "0",
      average: p.average ?? 0,
      strikeRate: p.strikeRate ?? 0,
      hundreds: p.hundreds ?? 0,
      fifties: p.fifties ?? 0,
      fours: p.fours ?? 0,
      sixes: p.sixes ?? 0,
      notOuts: p.notOuts ?? 0,
    }
  } catch {
    return { matches: 0, innings: 0, runs: 0, highest: "0", average: 0, strikeRate: 0, hundreds: 0, fifties: 0, fours: 0, sixes: 0, notOuts: 0 }
  }
}

export function parseBowlingStats(json: string | null | undefined): BowlingStat | null {
  if (!json) return null
  try {
    const p = JSON.parse(json || "{}")
    if (!p.wickets && !p.balls) return null
    return {
      matches: p.matches ?? 0,
      innings: p.innings ?? 0,
      balls: p.balls ?? 0,
      runs: p.runs ?? 0,
      wickets: p.wickets ?? 0,
      best: p.best ?? "0/0",
      economy: p.economy ?? 0,
      average: p.average ?? 0,
      strikeRate: p.strikeRate ?? 0,
      maidens: p.maidens ?? 0,
    }
  } catch {
    return null
  }
}

export function parseScorecard(json: string | null | undefined): Scorecard | null {
  if (!json) return null
  try {
    const p = JSON.parse(json)
    if (!p || !p.innings) return null
    return p as Scorecard
  } catch {
    return null
  }
}

/**
 * Parse the Series.powerPlayOvers JSON-string column into a PowerPlaySegment[].
 * Accepts `[{from,to},...]` or a legacy `[[from,to],...]` shape; non-array /
 * malformed values return [] so the editor always starts from a clean list.
 */
export function parsePowerPlayOvers(json: string | null | undefined): PowerPlaySegment[] {
  if (!json) return []
  try {
    const p = JSON.parse(json)
    if (!Array.isArray(p)) return []
    return p
      .map((seg: any) => {
        if (Array.isArray(seg)) return { from: Number(seg[0]) || 0, to: Number(seg[1]) || 0 }
        return { from: Number(seg?.from) || 0, to: Number(seg?.to) || 0 }
      })
      .filter((seg: PowerPlaySegment) => seg.to > 0)
  } catch {
    return []
  }
}

/**
 * Parse the Article.category column (a JSON-array string like
 * `["feature","interview"]`) into a string[]. Backward-compatible with old
 * single-string values (e.g. "news" → ["news"]) so pre-migration rows keep
 * working.
 */
export function parseCategories(raw: string | null | undefined): string[] {
  if (!raw) return []
  const trimmed = raw.trim()
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.filter((s) => typeof s === "string" && s.length > 0)
      }
    } catch {
      /* fall through to single-string handling */
    }
  }
  // Legacy: a bare category string like "news".
  return trimmed ? [trimmed] : []
}

/* ------------------------------ Scorer add-on ------------------------------ */

/** A site administrator account (Tier 1). Full god-mode CMS access. */
export interface SiteAdmin {
  id: string
  email: string
  name: string
  active: boolean
  createdAt: string
  updatedAt: string
}

/** A scorer account (live-scoring operator). Scoped to tournaments via Series. */
export interface Scorer {
  id: string
  username: string
  email: string | null
  name: string
  active: boolean
  tournamentIds: string[]
  createdAt: string
  updatedAt: string
}

/** Public-facing scorer session returned by the login API (no password hash). */
export interface ScorerSession {
  scorer: {
    id: string
    name: string
    username: string
  }
  token: string
  tournamentIds: string[]
}

/* ------------------------------ League admin ------------------------------ */

/** A league administrator account (Tier 3). Scoped to their own leagues. */
export interface LeagueAdmin {
  id: string
  username: string
  email: string | null
  name: string
  active: boolean
  managedSeriesIds: string[]
  createdAt: string
  updatedAt: string
}

/** Public-facing league-admin session returned by the login API. */
export interface LeagueAdminSession {
  admin: {
    id: string
    name: string
    username: string
  }
  token: string
  managedSeriesIds: string[]
}

/* --------------------------------- Banners -------------------------------- */

export type BannerType = "image" | "adsense" | "html"

export interface Banner {
  id: string
  type: BannerType
  title: string
  placement: string
  order: number
  published: boolean
  startDate: string | null
  endDate: string | null
  impressions: number
  clicks: number
  weight: number

  // type="image"
  imageUrl: string | null
  linkUrl: string | null
  altText: string | null

  // type="adsense"
  adsenseClient: string | null
  adsenseSlot: string | null
  adsenseFormat: string | null
  responsive: boolean

  // type="html"
  htmlContent: string | null

  createdAt: string
  updatedAt: string
}

// ─── League import (Task 11) ────────────────────────────────────────────
// The JSON schema accepted by /api/admin/import-league. Admins upload
// a JSON file matching this shape; the importer parses + loads the data.

export interface ImportedLeague {
  name: string
  shortName?: string
  format?: string // "T20" | "ODI" | "Test" | "T10" — defaults to "T20"
  season?: string // defaults to current year
  startDate?: string // ISO date — defaults to today
  endDate?: string // ISO date — optional
  description?: string // optional
}

export interface ImportedPlayer {
  name: string
  role?: string // defaults to "Batsman"
  isCaptain?: boolean // defaults to false
  isKeeper?: boolean // defaults to false
  battingStyle?: string // defaults to "Right-hand bat"
  bowlingStyle?: string // defaults to ""
  imageUrl?: string // defaults to ""
  bio?: string // defaults to ""
}

export interface ImportedTeam {
  name: string
  shortName: string // 3-6 chars, used as the unique identity within the league
  primaryColor?: string // hex; defaults to "#1e3a8a" (will be overridden to non-blue if possible)
  accentColor?: string // hex; defaults to "#f59e0b"
  country?: string // defaults to ""
  description?: string // defaults to ""
  players?: ImportedPlayer[] // optional — can be empty if only fixtures are being imported
}

export interface ImportedMatch {
  matchNo?: string // defaults to "1st Match"
  format?: string // defaults to the league format
  team1ShortName: string // references ImportedTeam.shortName
  team2ShortName: string
  venue?: string // defaults to ""
  city?: string // defaults to ""
  startDate: string // ISO datetime — required
  status?: string // "upcoming" | "live" | "completed" | "abandoned" — defaults to "upcoming"
  result?: string // free-text result string for completed matches — defaults to ""
  manOfMatch?: string // optional player name
  scorecard?: Scorecard // our native Scorecard JSON for completed matches — optional
}

export interface ImportedLeagueData {
  league: ImportedLeague
  teams: ImportedTeam[]
  matches?: ImportedMatch[] // optional — can import teams-only
}

/* ─────────────────────────────── SEO Studio ─────────────────────────────── */

/** A single article's SEO audit row — used by the SEO Studio Audit tab. */
export interface SeoAuditRow {
  id: string
  title: string
  slug: string
  published: boolean
  publishedAt: string
  category: string
  // Resolved (effective) SEO values — override-or-fallback so the audit
  // table can grade each article by what will actually be rendered.
  effectiveTitle: string
  effectiveDescription: string
  effectiveImage: string | null
  focusKeyword: string | null
  hasCanonical: boolean
  robotsIndex: boolean
  // Counts of issues found (used for the dashboard headline numbers).
  issues: {
    missingTitle: boolean
    titleTooLong: boolean
    titleTooShort: boolean
    missingDescription: boolean
    descriptionTooLong: boolean
    descriptionTooShort: boolean
    missingImage: boolean
    missingFocusKeyword: boolean
    noindex: boolean
    noInternalLinks: boolean
  }
  // 0–100 SEO score (higher = better). Derived from the issue list — each
  // issue deducts a weighted amount.
  score: number
}

/** Aggregate counts for the SEO Studio dashboard header. */
export interface SeoAuditSummary {
  totalArticles: number
  publishedArticles: number
  draftArticles: number
  noindexArticles: number
  missingTitle: number
  missingDescription: number
  missingImage: number
  missingFocusKeyword: number
  missingInternalLinks: number
  avgScore: number
  // Histogram buckets: [0-20, 21-40, 41-60, 61-80, 81-100]
  scoreBuckets: number[]
  recentRows: SeoAuditRow[]
  worstRows: SeoAuditRow[]
}

/** Result of running the SEO analyzer on a single article draft. */
export interface SeoAnalysisResult {
  score: number
  issues: {
    missingTitle: boolean
    titleTooLong: boolean
    titleTooShort: boolean
    missingDescription: boolean
    descriptionTooLong: boolean
    descriptionTooShort: boolean
    missingImage: boolean
    missingFocusKeyword: boolean
    keywordNotInTitle: boolean
    keywordNotInDescription: boolean
    keywordNotInSlug: boolean
    keywordNotInContent: boolean
    keywordNotInHeadings: boolean
    contentTooShort: boolean
    noInternalLinks: boolean
    brokenInternalLinks: boolean
  }
  // Human-readable list of suggestions for the editor.
  suggestions: { severity: "good" | "warning" | "bad"; message: string }[]
  // Effective values used during the analysis.
  effectiveTitle: string
  effectiveDescription: string
  effectiveImage: string | null
  // Lengths (for the live character counter UI).
  titleLength: number
  descriptionLength: number
  wordCount: number
  // ─── Internal links analysis ──────────────────────────────────────────
  // All internal links found in the content, with their type + validity.
  // `valid` is null when the analyzer ran without DB access (e.g. the
  // client-side analyzer); the server-side analyzer sets it to true/false.
  internalLinks: InternalLink[]
  // Internal URLs that don't resolve to published content. Surfaced as a
  // "broken links" issue + shown in the editor with a fix suggestion.
  brokenLinks: string[]
  // Suggested articles to link to — related by shared tags/categories/
  // focus keyword, excluding articles already linked + the current article.
  // Empty when the analyzer ran without DB access.
  suggestedLinks: SuggestedLink[]
  // Total count of internal links found (separate from the array so the
  // client can show a number even when the array is empty).
  internalLinkCount: number
}

/** A single internal link found in the article content. */
export interface InternalLink {
  /** Raw URL as it appears in the markdown (e.g. "/news/india-t20-final"). */
  url: string
  /** Link type — derived from the URL path prefix. */
  type: "article" | "category" | "tag" | "author" | "match" | "player" | "team" | "series" | "other"
  /** Slug extracted from the URL (e.g. "india-t20-final" for /news/india-t20-final). */
  slug: string
  /** Anchor text of the link (the visible text inside `[...]`). */
  text: string
  /** True when the link resolves to published content; false when it 404s;
   *  null when the analyzer didn't have DB access to check. */
  valid: boolean | null
}

/** A suggested article to link to from the current article. */
export interface SuggestedLink {
  id: string
  title: string
  slug: string
  /** Markdown link snippet ready to paste into the content:
   *  `[Article Title](/news/slug)`. */
  markdown: string
  /** Why this article was suggested (e.g. "3 shared tags", "same category"). */
  reason: string
  /** Score used for ranking — higher = more relevant. */
  score: number
  /** The article's hero image (for a thumbnail preview in the UI). */
  imageUrl: string | null
  publishedAt: string
}

/** A 301/302 redirect rule. */
export interface Redirect {
  id: string
  fromPath: string
  toUrl: string
  status: number
  note: string
  hits: number
  createdAt: string
  updatedAt: string
}

/** Shape of the global SEO settings object returned by /api/seo/settings. */
export interface SeoSettings {
  siteName: string
  siteTitleTemplate: string // e.g. "%s — usacricketers"
  defaultOgImage: string
  twitterHandle: string // e.g. "@usacricketers"
  organizationName: string
  organizationLogo: string
  organizationSameAs: string // JSON array of social URLs
  robotsTxtRaw: string
  googleSiteVerification: string
  bingSiteVerification: string
  facebookAppId: string
  defaultLocale: string
}
