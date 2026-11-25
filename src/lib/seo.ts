/**
 * SEO analysis + scoring helpers — shared between the SEO Studio audit
 * endpoint (`/api/seo/audit`) and the per-article analyzer
 * (`/api/seo/analyze`). Pure functions, no DB access — pass in the article
 * fields, get back an analysis result.
 *
 * Scoring is a simple weighted model: each issue deducts a fixed number of
 * points from a starting score of 100. The deduction weights are tuned so
 * that a typical well-optimized article scores 80+ and a missing-everything
 * article scores ~20. The numbers are deliberately documented here so the
 * SEO Studio UI can show what's contributing to the score.
 */

import type { SeoAnalysisResult, SeoAuditRow, SeoSettings, InternalLink } from "./types"
import type { Prisma } from "@prisma/client"

// ─── Length thresholds (in characters) ────────────────────────────────────
export const TITLE_MIN = 30
export const TITLE_MAX = 60
export const DESC_MIN = 70
export const DESC_MAX = 160
// Content-length threshold for "thin content" (in words). 300 words is the
// commonly-cited minimum for a substantive article.
export const CONTENT_MIN_WORDS = 300

// ─── Default site-wide SEO settings (used when no SiteSetting row exists) ─
export const DEFAULT_SEO_SETTINGS: SeoSettings = {
  siteName: "usacricketers",
  siteTitleTemplate: "%s — usacricketers",
  defaultOgImage: "/og-default.png",
  twitterHandle: "@usacricketers",
  organizationName: "USA Cricketers",
  organizationLogo: "/logo.svg",
  organizationSameAs: JSON.stringify([
    "https://twitter.com/usacricketers",
    "https://www.youtube.com/@usacricketers",
    "https://www.instagram.com/usacricketers",
  ]),
  // Default robots.txt — references the sitemap with a relative URL so it
  // works on any deployment domain. Admins can override via SEO Studio.
  robotsTxtRaw: [
    "User-agent: *",
    "Allow: /",
    "",
    "# Block admin/scorer/league-admin private areas",
    "Disallow: /admin-",
    "Disallow: /?view=admin-",
    "Disallow: /?view=scorer-",
    "Disallow: /?view=league-admin-",
    "",
    "Sitemap: /sitemap.xml",
  ].join("\n"),
  googleSiteVerification: "",
  bingSiteVerification: "",
  facebookAppId: "",
  defaultLocale: "en_US",
}

// ─── SiteSetting keys (used by /api/seo/settings) ─────────────────────────
export const SEO_SETTING_KEYS = [
  "siteName",
  "siteTitleTemplate",
  "defaultOgImage",
  "twitterHandle",
  "organizationName",
  "organizationLogo",
  "organizationSameAs",
  "robotsTxtRaw",
  "googleSiteVerification",
  "bingSiteVerification",
  "facebookAppId",
  "defaultLocale",
] as const

export type SeoSettingKey = (typeof SEO_SETTING_KEYS)[number]

/** Build a `SeoSettings` object from a list of {key,value} SiteSetting rows,
 *  applying defaults for any missing key. */
export function buildSeoSettings(
  rows: { key: string; value: string }[],
): SeoSettings {
  const map = new Map(rows.map((r) => [r.key, r.value]))
  const out: SeoSettings = { ...DEFAULT_SEO_SETTINGS }
  for (const k of SEO_SETTING_KEYS) {
    const v = map.get(k)
    if (v !== undefined && v !== "") (out as Record<string, string>)[k] = v
  }
  return out
}

/** Apply the site title template, e.g. "%s — usacricketers" → "My Title —
 *  usacricketers". If the template has no %s placeholder, append the title
 *  with a separator. */
export function applyTitleTemplate(
  title: string,
  template: string,
): string {
  if (!template) return title
  if (template.includes("%s")) return template.replace("%s", title)
  return `${title} — ${template}`
}

// ─── Effective-value resolution ───────────────────────────────────────────
// For any given article, the "effective" SEO value is the override if set,
// otherwise falls back to the article's own field (title/excerpt/imageUrl).
// Used by both the audit (server-side) and the renderer (SeoMeta component).

export function effectiveTitle(a: {
  title: string
  seoTitle?: string | null
}): string {
  return (a.seoTitle && a.seoTitle.trim()) || a.title || ""
}

export function effectiveDescription(a: {
  excerpt: string
  seoDescription?: string | null
}): string {
  return (a.seoDescription && a.seoDescription.trim()) || a.excerpt || ""
}

export function effectiveImage(a: {
  imageUrl?: string | null
  ogImageUrl?: string | null
  ogImageArticle?: string | null
}): string | null {
  if (a.ogImageArticle && a.ogImageArticle.trim()) return a.ogImageArticle
  if (a.ogImageUrl && a.ogImageUrl.trim()) return a.ogImageUrl
  return a.imageUrl ?? null
}

// ─── Issue detection ──────────────────────────────────────────────────────
// Each detector returns true if the issue IS present (so the audit can tally
// them). The analyzer (single-article) returns the same booleans for the
// live preview UI.

interface AnalyzeInput {
  title: string
  excerpt: string
  content: string
  slug: string
  imageUrl?: string | null
  seoTitle?: string | null
  seoDescription?: string | null
  focusKeyword?: string | null
  ogImageUrl?: string | null
  ogImageArticle?: string | null
  canonicalUrl?: string | null
  robotsIndex?: boolean
}

/** Strip markdown to plain text for length/keyword analysis. Handles common
 *  markdown syntax: headings, bold, italic, links, images, code blocks. */
export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ") // fenced code blocks
    .replace(/`[^`]*`/g, " ") // inline code
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ") // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // links — keep anchor text
    .replace(/^#{1,6}\s+/gm, "") // headings
    .replace(/\*\*([^*]+)\*\*/g, "$1") // bold
    .replace(/\*([^*]+)\*/g, "$1") // italic
    .replace(/__([^_]+)__/g, "$1") // bold alt
    .replace(/_{1}([^_]+)_{1}/g, "$1") // italic alt
    .replace(/^\s*[-*+]\s+/gm, "") // list markers
    .replace(/^\s*\d+\.\s+/gm, "") // numbered list
    .replace(/^\s*>\s+/gm, "") // blockquotes
    .replace(/\n{2,}/g, "\n")
    .trim()
}

/** Count words in a plain-text string. */
export function countWords(text: string): number {
  const t = text.trim()
  if (!t) return 0
  return t.split(/\s+/).filter(Boolean).length
}

/** Extract H1/H2/H3 heading text from markdown for keyword-in-headings check. */
export function extractHeadings(md: string): string {
  const lines = md.split("\n")
  const headings: string[] = []
  for (const line of lines) {
    const m = line.match(/^#{1,3}\s+(.*)$/)
    if (m) headings.push(m[1].toLowerCase())
  }
  return headings.join(" | ")
}

/** Check whether an internal link (to /news/, /matches/, etc.) appears in the
 *  content — used by the noInternalLinks check. */
export function hasInternalLink(md: string): boolean {
  return /\]\((\/news\/|\/matches\/|\/players\/|\/teams\/|\/authors\/|\/league\/|\/?view=)/i.test(md)
}

/** Classify an internal URL by its path prefix → link type. Used by
 *  extractInternalLinks to tag each link, and by the validity checker to
 *  know which DB table to look up. */
export function linkTypeFromUrl(url: string): InternalLink["type"] {
  if (url.startsWith("/news/category/")) return "category"
  if (url.startsWith("/news/tag/")) return "tag"
  if (url.startsWith("/news/")) return "article"
  if (url.startsWith("/authors/")) return "author"
  if (url.startsWith("/matches/")) return "match"
  if (url.startsWith("/players/")) return "player"
  if (url.startsWith("/teams/")) return "team"
  if (url.startsWith("/league/")) return "series"
  return "other"
}

/** Extract the slug from an internal URL — strips the path prefix.
 *  e.g. "/news/india-t20-final" → "india-t20-final",
 *  "/authors/jane-doe" → "jane-doe", "/news/category/news" → "news". */
export function slugFromInternalUrl(url: string): string {
  // Strip query string + hash first.
  const path = url.split("?")[0].split("#")[0]
  // Match the longest known prefix + capture the slug.
  const m = path.match(
    /^\/(?:news\/(?:category\/|tag\/)?|authors\/|matches\/|players\/|teams\/|league\/)([^/]+)$/,
  )
  return m ? decodeURIComponent(m[1]) : ""
}

/** Extract all internal links from markdown content. Returns one entry per
 *  link, with the URL, type, slug, + anchor text. Used by the SEO analyzer
 *  to populate the `internalLinks` array + detect broken links.
 *
 *  Handles both markdown link syntax `[text](/path)` and inline HTML
 *  `<a href="/path">text</a>`. Bare URLs (/news/foo) in plain text are NOT
 *  matched — markdown link syntax is the canonical form. */
export function extractInternalLinks(md: string): InternalLink[] {
  if (!md) return []
  const links: InternalLink[] = []
  const seen = new Set<string>()

  // Markdown links: [text](url) or [text](url "title")
  // Negative lookbehind on `!` so we don't match images `![alt](url)`.
  const mdLinkRe = /(?<!\!)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  let m: RegExpExecArray | null
  while ((m = mdLinkRe.exec(md)) !== null) {
    const text = m[1]
    let url = m[2]
    // Only internal links — must start with `/` (relative) or the site's
    // own origin. Skip external http(s) links + anchors (#foo) + mailto.
    if (!url.startsWith("/")) {
      // Strip the origin if it's an absolute URL to the same site.
      const originMatch = url.match(/^https?:\/\/[^/]+(\/.*)$/)
      if (!originMatch) continue
      url = originMatch[1]
    }
    // Skip pure anchors + query-only links.
    if (url === "/" || url.startsWith("/#") || url.startsWith("#")) continue
    // Skip ?view=... SPA links (they're not indexable archive pages).
    if (url.startsWith("/?") || url.includes("?view=")) continue
    // Dedup by URL (keep the first occurrence's text).
    if (seen.has(url)) continue
    seen.add(url)
    const type = linkTypeFromUrl(url)
    const slug = slugFromInternalUrl(url)
    links.push({ url, type, slug, text, valid: null })
  }

  // Inline HTML links: <a href="/path">text</a>
  const htmlLinkRe = /<a\s+[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi
  while ((m = htmlLinkRe.exec(md)) !== null) {
    let url = m[1]
    const text = m[2]
    if (!url.startsWith("/")) {
      const originMatch = url.match(/^https?:\/\/[^/]+(\/.*)$/)
      if (!originMatch) continue
      url = originMatch[1]
    }
    if (url === "/" || url.startsWith("/#") || url.startsWith("#")) continue
    if (url.startsWith("/?") || url.includes("?view=")) continue
    if (seen.has(url)) continue
    seen.add(url)
    const type = linkTypeFromUrl(url)
    const slug = slugFromInternalUrl(url)
    links.push({ url, type, slug, text, valid: null })
  }

  return links
}

/** Lowercase, trim, multi-space-normalize a keyword for comparison. */
function normalizeKw(kw: string): string {
  return kw.toLowerCase().trim().replace(/\s+/g, " ")
}

// ─── The analyzer (single article) ────────────────────────────────────────

export function analyzeArticle(input: AnalyzeInput): SeoAnalysisResult {
  const title = effectiveTitle(input)
  const description = effectiveDescription(input)
  const image = effectiveImage(input)
  const focusKeyword = (input.focusKeyword || "").trim()
  const kwLower = normalizeKw(focusKeyword)

  const plainContent = stripMarkdown(input.content || "")
  const wordCount = countWords(plainContent)
  const headings = extractHeadings(input.content || "")
  const slugLower = (input.slug || "").toLowerCase()

  // Extract internal links from the content. The `valid` field is null
  // here — the API route fills it in via DB lookups.
  const internalLinks = extractInternalLinks(input.content || "")
  const internalLinkCount = internalLinks.length
  // brokenLinks is empty here — the API route populates it after checking
  // each link's validity against the DB.
  const brokenLinks: string[] = []

  const issues: SeoAnalysisResult["issues"] = {
    missingTitle: !title,
    titleTooLong: title.length > TITLE_MAX,
    titleTooShort: !!title && title.length < TITLE_MIN,
    missingDescription: !description,
    descriptionTooLong: description.length > DESC_MAX,
    descriptionTooShort: !!description && description.length < DESC_MIN,
    missingImage: !image,
    missingFocusKeyword: !focusKeyword,
    keywordNotInTitle: !!focusKeyword && !title.toLowerCase().includes(kwLower),
    keywordNotInDescription:
      !!focusKeyword && !description.toLowerCase().includes(kwLower),
    keywordNotInSlug: !!focusKeyword && !slugLower.includes(kwLower),
    keywordNotInContent:
      !!focusKeyword && !plainContent.toLowerCase().includes(kwLower),
    keywordNotInHeadings:
      !!focusKeyword && !headings.includes(kwLower),
    contentTooShort: wordCount < CONTENT_MIN_WORDS,
    noInternalLinks: internalLinkCount === 0,
    // brokenInternalLinks is set to false here — the API route updates it
    // after running DB validity checks. The pure-function analyzer can't
    // know which links are broken.
    brokenInternalLinks: false,
  }

  // ─── Weighted scoring ──────────────────────────────────────────────────
  // Start at 100, deduct by weight. Weights chosen so:
  //   - Critical SEO basics (title/desc/keyword/image) each deduct 12-15
  //   - Length issues deduct 6-8
  //   - Keyword placement issues deduct 5-7
  //   - Content/links deduct 4-5
  let score = 100
  const DEDUCT: Record<keyof SeoAnalysisResult["issues"], number> = {
    missingTitle: 18,
    titleTooLong: 6,
    titleTooShort: 4,
    missingDescription: 15,
    descriptionTooLong: 6,
    descriptionTooShort: 4,
    missingImage: 12,
    missingFocusKeyword: 10,
    keywordNotInTitle: 7,
    keywordNotInDescription: 5,
    keywordNotInSlug: 5,
    keywordNotInContent: 7,
    keywordNotInHeadings: 5,
    contentTooShort: 5,
    noInternalLinks: 4,
    brokenInternalLinks: 6, // broken links hurt SEO + UX — bigger penalty than missing
  }
  ;(Object.keys(DEDUCT) as (keyof typeof DEDUCT)[]).forEach((k) => {
    if (issues[k]) score -= DEDUCT[k]
  })
  score = Math.max(0, Math.min(100, score))

  // ─── Human-readable suggestions ────────────────────────────────────────
  const suggestions: SeoAnalysisResult["suggestions"] = []
  const push = (
    cond: boolean,
    severity: "good" | "warning" | "bad",
    message: string,
  ) => {
    if (cond) suggestions.push({ severity, message })
  }
  push(issues.missingTitle, "bad", "Add a title — articles without one can't be ranked.")
  push(!issues.missingTitle && !issues.titleTooLong && !issues.titleTooShort, "good", `Title length is good (${title.length} chars).`)
  push(issues.titleTooLong, "warning", `Title is too long (${title.length} > ${TITLE_MAX}) — Google may truncate it.`)
  push(issues.titleTooShort, "warning", `Title is short (${title.length} < ${TITLE_MIN}) — add more descriptive words.`)
  push(issues.missingDescription, "bad", "Add a meta description — without one Google auto-generates one from page content.")
  push(!issues.missingDescription && !issues.descriptionTooLong && !issues.descriptionTooShort, "good", `Meta description length is good (${description.length} chars).`)
  push(issues.descriptionTooLong, "warning", `Meta description is too long (${description.length} > ${DESC_MAX}) — Google may cut it off.`)
  push(issues.descriptionTooShort, "warning", `Meta description is short (${description.length} < ${DESC_MIN}) — aim for ~120-155 chars.`)
  push(issues.missingImage, "warning", "Add a hero image or OG image — social shares without an image get fewer clicks.")
  push(issues.missingFocusKeyword, "warning", "Set a focus keyword — the scorecard uses it to check placement throughout the article.")
  if (focusKeyword) {
    push(!issues.keywordNotInTitle, "good", "Focus keyword appears in the SEO title.")
    push(issues.keywordNotInTitle, "bad", "Focus keyword is missing from the SEO title.")
    push(!issues.keywordNotInDescription, "good", "Focus keyword appears in the meta description.")
    push(issues.keywordNotInDescription, "warning", "Focus keyword is missing from the meta description.")
    push(!issues.keywordNotInSlug, "good", "Focus keyword appears in the URL slug.")
    push(issues.keywordNotInSlug, "warning", "Focus keyword is missing from the URL slug.")
    push(!issues.keywordNotInContent, "good", "Focus keyword appears in the article body.")
    push(issues.keywordNotInContent, "bad", "Focus keyword is missing from the article body.")
    push(!issues.keywordNotInHeadings, "good", "Focus keyword appears in at least one heading.")
    push(issues.keywordNotInHeadings, "warning", "Focus keyword is missing from all H2/H3 headings — add a section heading using it.")
  }
  push(!issues.contentTooShort, "good", `Content length is good (${wordCount} words).`)
  push(issues.contentTooShort, "warning", `Content is short (${wordCount} < ${CONTENT_MIN_WORDS} words) — Google favors longer, more substantive articles.`)
  if (internalLinkCount === 0) {
    push(true, "warning", "Add at least one internal link — links to related articles improve crawlability + engagement.")
  } else {
    push(true, "good", `Content has ${internalLinkCount} internal link${internalLinkCount === 1 ? "" : "s"}.`)
  }

  return {
    score,
    issues,
    suggestions,
    effectiveTitle: title,
    effectiveDescription: description,
    effectiveImage: image,
    titleLength: title.length,
    descriptionLength: description.length,
    wordCount,
    internalLinks,
    brokenLinks,
    suggestedLinks: [], // populated by the API route (needs DB access)
    internalLinkCount,
  }
}

// ─── Audit-row builder (used by /api/seo/audit) ───────────────────────────

/** Build a compact audit row from a Prisma Article row. Includes only the
 *  issue subset we surface in the audit dashboard (not the full keyword
 *  placement analysis — that's reserved for the per-article analyzer). */
export function buildAuditRow(
  a: Prisma.ArticleGetPayload<Record<string, never>>,
): SeoAuditRow {
  const title = effectiveTitle(a)
  const description = effectiveDescription(a)
  const image = effectiveImage(a)
  const focusKeyword = (a.focusKeyword || "").trim()
  // Check the article content for any internal links. Uses the lightweight
  // regex check (not the full extractInternalLinks) since the audit just
  // needs a boolean for the dashboard headline number.
  const hasLinks = hasInternalLink(a.content || "")

  const issues: SeoAuditRow["issues"] = {
    missingTitle: !title,
    titleTooLong: title.length > TITLE_MAX,
    titleTooShort: !!title && title.length < TITLE_MIN,
    missingDescription: !description,
    descriptionTooLong: description.length > DESC_MAX,
    descriptionTooShort: !!description && description.length < DESC_MIN,
    missingImage: !image,
    missingFocusKeyword: !focusKeyword,
    noindex: a.robotsIndex === false,
    noInternalLinks: !hasLinks,
  }

  // Compact scoring for the audit — same weights as the analyzer, minus the
  // per-keyword-placement checks (which require the full content).
  let score = 100
  const DEDUCT: Record<keyof SeoAuditRow["issues"], number> = {
    missingTitle: 18,
    titleTooLong: 6,
    titleTooShort: 4,
    missingDescription: 15,
    descriptionTooLong: 6,
    descriptionTooShort: 4,
    missingImage: 12,
    missingFocusKeyword: 10,
    noindex: 30, // big penalty — noindex means it won't be indexed at all
    noInternalLinks: 4,
  }
  ;(Object.keys(DEDUCT) as (keyof typeof DEDUCT)[]).forEach((k) => {
    if (issues[k]) score -= DEDUCT[k]
  })
  score = Math.max(0, Math.min(100, score))

  return {
    id: a.id,
    title: a.title,
    slug: a.slug,
    published: a.published,
    publishedAt: a.publishedAt instanceof Date
      ? a.publishedAt.toISOString()
      : String(a.publishedAt),
    category: a.category,
    effectiveTitle: title,
    effectiveDescription: description,
    effectiveImage: image,
    focusKeyword: focusKeyword || null,
    hasCanonical: !!a.canonicalUrl,
    robotsIndex: a.robotsIndex,
    issues,
    score,
  }
}

/** Score → color class for Tailwind UIs (audit table, analyzer meter). */
export function scoreColor(score: number): string {
  if (score >= 80) return "text-emerald-600 bg-emerald-50 ring-emerald-200"
  if (score >= 60) return "text-amber-600 bg-amber-50 ring-amber-200"
  if (score >= 40) return "text-orange-600 bg-orange-50 ring-orange-200"
  return "text-red-600 bg-red-50 ring-red-200"
}

/** Score → short label ("Good", "OK", "Fair", "Poor"). */
export function scoreLabel(score: number): string {
  if (score >= 80) return "Good"
  if (score >= 60) return "OK"
  if (score >= 40) return "Fair"
  return "Poor"
}
