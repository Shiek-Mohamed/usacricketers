/**
 * Shared taxonomy write helpers — used by /api/articles POST + PUT to
 * normalize + persist the category/tag associations for an article.
 *
 * Editors send `categories: string[]` (slugs) and `tags: string[]` (slugs
 * or raw names — auto-slugified). Each value is resolved to a Category /
 * Tag entity (creating one if it doesn't exist), then written to the
 * ArticleCategory / ArticleTag join tables.
 *
 * The legacy `Article.category` (JSON-array string) and `Article.tags`
 * (CSV string) columns are kept in sync so existing code that reads them
 * directly keeps working.
 */

import { db } from "./db"

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80)
}

function titleCase(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
}

/**
 * Resolve a list of category slugs (or raw names — auto-slugified) into
 * Category entity IDs, creating any that don't exist. Returns the IDs +
 * the de-duplicated slug list (for writing back to the legacy `category`
 * column).
 *
 * Tags work the same way but with Tag entities — see resolveTags.
 */
export async function resolveCategoryIds(
  input: string[] | undefined | null,
): Promise<{ ids: string[]; slugs: string[] }> {
  if (!input || !Array.isArray(input) || input.length === 0) {
    return { ids: [], slugs: [] }
  }
  const slugs: string[] = []
  const seen = new Set<string>()
  for (const raw of input) {
    const slug = slugify(raw)
    if (slug && !seen.has(slug)) {
      seen.add(slug)
      slugs.push(slug)
    }
  }
  if (slugs.length === 0) return { ids: [], slugs }

  // Upsert each slug → Category entity. Use upsert so missing categories
  // are auto-created (editors can type a new category name in the editor
  // and it materializes on save).
  const ids: string[] = []
  for (const slug of slugs) {
    const c = await db.category.upsert({
      where: { slug },
      create: {
        slug,
        name: titleCase(slug.replace(/-/g, " ")),
        order: 100, // non-default categories sort last
      },
      update: {},
      select: { id: true },
    })
    ids.push(c.id)
  }
  return { ids, slugs }
}

/** Same as resolveCategoryIds but for Tag entities. */
export async function resolveTagIds(
  input: string[] | undefined | null,
): Promise<{ ids: string[]; slugs: string[] }> {
  if (!input || !Array.isArray(input) || input.length === 0) {
    return { ids: [], slugs: [] }
  }
  const slugs: string[] = []
  const seen = new Set<string>()
  // Preserve original-name → slug map so we can store the user's preferred
  // casing in the Tag.name (e.g. "T20 World Cup" not "T20 World Cup"
  // auto-title-cased from "t20-world-cup").
  const nameBySlug = new Map<string, string>()
  for (const raw of input) {
    const trimmed = String(raw).trim()
    if (!trimmed) continue
    const slug = slugify(trimmed)
    if (slug && !seen.has(slug)) {
      seen.add(slug)
      slugs.push(slug)
      // Preserve case if the user typed mixed case, else title-case.
      const hasCase = /[A-Z]/.test(trimmed)
      nameBySlug.set(slug, hasCase ? trimmed : titleCase(trimmed.replace(/-/g, " ")))
    }
  }
  if (slugs.length === 0) return { ids: [], slugs }

  const ids: string[] = []
  for (const slug of slugs) {
    const name = nameBySlug.get(slug) || titleCase(slug.replace(/-/g, " "))
    const t = await db.tag.upsert({
      where: { slug },
      create: { slug, name },
      update: {}, // don't overwrite an existing tag's name
      select: { id: true },
    })
    ids.push(t.id)
  }
  return { ids, slugs }
}

/**
 * Sync the join tables for a saved article. Replaces all existing
 * ArticleCategory / ArticleTag rows for the article with the new set.
 * Call AFTER the article row is created/updated so we have its ID.
 */
export async function syncArticleTaxonomy(
  articleId: string,
  categoryIds: string[],
  tagIds: string[],
): Promise<void> {
  // Replace category joins — delete existing, then create the new set.
  await db.articleCategory.deleteMany({ where: { articleId } })
  if (categoryIds.length > 0) {
    await db.articleCategory.createMany({
      data: categoryIds.map((categoryId) => ({ articleId, categoryId })),
      skipDuplicates: true,
    })
  }
  // Replace tag joins.
  await db.articleTag.deleteMany({ where: { articleId } })
  if (tagIds.length > 0) {
    await db.articleTag.createMany({
      data: tagIds.map((tagId) => ({ articleId, tagId })),
      skipDuplicates: true,
    })
  }
}

/** Parse a legacy CSV tags string ("india, australia, kohli") into a
 *  string[] of trimmed names. Used when an old client POSTs the legacy
 *  `tags: string` field instead of the new `tags: string[]`. */
export function parseTagsCsv(csv: string | undefined | null): string[] {
  if (!csv) return []
  return csv
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
}

/**
 * Resolve an author reference (slug, ID, or raw name) into an Author entity
 * ID. Returns `{ id, name, slug }` or `null` when no author was provided.
 *
 * Accepts:
 *   • `authorId: string`  — explicit entity ID (preferred)
 *   • `authorSlug: string` — slug lookup (creates entity if missing)
 *   • `author: string` — legacy free-text name; slugified + entity created
 *     if missing. Falls back to a default "Staff Writer" entity when the
 *     value is empty.
 *
 * The legacy `Article.author: String` column should be set to the returned
 * `name` so existing code that reads it directly keeps working.
 */
export async function resolveAuthor(input: {
  authorId?: string | null
  authorSlug?: string | null
  author?: string | null
}): Promise<{ id: string; name: string; slug: string } | null> {
  // 1. Explicit authorId — verify it exists.
  if (input.authorId) {
    const a = await db.author.findUnique({
      where: { id: input.authorId },
      select: { id: true, name: true, slug: true },
    })
    if (a) return a
  }

  // 2. authorSlug — lookup by slug, create if missing.
  if (input.authorSlug) {
    const slug = slugify(input.authorSlug)
    if (slug) {
      const a = await db.author.upsert({
        where: { slug },
        create: {
          slug,
          name: titleCase(slug.replace(/-/g, " ")),
          role: "Staff Writer",
        },
        update: {},
        select: { id: true, name: true, slug: true },
      })
      return a
    }
  }

  // 3. Legacy author: string — name lookup by case-insensitive name match
  //    first (to avoid creating duplicate "USA Cricketers staff" entities
  //    for slight casing variations), else slugify + create.
  const rawName = (input.author || "").trim()
  if (rawName) {
    // Try exact name match first.
    const existing = await db.author.findUnique({
      where: { name: rawName },
      select: { id: true, name: true, slug: true },
    })
    if (existing) return existing

    // No exact match — create a new Author entity from the name.
    const slug = slugify(rawName)
    if (slug) {
      // Check slug collision (e.g. two different names slugifying to the
      // same value). If so, append a numeric suffix.
      let finalSlug = slug
      let suffix = 1
      while (
        await db.author.findUnique({ where: { slug: finalSlug } })
      ) {
        finalSlug = `${slug}-${suffix++}`
      }
      const a = await db.author.create({
        data: {
          name: rawName,
          slug: finalSlug,
          role: "Staff Writer",
        },
        select: { id: true, name: true, slug: true },
      })
      return a
    }
  }

  return null
}
