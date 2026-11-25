import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { db } from "@/lib/db"
import { serializeArticle } from "@/lib/serialize"
import { effectiveTitle, effectiveDescription, effectiveImage, buildSeoSettings, SEO_SETTING_KEYS } from "@/lib/seo"
import type { Prisma } from "@prisma/client"
import type { Article } from "@/lib/types"
import { ArticlePageContent } from "./ArticlePageContent"

// Always render fresh — article content can be edited at any time.
export const dynamic = "force-dynamic"

/**
 * Fetch an article by slug with a defensive raw-SQL fallback.
 *
 * Some historical rows in the SQLite DB have `publishedAt` / `createdAt` /
 * `updatedAt` stored as integer Unix-ms timestamps rather than ISO strings.
 * When Prisma's typed `findUnique` reads these it can throw (the DateTime
 * client expects a Date/ISO string, not a number). The fallback re-runs the
 * query as raw SQL and coerces numeric timestamps back into Date objects so
 * `serializeArticle` can safely call `.toISOString()` on them.
 */
async function fetchArticleBySlug(slug: string) {
  // The include clause eager-loads the category/tag join-table relations +
  // the author relation, so serializeArticle() can populate `categoryObjects`,
  // `tagObjects`, + `authorObject` for the renderer (links to archives).
  const include = {
    articleCategories: { include: { category: true } },
    articleTags: { include: { tag: true } },
    authorRef: true,
  } satisfies Prisma.ArticleInclude
  try {
    const article = await db.article.findUnique({ where: { slug }, include })
    return article
  } catch (err) {
    console.warn("[news/[slug]] findUnique failed, trying raw SQL:", err)
    try {
      // SQLite table name is quoted because Prisma creates it case-sensitively.
      // `?` placeholder is param-bound by Prisma's driver — no SQL-injection risk.
      const rows = (await db.$queryRawUnsafe<
        Array<{
          id: string
          title: string
          slug: string
          excerpt: string
          content: string
          imageUrl: string | null
          imageCaption: string | null
          category: string
          author: string
          tags: string
          featured: number | boolean
          published: number | boolean
          publishedAt: Date | number | string
          createdAt: Date | number | string
          updatedAt: Date | number | string
        }>
      >)(`SELECT * FROM "Article" WHERE slug = ? LIMIT 1`, slug)

      const row = rows[0]
      if (!row) return null

      // Coerce numeric timestamps back into Date objects.
      const toDate = (v: Date | number | string): Date =>
        v instanceof Date ? v : new Date(typeof v === "number" ? v : Date.parse(v))

      // The raw-SQL fallback returns a plain row without the join-table
      // includes. Cast to the typed payload WITHOUT the include — the
      // serializer will just omit `categoryObjects`/`tagObjects`/`authorObject`
      // and the renderer falls back to the legacy columns.
      return {
        ...row,
        featured: !!row.featured,
        published: !!row.published,
        publishedAt: toDate(row.publishedAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
      } as Prisma.ArticleGetPayload<Record<string, never>>
    } catch (rawErr) {
      console.error("[news/[slug]] raw SQL fallback failed:", rawErr)
      return null
    }
  }
}

// Build absolute OG image URL: prefer the article's own image, fall back to
// the dynamic /api/og-image generator.
// (Removed — superseded by effectiveImage() in lib/seo.ts which honors the
// per-article ogImageUrl override.)

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const article = await fetchArticleBySlug(slug)
  if (!article) {
    return { title: "Article not found — USACricketers" }
  }
  const serialized = serializeArticle(article)

  // Effective values honor per-article SEO overrides.
  const title = effectiveTitle(serialized)
  const description = effectiveDescription(serialized)
  const image = effectiveImage(serialized)
  const focusKeyword = serialized.focusKeyword || undefined

  // Robots directives — when noindex, omit canonical so search engines don't
  // waste crawl budget on a page they shouldn't index anyway.
  const robots: Metadata["robots"] = {
    index: serialized.robotsIndex,
    follow: serialized.robotsFollow,
    googleBot: {
      index: serialized.robotsIndex,
      follow: serialized.robotsFollow,
    },
  }

  return {
    title: `${title} — USACricketers`,
    description,
    keywords: [
      ...(serialized.tags
        ? serialized.tags.split(",").map((t) => t.trim()).filter(Boolean)
        : []),
      ...(focusKeyword ? [focusKeyword] : []),
    ],
    openGraph: {
      title,
      description,
      images: image ? [{ url: image }] : [],
      type: "article",
      publishedTime: serialized.publishedAt,
      modifiedTime: serialized.updatedAt,
      authors: [serialized.author],
      url: `/news/${slug}`,
    },
    alternates: {
      canonical: serialized.canonicalUrl || `/news/${slug}`,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      images: image ? [image] : [],
    },
    robots,
  }
}

/**
 * Pre-render the most recent published article slugs at build time so Google
 * sees the content with zero server roundtrip. Older articles are rendered
 * on-demand (and cached) by `dynamic = "force-dynamic"`.
 *
 * Failures are swallowed — at build time the SQLite file may not exist
 * (Docker build container), in which case we skip pre-rendering entirely.
 */
export async function generateStaticParams() {
  try {
    const articles = await db.article.findMany({
      where: { published: true },
      select: { slug: true },
      orderBy: { publishedAt: "desc" },
      take: 50,
    })
    return articles.map((a) => ({ slug: a.slug }))
  } catch {
    return []
  }
}

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const article = await fetchArticleBySlug(slug)
  if (!article) notFound()

  const serialized = serializeArticle(article)

  // Related articles: same category, excluding the current article. Wrapped
  // in try/catch for the same DateTime-bug reason — if the findMany fails we
  // just render the page without a "Read Next" section.
  //
  // We eager-load the same relations as the main article so the related
  // cards render with category/tag/author chips + links.
  let relatedRows: Array<Prisma.ArticleGetPayload<{
    include: {
      articleCategories: { include: { category: true } }
      articleTags: { include: { tag: true } }
      authorRef: true
    }
  }>> = []
  try {
    relatedRows = await db.article.findMany({
      where: {
        published: true,
        slug: { not: slug },
        category: { contains: article.category },
        publishedAt: { lte: new Date() },
      },
      orderBy: { publishedAt: "desc" },
      take: 4,
      include: {
        articleCategories: { include: { category: true } },
        articleTags: { include: { tag: true } },
        authorRef: true,
      },
    })
  } catch (err) {
    console.warn("[news/[slug]] related findMany failed:", err)
  }

  const related: Article[] = relatedRows.map((r) => serializeArticle(r))

  // Effective SEO values for the structured data — honor per-article overrides.
  const effTitle = effectiveTitle(serialized)
  const effDesc = effectiveDescription(serialized)
  const effImage = effectiveImage(serialized)

  // Load global SEO settings for the organization name/logo (so the JSON-LD
  // publisher field reflects what the editor set in SEO Studio → Settings).
  let orgName = "USACricketers"
  let orgLogo = "/logo.svg"
  try {
    const settingRows = await db.siteSetting.findMany({
      where: { key: { in: SEO_SETTING_KEYS as readonly string[] } },
    })
    const settings = buildSeoSettings(settingRows)
    if (settings.organizationName) orgName = settings.organizationName
    if (settings.organizationLogo) orgLogo = settings.organizationLogo
  } catch {
    // fall back to defaults — non-fatal
  }

  // NewsArticle JSON-LD structured data — rendered server-side so search
  // engines see it in the initial HTML response.
  const newsLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: effTitle,
    description: effDesc,
    image: effImage ? [effImage] : undefined,
    datePublished: serialized.publishedAt,
    dateModified: serialized.updatedAt,
    author: { "@type": "Person", name: serialized.author },
    publisher: {
      "@type": "Organization",
      name: orgName,
      logo: { "@type": "ImageObject", url: orgLogo },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": serialized.canonicalUrl || `/news/${slug}`,
    },
  }

  // BreadcrumbList JSON-LD — gives Google a clear site hierarchy for the
  // article (Home → News → Article), which improves SERP appearance.
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "/" },
      { "@type": "ListItem", position: 2, name: "News", item: "/news" },
      { "@type": "ListItem", position: 3, name: effTitle },
    ],
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(newsLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />
      <ArticlePageContent article={serialized} related={related} />
    </>
  )
}
