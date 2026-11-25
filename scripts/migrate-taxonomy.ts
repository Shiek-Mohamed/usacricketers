/**
 * One-time migration script — backfills the new Category / Tag /
 * ArticleCategory / ArticleTag tables from the legacy `Article.category`
 * (JSON-array string) and `Article.tags` (CSV string) columns.
 *
 * Idempotent: safe to run multiple times. Existing Category/Tag rows are
 * matched by slug; existing join rows are skipped via upsert.
 *
 * Run with: `bun run scripts/migrate-taxonomy.ts`
 */
import { PrismaClient } from "@prisma/client"

const db = new PrismaClient()

const DEFAULT_CATEGORIES: { name: string; slug: string; color: string; order: number }[] = [
  { name: "News", slug: "news", color: "#1e2a5e", order: 1 },
  { name: "Feature", slug: "feature", color: "#0f766e", order: 2 },
  { name: "Analysis", slug: "analysis", color: "#7c3aed", order: 3 },
  { name: "Interview", slug: "interview", color: "#b45309", order: 4 },
  { name: "Opinion", slug: "opinion", color: "#be123c", order: 5 },
]

function slugify(s: string): string {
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

/** Parse the legacy `Article.category` JSON-array string. Accepts the JSON
 *  format `["news","feature"]` or a bare single-string value "news". */
function parseLegacyCategories(raw: string | null | undefined): string[] {
  if (!raw) return []
  const trimmed = raw.trim()
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.filter((s) => typeof s === "string" && s.length > 0)
      }
    } catch {
      /* fall through */
    }
  }
  return trimmed ? [trimmed] : []
}

/** Parse the legacy `Article.tags` CSV string into a string[] of tag names. */
function parseLegacyTags(raw: string | null | undefined): string[] {
  if (!raw) return []
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
}

async function main() {
  console.log("📍 Taxonomy migration starting...")

  // Step 1: Ensure default categories exist
  console.log("  • Ensuring default categories...")
  for (const c of DEFAULT_CATEGORIES) {
    await db.category.upsert({
      where: { slug: c.slug },
      create: { name: c.name, slug: c.slug, color: c.color, order: c.order },
      update: {}, // no-op if exists
    })
  }
  console.log(`    ✓ ${DEFAULT_CATEGORIES.length} default categories ensured`)

  // Step 2: Scan all articles, collect unique categories + tags
  const articles = await db.article.findMany({
    select: { id: true, category: true, tags: true },
  })
  console.log(`  • Scanning ${articles.length} articles for categories + tags...`)

  const categorySlugs = new Set<string>()
  const tagSlugs = new Set<string>()
  const articleData: { id: string; categories: string[]; tags: string[] }[] = []

  for (const a of articles) {
    const cats = parseLegacyCategories(a.category)
    const tags = parseLegacyTags(a.tags)
    for (const c of cats) {
      const slug = slugify(c)
      if (slug) categorySlugs.add(slug)
    }
    for (const t of tags) {
      const slug = slugify(t)
      if (slug) tagSlugs.add(slug)
    }
    articleData.push({ id: a.id, categories: cats, tags })
  }

  console.log(
    `    ✓ Found ${categorySlugs.size} unique categories + ${tagSlugs.size} unique tags`,
  )

  // Step 3: Create any non-default Category entities
  let newCategories = 0
  for (const slug of categorySlugs) {
    const existing = await db.category.findUnique({ where: { slug } })
    if (!existing) {
      // Derive a display name from the slug. The legacy values were already
      // slug-like (e.g. "news", "feature"), so title-case the slug.
      const name = titleCase(slug.replace(/-/g, " "))
      await db.category.create({
        data: { name, slug, order: 100 }, // non-default categories sort last
      })
      newCategories++
    }
  }
  console.log(`    ✓ Created ${newCategories} new category entities`)

  // Step 4: Create Tag entities for all unique tag slugs
  let newTags = 0
  // Build a lookup of tag slug → original name (use the first non-slugified
  // form we encounter so "T20 World Cup" is preserved as the name even if
  // the legacy CSV had it as "t20 world cup").
  const tagNameBySlug = new Map<string, string>()
  for (const a of articleData) {
    for (const t of a.tags) {
      const slug = slugify(t)
      if (slug && !tagNameBySlug.has(slug)) {
        // Use the original form if it has any uppercase letters, else title-case
        const hasCase = /[A-Z]/.test(t)
        tagNameBySlug.set(slug, hasCase ? t : titleCase(t.replace(/-/g, " ")))
      }
    }
  }
  for (const [slug, name] of tagNameBySlug) {
    const existing = await db.tag.findUnique({ where: { slug } })
    if (!existing) {
      await db.tag.create({ data: { name, slug } })
      newTags++
    }
  }
  console.log(`    ✓ Created ${newTags} new tag entities`)

  // Step 5: Populate ArticleCategory join table
  console.log("  • Populating ArticleCategory joins...")
  let catJoins = 0
  for (const a of articleData) {
    for (const c of a.categories) {
      const slug = slugify(c)
      if (!slug) continue
      const category = await db.category.findUnique({ where: { slug } })
      if (!category) continue
      // upsert — skip if already exists (idempotent)
      await db.articleCategory.upsert({
        where: { articleId_categoryId: { articleId: a.id, categoryId: category.id } },
        create: { articleId: a.id, categoryId: category.id },
        update: {},
      })
      catJoins++
    }
  }
  console.log(`    ✓ Ensured ${catJoins} article-category joins`)

  // Step 6: Populate ArticleTag join table
  console.log("  • Populating ArticleTag joins...")
  let tagJoins = 0
  for (const a of articleData) {
    for (const t of a.tags) {
      const slug = slugify(t)
      if (!slug) continue
      const tag = await db.tag.findUnique({ where: { slug } })
      if (!tag) continue
      await db.articleTag.upsert({
        where: { articleId_tagId: { articleId: a.id, tagId: tag.id } },
        create: { articleId: a.id, tagId: tag.id },
        update: {},
      })
      tagJoins++
    }
  }
  console.log(`    ✓ Ensured ${tagJoins} article-tag joins`)

  // Summary
  const totalCategories = await db.category.count()
  const totalTags = await db.tag.count()
  const totalCatJoins = await db.articleCategory.count()
  const totalTagJoins = await db.articleTag.count()
  console.log("\n✅ Migration complete:")
  console.log(`   Categories:        ${totalCategories}`)
  console.log(`   Tags:              ${totalTags}`)
  console.log(`   Article-Category:  ${totalCatJoins} joins across ${articles.length} articles`)
  console.log(`   Article-Tag:       ${totalTagJoins} joins across ${articles.length} articles`)
}

main()
  .catch((e) => {
    console.error("❌ Migration failed:", e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })
