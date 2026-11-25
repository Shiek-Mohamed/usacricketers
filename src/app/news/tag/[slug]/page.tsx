import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { db } from "@/lib/db"
import { serializeArticle, serializeTag } from "@/lib/serialize"
import { headers } from "next/headers"
import Link from "next/link"
import type { Article } from "@/lib/types"
import { ArticleCard } from "@/components/cricket/article-card"

export const dynamic = "force-dynamic"

/**
 * /news/tag/[slug] — SSR archive listing all published articles with the
 * given tag. Mirror of the category archive but for the flat tag taxonomy.
 */

const PAGE_SIZE = 12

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
  const tag = await db.tag.findUnique({ where: { slug } })
  if (!tag) {
    return { title: "Tag not found — usacricketers" }
  }
  const title = `${tag.name} — usacricketers`
  const description =
    tag.description ||
    `Articles tagged "${tag.name}" on usacricketers — cricket news, analysis, interviews and features.`
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      url: `/news/tag/${slug}`,
    },
    alternates: { canonical: `/news/tag/${slug}` },
    twitter: {
      card: "summary",
      title,
      description,
    },
  }
}

export default async function TagArchivePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}) {
  const { slug } = await params
  const sp = await searchParams
  const page = Math.max(1, Number(sp.page ?? 1) || 1)

  const tag = await db.tag.findUnique({ where: { slug } })
  if (!tag) notFound()

  const where = {
    published: true,
    publishedAt: { lte: new Date() },
    articleTags: { some: { tagId: tag.id } },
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
  const tagSerialized = serializeTag(tag)

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
      { "@type": "ListItem", position: 2, name: "News", item: `${baseUrl}/news` },
      {
        "@type": "ListItem",
        position: 3,
        name: `#${tag.name}`,
        item: `${baseUrl}/news/tag/${slug}`,
      },
    ],
  }
  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${tag.name} — usacricketers`,
    description: tag.description || `Articles tagged ${tag.name}`,
    url: `${baseUrl}/news/tag/${slug}`,
    isPartOf: { "@type": "WebSite", name: "usacricketers", url: `${baseUrl}/` },
  }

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
        <nav className="mb-4 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <Link href="/news" className="hover:text-foreground">News</Link>
          <span>/</span>
          <span className="text-foreground font-medium">#{tag.name}</span>
        </nav>

        <header className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            <span className="text-muted-foreground mr-1">#</span>
            {tag.name}
          </h1>
          {tag.description && (
            <p className="mt-2 text-sm text-muted-foreground">
              {tag.description}
            </p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {total} article{total === 1 ? "" : "s"}
          </p>
        </header>

        {articles.length === 0 ? (
          <div className="rounded-md border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">
              No articles tagged #{tag.name} yet.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map((a) => (
              <ArticleCard key={a.id} article={a} />
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <nav className="mt-8 flex items-center justify-center gap-2 text-sm">
            {page > 1 && (
              <Link
                href={`/news/tag/${slug}?page=${page - 1}`}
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
                href={`/news/tag/${slug}?page=${page + 1}`}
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
