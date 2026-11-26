/**
 * One-time migration script — backfills the new Author table + Article.authorId
 * foreign key from the legacy `Article.author: String` column.
 *
 * For each unique author string found across all articles:
 *   1. Derive a slug (slugify the name)
 *   2. Create an Author entity if one doesn't already exist with that slug
 *   3. Link every article with that legacy author string to the new authorId
 *
 * Idempotent: safe to run multiple times. Existing Author rows are matched
 * by slug; existing authorId links are skipped (articles with authorId already
 * set are left alone).
 *
 * Run with: `bun run scripts/migrate-authors.ts`
 */
import { PrismaClient } from "@prisma/client"

const db = new PrismaClient()

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80)
}

async function main() {
  console.log("📍 Author migration starting...")

  // Find all articles that don't yet have an authorId but have a non-empty
  // legacy `author` string. Group them by author name so we can batch the
  // Author-entity creation + the article linking.
  const articles = await db.article.findMany({
    where: { authorId: null },
    select: { id: true, author: true },
  })
  console.log(`  • Found ${articles.length} articles without authorId`)

  // Group article IDs by the lowercase-trimmed author name.
  const byAuthor = new Map<string, { raw: string; articleIds: string[] }>()
  for (const a of articles) {
    const raw = (a.author || "").trim()
    if (!raw) continue
    const key = raw.toLowerCase()
    const existing = byAuthor.get(key)
    if (existing) {
      existing.articleIds.push(a.id)
    } else {
      byAuthor.set(key, { raw, articleIds: [a.id] })
    }
  }
  console.log(`  • ${byAuthor.size} unique author names found`)

  let authorsCreated = 0
  let articlesLinked = 0

  for (const { raw, articleIds } of byAuthor.values()) {
    const slug = slugify(raw)
    if (!slug) {
      console.log(`    ⚠ Could not derive slug for "${raw}" — skipping`)
      continue
    }

    // Upsert the Author entity (match by slug).
    const author = await db.author.upsert({
      where: { slug },
      create: {
        name: raw,
        slug,
        role: "Staff Writer",
      },
      update: {},
      select: { id: true },
    })

    if (author) {
      // Track whether we created vs found an existing Author (for logging).
      // The upsert returns the row either way; we can't easily tell if it
      // was created or matched, so we just count total linked articles.
    }

    // Link every article with this author name to the Author entity.
    const result = await db.article.updateMany({
      where: { id: { in: articleIds }, authorId: null },
      data: { authorId: author.id },
    })
    articlesLinked += result.count
  }

  // Count total Author entities (including any created before this run).
  const totalAuthors = await db.author.count()
  const totalLinked = await db.article.count({ where: { NOT: { authorId: null } } })
  const totalUnlinked = await db.article.count({ where: { authorId: null } })

  console.log("\n✅ Migration complete:")
  console.log(`   Authors created/matched: ${byAuthor.size}`)
  console.log(`   Articles linked this run: ${articlesLinked}`)
  console.log(`   Total Author entities:   ${totalAuthors}`)
  console.log(`   Articles with authorId:  ${totalLinked}`)
  console.log(`   Articles without:        ${totalUnlinked}`)
}

main()
  .catch((e) => {
    console.error("❌ Migration failed:", e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })
