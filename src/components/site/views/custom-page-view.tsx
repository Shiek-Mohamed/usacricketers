"use client"

import ReactMarkdown from "react-markdown"
import rehypeRaw from "rehype-raw"
import Link from "next/link"
import { Header } from "@/components/site/header"
import { Footer } from "@/components/site/footer"
import { SeoMeta } from "@/components/site/seo-meta"
import { formatDate } from "@/components/cricket/ui"
import type { Page } from "@/lib/types"
import { Clock, ChevronRight, Home as HomeIcon } from "lucide-react"

/**
 * SSR custom page view — renders a CMS-managed Page (e.g. /about, /privacy,
 * /advertise) with the site header/footer + markdown content.
 *
 * The SEO metadata (title, description, OG image, canonical, robots) is set
 * by the server component's `generateMetadata` in [slug]/page.tsx — this
 * client component handles the visual rendering only (plus a SeoMeta call
 * for SPA navigation fallback).
 */
export function CustomPageView({ page }: { page: Page }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SeoMeta
        title={page.title}
        description={page.excerpt}
        image={page.ogImageUrl}
        type="website"
        canonicalUrl={page.canonicalUrl || undefined}
      />
      <Header />
      <main className="flex-1 w-full">
        <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
          {/* Breadcrumbs */}
          <nav className="mb-6 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Link href="/" className="hover:text-foreground inline-flex items-center gap-1">
              <HomeIcon className="h-3 w-3" />
              Home
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground font-medium">{page.title}</span>
          </nav>

          {/* Page header */}
          <header className="mb-6">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
              {page.title}
            </h1>
            {page.excerpt && (
              <p className="mt-2 text-base text-muted-foreground">
                {page.excerpt}
              </p>
            )}
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <Clock className="h-3 w-3" />
              <span>Updated {formatDate(page.updatedAt)}</span>
            </div>
          </header>

          {/* Page content — markdown rendered with the same ReactMarkdown
              config as the article page (rehype-raw allows inline HTML). */}
          <article className="prose prose-sm sm:prose-base max-w-none dark:prose-invert">
            <ReactMarkdown rehypePlugins={[rehypeRaw]}>
              {page.content || ""}
            </ReactMarkdown>
          </article>
        </div>
      </main>
      <Footer />
    </div>
  )
}
