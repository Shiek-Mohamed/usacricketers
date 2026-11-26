/**
 * OG image generation — combines an AI-generated branded background with a
 * sharp-composited SVG text overlay (article title + site name + category
 * badge) to produce a professional 1344×768 social share card.
 *
 * Used by /api/seo/generate-og-image. The two-step approach (AI background +
 * SVG text composite) produces cards with readable text — pure AI image
 * generation can't reliably render specific title text.
 */

import ZAI from "z-ai-web-dev-sdk"
import sharp from "sharp"
import fs from "fs"
import path from "path"

/** Standard OG image dimensions. The AI SDK generates at 1344×768 (the
 *  closest supported size to the 1200×630 OG ratio). */
export const OG_WIDTH = 1344
export const OG_HEIGHT = 768

/** Category color map — matches the default categories' colors from the
 *  taxonomy migration script. Falls back to navy for unknown categories. */
const CATEGORY_COLORS: Record<string, string> = {
  news: "#1e2a5e",
  feature: "#0f766e",
  analysis: "#7c3aed",
  interview: "#b45309",
  opinion: "#be123c",
}

/** Site brand colors — used for the logo text + accent bar. */
const BRAND_COLOR = "#f59e0b" // amber — matches the site's accent
const BRAND_NAME = "usacricketers"

/** Escape a string for safe inclusion in SVG <text> content. Replaces
 *  &, <, >, " with XML entities. */
function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/** Wrap a title into lines of ~maxChars characters each, breaking on word
 *  boundaries. Returns at most maxLines lines. */
function wrapTitle(title: string, maxChars: number, maxLines: number): string[] {
  const words = title.trim().split(/\s+/)
  const lines: string[] = []
  let current = ""
  for (const word of words) {
    if (current.length === 0) {
      current = word
    } else if (current.length + 1 + word.length <= maxChars) {
      current += " " + word
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  // Cap at maxLines — truncate the last line with "…" if needed.
  if (lines.length > maxLines) {
    const truncated = lines.slice(0, maxLines)
    const last = truncated[maxLines - 1]
    if (last.length > maxChars - 1) {
      truncated[maxLines - 1] = last.slice(0, maxChars - 1) + "…"
    } else {
      truncated[maxLines - 1] = last + "…"
    }
    return truncated
  }
  return lines
}

/** Build the SVG overlay that gets composited on top of the AI-generated
 *  background. Contains:
 *    • A dark gradient at the bottom for text readability
 *    • Site name (top-left, amber)
 *    • Category badge (top-right, colored pill)
 *    • Article title (bottom-left, white, wrapped to 3 lines max)
 *
 *  The SVG is 1344×768 — same size as the background image. */
function buildOverlaySvg(opts: {
  title: string
  category?: string
}): string {
  const { title, category } = opts
  const catColor = (category && CATEGORY_COLORS[category]) || "#1e2a5e"
  const catLabel = category
    ? category.charAt(0).toUpperCase() + category.slice(1)
    : ""

  // Wrap the title into lines of ~40 chars, max 3 lines.
  const titleLines = wrapTitle(title, 40, 3)

  // Calculate the Y position for the title block — anchored to the bottom
  // with some padding. Each line is 56px tall (font-size 48 + line-height).
  const lineheight = 56
  const bottomPad = 70
  const titleBlockHeight = titleLines.length * lineheight
  const firstLineY = OG_HEIGHT - bottomPad - titleBlockHeight + 48

  // Build the title <text> elements.
  const titleTexts = titleLines
    .map((line, i) => {
      const y = firstLineY + i * lineheight
      return `      <text x="60" y="${y}" font-family="Liberation Sans, Arial, Helvetica, sans-serif" font-size="48" font-weight="bold" fill="white">${escapeXml(line)}</text>`
    })
    .join("\n")

  // Category badge — only render if a category is provided.
  const badgeWidth = 180
  const badgeX = OG_WIDTH - badgeWidth - 50
  const badgeY = 50
  const badgeText = catLabel
    ? `    <rect x="${badgeX}" y="${badgeY}" width="${badgeWidth}" height="44" rx="22" fill="${catColor}" opacity="0.92"/>
    <text x="${badgeX + badgeWidth / 2}" y="${badgeY + 28}" font-family="Liberation Sans, Arial, Helvetica, sans-serif" font-size="18" font-weight="600" fill="white" text-anchor="middle">${escapeXml(catLabel)}</text>`
    : ""

  return `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="overlay" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.25"/>
      <stop offset="50%" stop-color="#000000" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.82"/>
    </linearGradient>
    <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
  </defs>

  <!-- Full-image dark gradient (strongest at bottom for title readability) -->
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#overlay)"/>

  <!-- Top fade for the brand text + category badge -->
  <rect width="${OG_WIDTH}" height="200" fill="url(#topFade)"/>

  <!-- Amber accent bar (left edge, full height) -->
  <rect x="0" y="0" width="6" height="${OG_HEIGHT}" fill="${BRAND_COLOR}" opacity="0.9"/>

  <!-- Site name (top-left) -->
  <text x="60" y="82" font-family="Liberation Sans, Arial, Helvetica, sans-serif" font-size="30" font-weight="bold" fill="${BRAND_COLOR}">${BRAND_NAME}</text>

  <!-- Category badge (top-right) -->
${badgeText}

  <!-- Article title (bottom-left, wrapped) -->
${titleTexts}
</svg>`
}

/** Craft the prompt for the AI image generator. Produces a branded
 *  cricket-themed background that will look good behind the text overlay.
 *  The prompt avoids text (since the AI can't render specific text) and
 *  focuses on producing an atmospheric, professional background. */
function buildBackgroundPrompt(opts: {
  title: string
  category?: string
  focusKeyword?: string
}): string {
  const { category, focusKeyword } = opts

  // Base style — always professional, high quality, no text.
  const styleParts = [
    "professional sports photography style",
    "cricket stadium atmosphere",
    "dramatic lighting",
    "dark navy and emerald color palette",
    "high quality",
    "detailed",
    "no text",
    "no words",
    "no letters",
  ]

  // Category-specific mood.
  const categoryMood: Record<string, string> = {
    news: "breaking news atmosphere, dramatic stadium lights",
    feature: "cinematic wide shot, golden hour lighting over cricket field",
    analysis: "strategic tactical view, cricket pitch from above with field positions",
    interview: "intimate portrait setting, soft focus cricket equipment background",
    opinion: "dramatic silhouette of cricket player against sunset sky",
  }
  if (category && categoryMood[category]) {
    styleParts.unshift(categoryMood[category])
  }

  // If the article has a focus keyword, weave it into the prompt for a more
  // topically-relevant background.
  if (focusKeyword) {
    styleParts.unshift(`theme: ${focusKeyword}`)
  }

  return styleParts.join(", ")
}

/** Build a branded gradient background SVG (1344×768) — used as a fallback
 *  when the AI image API is unreachable (e.g. on Fly.io production, where the
 *  Z.ai internal API endpoint resolves to private IPs that can't be routed).
 *
 *  Produces a professional navy gradient with a subtle amber radial glow + a
 *  faint stadium-light arc — visually distinct from a flat fill, so the
 *  branded card still looks polished without an AI background. */
function buildGradientBackgroundSvg(category?: string): string {
  const catColor = (category && CATEGORY_COLORS[category]) || "#1e2a5e"
  return `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e2a5e"/>
      <stop offset="55%" stop-color="#171f48"/>
      <stop offset="100%" stop-color="#0d1228"/>
    </linearGradient>
    <radialGradient id="glow" cx="78%" cy="22%" r="55%">
      <stop offset="0%" stop-color="${BRAND_COLOR}" stop-opacity="0.22"/>
      <stop offset="60%" stop-color="${BRAND_COLOR}" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="${BRAND_COLOR}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="catGlow" cx="20%" cy="85%" r="50%">
      <stop offset="0%" stop-color="${catColor}" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="${catColor}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#bg)"/>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#glow)"/>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#catGlow)"/>
  <!-- Faint stadium-light arc (decorative, top-right) -->
  <circle cx="${OG_WIDTH - 120}" cy="80" r="320" fill="none" stroke="#ffffff" stroke-opacity="0.04" stroke-width="2"/>
  <circle cx="${OG_WIDTH - 120}" cy="80" r="260" fill="none" stroke="#ffffff" stroke-opacity="0.03" stroke-width="2"/>
</svg>`
}

/** Generate a complete OG image — AI background + SVG text overlay composited
 *  via sharp. Saves the final PNG to `outputPath` and returns the public URL.
 *
 *  Tries the AI image API first for a rich photographic background. If the API
 *  is unreachable (network/DNS — common on Fly.io where the Z.ai endpoint
 *  resolves to private IPs), falls back to a branded gradient background so the
 *  feature ALWAYS produces a valid, professional social card. The `fallback`
 *  flag in the result indicates which path was used. */
export async function generateOgImage(opts: {
  title: string
  slug: string
  category?: string
  focusKeyword?: string
  outputPath: string
}): Promise<{ url: string; prompt: string; fallback?: boolean }> {
  const { title, slug, category, focusKeyword, outputPath } = opts

  // 1. Try the AI background via the Z.ai SDK.
  const prompt = buildBackgroundPrompt({ title, category, focusKeyword })
  let bgBuffer: Buffer | null = null
  let usedFallback = false
  try {
    const zai = await ZAI.create()
    const response = await zai.images.generations.create({
      prompt,
      size: "1344x768",
    })
    if (response.data && response.data[0] && response.data[0].base64) {
      bgBuffer = Buffer.from(response.data[0].base64, "base64")
    }
  } catch (e) {
    // AI API unreachable / errored — fall back to a branded gradient below.
    console.warn("[og-image] AI background failed, using gradient fallback:", e instanceof Error ? e.message : e)
    usedFallback = true
  }

  // 2. Build the SVG overlay (title + branding) — used in both paths.
  const svg = buildOverlaySvg({ title, category })

  // 3. Ensure the output directory exists.
  const dir = path.dirname(outputPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }

  // 4. Composite. If we have an AI background, resize + overlay. Otherwise,
  //    render the gradient background SVG + the text overlay together.
  if (bgBuffer) {
    await sharp(bgBuffer)
      .resize(OG_WIDTH, OG_HEIGHT, { fit: "cover" })
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
      .png()
      .toFile(outputPath)
  } else {
    const bgSvg = buildGradientBackgroundSvg(category)
    await sharp(Buffer.from(bgSvg))
      .resize(OG_WIDTH, OG_HEIGHT)
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
      .png()
      .toFile(outputPath)
  }

  // The public URL — the /og/[slug] route handler serves the file from
  // db/og/{slug} on disk. Construct the URL directly from the slug (don't
  // string-manipulate the filesystem path — the storage location has moved
  // between public/ and db/ over time and the path no longer contains
  // "/public").
  const publicUrl = `/og/${slug}.png`

  return { url: publicUrl, prompt, fallback: usedFallback }
}
