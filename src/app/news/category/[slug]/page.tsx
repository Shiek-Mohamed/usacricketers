import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { db } from "@/lib/db"
import { serializeArticle, serializeCategory } from "@/lib/serialize"
import { buildSeoSettings, SEO_SETTING_KEYS } from "@/lib/seo"
import { headers } from "next/headers"
import Link from "next/link"
import type { Article, Category } from "@/lib/types"
import { ArticleCard } from "@/components/cricket/article-card"

export const dynamic = "force-dynamic"

/**
 * /news/category/[slug] — SSR archive listing all published articles in the
 * given category. Renders clean, indexable HTML with proper SEO metadata +
 * BreadcrumbList JSON-LD so Google sees the site hierarchy.
 */

const PAGE_SIZE = 12

/** Resolve the absolute base URL for canonical + JSON-LD URLs. */
async function getBaseUrl(): Promise<string> {
  try {
    const h = await headers()
    const host = h.get("x-forwarded-host") || h.get("host")
    if (host) {
      const isLocal = host.includes("localhost") || host.includes("127.0.0.1")
      return `${isLocal ? "http" : "https"}://${host}`
    }
  } catch {}
  return process.env.SITE_URL || process.env.NEXT_PUBLIC_BASE_URL || ""
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const category = await db.category.findUnique({ where: { slug } })
  if (!category) {
    return { title: "Category not found — usacricketers" }
  }
  const title = `${category.name} — usacricketers`
  const description =
    category.description ||
    `Read the latest ${category.name.toLowerCase()} articles on usacricketers — news, analysis, interviews and features from the world of cricket.`
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      url: `/news/category/${slug}`,
    },
    alternates: { canonical: `/news/category/${slug}` },
    twitter: {
      card: "summary",
      title,
      description,
    },
  }
}

export default async function CategoryArchivePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}) {
  const { slug } = await params
  const sp = await searchParams
  const page = Math.max(1, Number(sp.page ?? 1) || 1)

  const category = await db.category.findUnique({ where: { slug } })
  if (!category) notFound()

  // Load article IDs for this category via the join table, then load the
  // full article rows. We do this in two steps because Prisma's relation
  // pagination through `articleCategories.some` is supported but the
  // joined `_count` of articles per category would require a separate
  // query anyway.
  const where = {
    published: true,
    publishedAt: { lte: new Date() },
    articleCategories: { some: { categoryId: category.id } },
  }

  const [total, rows] = await Promise.all([
    db.article.count({ where }),
    db.article.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        articleCategories: { include: { category: true } },
        articleTags: { include: { tag: true } },
      },
    }),
  ])

  const articles: Article[] = rows.map((r) => serializeArticle(r))
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const baseUrl = await getBaseUrl()

  // BreadcrumbList JSON-LD — Home → News → [Category]
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
      { "@type": "ListItem", position: 2, name: "News", item: `${baseUrl}/news` },
      {
        "@type": "ListItem",
        position: 3,
        name: category.name,
        item: `${baseUrl}/news/category/${slug}`,
      },
    ],
  }
  // CollectionPage JSON-LD — describes the archive itself
  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${category.name} — usacricketers`,
    description: category.description || `${category.name} articles`,
    url: `${baseUrl}/news/category/${slug}`,
    isPartOf: { "@type": "WebSite", name: "usacricketers", url: `${baseUrl}/` },
  }

  const catSerialized: Category = serializeCategory(category)

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionLd) }}
      />
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Breadcrumbs (visible) */}
        <nav className="mb-4 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <Link href="/news" className="hover:text-foreground">News</Link>
          <span>/</span>
          <span className="text-foreground font-medium">{category.name}</span>
        </nav>

        {/* Header */}
        <header className="mb-6">
          <div className="flex items-center gap-3">
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: category.color }}
              aria-hidden
            />
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {category.name}
            </h1>
          </div>
          {category.description && (
            <p className="mt-2 text-sm text-muted-foreground">
              {category.description}
            </p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {total} article{total === 1 ? "" : "s"}
          </p>
        </header>

        {/* Articles */}
        {articles.length === 0 ? (
          <div className="rounded-md border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">
              No articles in {category.name} yet.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map((a) => (
              <ArticleCard key={a.id} article={a} />
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <nav className="mt-8 flex items-center justify-center gap-2 text-sm">
            {page > 1 && (
              <Link
                href={`/news/category/${slug}?page=${page - 1}`}
                className="rounded-md border bg-card px-3 py-1.5 hover:bg-accent"
              >
                ← Previous
              </Link>
            )}
            <span className="text-muted-foreground">
              Page {page} of {totalPages}
            </span>
            {page < totalPages && (
              <Link
                href={`/news/category/${slug}?page=${page + 1}`}
                className="rounded-md border bg-card px-3 py-1.5 hover:bg-accent"
              >
                Next →
              </Link>
            )}
          </nav>
        )}
      </div>
    </>
  )
}
