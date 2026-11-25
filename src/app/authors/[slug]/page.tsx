import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { db } from "@/lib/db"
import { serializeArticle, serializeAuthor } from "@/lib/serialize"
import { headers } from "next/headers"
import Link from "next/link"
import type { Article } from "@/lib/types"
import { ArticleCard } from "@/components/cricket/article-card"

export const dynamic = "force-dynamic"

/**
 * /authors/[slug] — SSR author profile page. Lists all published articles by
 * the author with proper SEO metadata + Person JSON-LD (for Google's
 * E-E-A-T signals) + BreadcrumbList JSON-LD.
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

/** Build the `sameAs` array for the Person JSON-LD from the author's
 *  twitter + website URLs. */
function buildSameAs(author: {
  twitterHandle: string | null
  websiteUrl: string | null
}): string[] {
  const sameAs: string[] = []
  if (author.twitterHandle) {
    const handle = author.twitterHandle.replace(/^@/, "")
    sameAs.push(`https://twitter.com/${handle}`)
  }
  if (author.websiteUrl) sameAs.push(author.websiteUrl)
  return sameAs
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const author = await db.author.findUnique({ where: { slug } })
  if (!author) {
    return { title: "Author not found — usacricketers" }
  }
  const title = `${author.name} — usacricketers`
  const description =
    author.bio ||
    `Read articles by ${author.name} on usacricketers — cricket news, analysis, interviews and features.`
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "profile",
      url: `/authors/${slug}`,
      images: author.avatarUrl ? [{ url: author.avatarUrl }] : [],
    },
    alternates: { canonical: `/authors/${slug}` },
    twitter: {
      card: author.avatarUrl ? "summary_large_image" : "summary",
      title,
      description,
      images: author.avatarUrl ? [author.avatarUrl] : [],
    },
  }
}

export default async function AuthorProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}) {
  const { slug } = await params
  const sp = await searchParams
  const page = Math.max(1, Number(sp.page ?? 1) || 1)

  const author = await db.author.findUnique({ where: { slug } })
  if (!author) notFound()

  const where = {
    published: true,
    publishedAt: { lte: new Date() },
    authorId: author.id,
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
        authorRef: true,
      },
    }),
  ])

  const articles: Article[] = rows.map((r) => serializeArticle(r))
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const baseUrl = await getBaseUrl()
  const sameAs = buildSameAs(author)

  // Person JSON-LD — describes the author for Google's E-E-A-T signals.
  // Includes jobTitle, image (avatar), + sameAs (social profiles) so Google
  // can verify the author's identity across the web.
  const personLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: author.name,
    url: `${baseUrl}/authors/${slug}`,
    description: author.bio || undefined,
    image: author.avatarUrl || undefined,
    jobTitle: author.role || undefined,
    worksFor: {
      "@type": "Organization",
      name: "usacricketers",
    },
  }
  if (sameAs.length > 0) personLd.sameAs = sameAs

  // BreadcrumbList JSON-LD — Home → Authors → [Author name]
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
      { "@type": "ListItem", position: 2, name: "Authors", item: `${baseUrl}/authors` },
      {
        "@type": "ListItem",
        position: 3,
        name: author.name,
        item: `${baseUrl}/authors/${slug}`,
      },
    ],
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(personLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Breadcrumbs (visible) */}
        <nav className="mb-4 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <span>/</span>
          <span className="text-muted-foreground">Authors</span>
          <span>/</span>
          <span className="text-foreground font-medium">{author.name}</span>
        </nav>

        {/* Author header — avatar + name + role + bio + social links */}
        <header className="mb-8 flex flex-col sm:flex-row sm:items-start gap-4">
          {author.avatarUrl ? (
            <img
              src={author.avatarUrl}
              alt={author.name}
              className="h-20 w-20 sm:h-24 sm:w-24 rounded-full object-cover ring-2 ring-border shrink-0"
            />
          ) : (
            <div className="grid h-20 w-20 sm:h-24 sm:w-24 place-items-center rounded-full bg-gradient-to-br from-primary/20 to-primary/10 text-2xl font-bold text-primary shrink-0">
              {author.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {author.name}
            </h1>
            {author.role && (
              <p className="mt-1 text-sm font-medium text-primary">
                {author.role}
              </p>
            )}
            {author.bio && (
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                {author.bio}
              </p>
            )}
            <div className="mt-3 flex items-center gap-3 text-xs">
              <span className="text-muted-foreground">
                {total} article{total === 1 ? "" : "s"}
              </span>
              {author.twitterHandle && (
                <a
                  href={`https://twitter.com/${author.twitterHandle.replace(/^@/, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary hover:underline"
                >
                  {author.twitterHandle}
                </a>
              )}
              {author.websiteUrl && (
                <a
                  href={author.websiteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary hover:underline"
                >
                  Website ↗
                </a>
              )}
            </div>
          </div>
        </header>

        {/* Articles */}
        {articles.length === 0 ? (
          <div className="rounded-md border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">
              No articles by {author.name} yet.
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
                href={`/authors/${slug}?page=${page - 1}`}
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
                href={`/authors/${slug}?page=${page + 1}`}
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
