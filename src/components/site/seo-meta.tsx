"use client"

import { useEffect } from "react"
import { effectiveTitle, effectiveDescription, effectiveImage } from "@/lib/seo"

interface SeoMetaProps {
  /** Pass the full article (with SEO overrides) when available — the
   *  effective title/description/image honor seoTitle/seoDescription/
   *  ogImageUrl/ogImageArticle automatically. Falls back to the bare
   *  title/description/image props otherwise. */
  article?: {
    title: string
    excerpt?: string
    imageUrl?: string | null
    seoTitle?: string | null
    seoDescription?: string | null
    focusKeyword?: string | null
    canonicalUrl?: string | null
    ogImageUrl?: string | null
    ogImageArticle?: string | null
    robotsIndex?: boolean
    robotsFollow?: boolean
    tags?: string
  } | null
  title?: string
  description?: string
  image?: string | null
  url?: string
  type?: "article" | "website"
  publishedTime?: string
  author?: string
  keywords?: string[]
  canonicalUrl?: string
}

/**
 * Client-side SEO meta tag injector. Works with SPA navigation (no SSR
 * metadata export needed). Sets document.title + Open Graph + Twitter
 * cards + schema.org JSON-LD on each navigation.
 *
 * When `article` is passed, the effective title/description/image honor
 * per-article SEO overrides (seoTitle/seoDescription/ogImageUrl). Also
 * applies robots noindex/nofollow when the article has them set.
 *
 * Usage: <SeoMeta title={article.title} description={article.excerpt}
 *   image={article.imageUrl} type="article" publishedTime={article.publishedAt}
 *   author={article.author} />
 *   — or, prefer passing the whole article —
 *   <SeoMeta article={article} type="article" publishedTime={article.publishedAt} />
 */
export function SeoMeta({
  article,
  title,
  description,
  image,
  url,
  type = "website",
  publishedTime,
  author,
  keywords,
  canonicalUrl,
}: SeoMetaProps) {
  // Resolve effective values — prefer the article-aware path.
  const effTitle = article ? effectiveTitle(article) : (title || "")
  const effDescription = article ? effectiveDescription(article) : (description || "")
  const effImage = article ? effectiveImage(article) : (image ?? null)
  const effCanonical = article?.canonicalUrl || canonicalUrl
  const robotsIndex = article?.robotsIndex ?? true
  const robotsFollow = article?.robotsFollow ?? true

  useEffect(() => {
    if (effTitle) document.title = `${effTitle} — usacricketers`

    const setProperty = (property: string, content: string) => {
      let el = document.head.querySelector(`meta[property="${property}"]`) as HTMLMetaElement | null
      if (!el) {
        el = document.createElement("meta")
        el.setAttribute("property", property)
        document.head.appendChild(el)
      }
      el.setAttribute("content", content)
    }

    const setName = (name: string, content: string) => {
      let el = document.head.querySelector(`meta[name="${name}"]`) as HTMLMetaElement | null
      if (!el) {
        el = document.createElement("meta")
        el.setAttribute("name", name)
        document.head.appendChild(el)
      }
      el.setAttribute("content", content)
    }

    const currentUrl = url || window.location.href

    if (effDescription) {
      setName("description", effDescription)
      setProperty("og:description", effDescription)
      setName("twitter:description", effDescription)
    }
    if (effTitle) {
      setProperty("og:title", effTitle)
      setName("twitter:title", effTitle)
    }
    setProperty("og:type", type)
    setProperty("og:url", currentUrl)
    setProperty("og:site_name", "usacricketers")
    setName("twitter:card", effImage ? "summary_large_image" : "summary")
    setName("twitter:site", "@usacricketers")
    if (effImage) {
      setProperty("og:image", effImage)
      setName("twitter:image", effImage)
    }
    if (publishedTime) {
      setProperty("article:published_time", publishedTime)
    }
    if (author) {
      setProperty("article:author", author)
    }
    // Keywords — merge explicit keywords with article tags + focus keyword.
    const kwList: string[] = []
    if (keywords && keywords.length > 0) kwList.push(...keywords)
    if (article?.tags) {
      kwList.push(...article.tags.split(",").map((t) => t.trim()).filter(Boolean))
    }
    if (article?.focusKeyword) kwList.push(article.focusKeyword)
    if (kwList.length > 0) {
      setName("keywords", Array.from(new Set(kwList)).join(", "))
    }

    // Robots directives — when the article has noindex/nofollow set, emit
    // a combined robots meta tag.
    const robotsParts: string[] = []
    if (!robotsIndex) robotsParts.push("noindex")
    else robotsParts.push("index")
    if (!robotsFollow) robotsParts.push("nofollow")
    else robotsParts.push("follow")
    setName("robots", robotsParts.join(", "))

    // Canonical link — emit a <link rel="canonical"> when an override is set.
    if (effCanonical) {
      let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null
      if (!link) {
        link = document.createElement("link")
        link.setAttribute("rel", "canonical")
        document.head.appendChild(link)
      }
      link.setAttribute("href", effCanonical)
    }

    // Schema.org JSON-LD
    const existingJsonLd = document.getElementById("seo-jsonld")
    if (existingJsonLd) existingJsonLd.remove()
    const existingBreadcrumbLd = document.getElementById("seo-breadcrumb-jsonld")
    if (existingBreadcrumbLd) existingBreadcrumbLd.remove()

    if (type === "article" && effTitle) {
      const jsonLd = document.createElement("script")
      jsonLd.id = "seo-jsonld"
      jsonLd.type = "application/ld+json"
      jsonLd.textContent = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        headline: effTitle,
        description: effDescription || "",
        image: effImage ? [effImage] : undefined,
        datePublished: publishedTime,
        author: author ? { "@type": "Person", name: author } : undefined,
        publisher: {
          "@type": "Organization",
          name: "usacricketers",
        },
        url: currentUrl,
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": effCanonical || currentUrl,
        },
      })
      document.head.appendChild(jsonLd)

      // BreadcrumbList JSON-LD — gives Google the article's hierarchy.
      const breadcrumbLd = document.createElement("script")
      breadcrumbLd.id = "seo-breadcrumb-jsonld"
      breadcrumbLd.type = "application/ld+json"
      breadcrumbLd.textContent = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: window.location.origin + "/" },
          { "@type": "ListItem", position: 2, name: "News", item: window.location.origin + "/news" },
          { "@type": "ListItem", position: 3, name: effTitle },
        ],
      })
      document.head.appendChild(breadcrumbLd)
    } else if (type === "website" && effTitle) {
      const jsonLd = document.createElement("script")
      jsonLd.id = "seo-jsonld"
      jsonLd.type = "application/ld+json"
      jsonLd.textContent = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: effTitle,
        description: effDescription || "",
        url: currentUrl,
      })
      document.head.appendChild(jsonLd)
    }
  }, [
    effTitle,
    effDescription,
    effImage,
    effCanonical,
    robotsIndex,
    robotsFollow,
    url,
    type,
    publishedTime,
    author,
    keywords,
    article,
  ])

  return null
}
