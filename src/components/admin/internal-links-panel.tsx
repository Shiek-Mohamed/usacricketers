"use client"

import * as React from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  Link as LinkIcon,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Copy,
  CornerDownRight,
  Sparkles,
} from "lucide-react"
import { toast } from "sonner"
import type { SeoAnalysisResult, InternalLink, SuggestedLink } from "@/lib/types"

/**
 * Internal Links panel — renders inside the article editor's SEO card.
 *
 * Shows three sections:
 *   1. Found internal links — each link's type, anchor text, + validity
 *      status (valid/broken/unknown). Broken links are highlighted red.
 *   2. Broken links warning — a callout listing each broken URL with a
 *      "view" link so the editor can investigate.
 *   3. Suggested articles to link to — scored candidates (shared tags,
 *      categories, focus keyword), each with a "copy markdown" button that
 *      copies `[Title](/news/slug)` to the clipboard so the editor can
 *      paste it into the content.
 */
export function InternalLinksPanel({ analysis }: { analysis: SeoAnalysisResult }) {
  const links = analysis.internalLinks
  const broken = analysis.brokenLinks
  const suggestions = analysis.suggestedLinks

  if (links.length === 0 && suggestions.length === 0) {
    // Nothing to show — the analyzer hasn't found any internal links AND
    // has no suggestions. Render a compact hint instead of an empty card.
    return (
      <div className="rounded-md border border-dashed bg-muted/30 p-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <LinkIcon className="h-3.5 w-3.5" />
          Internal Links
        </div>
        <p className="mt-1">
          No internal links found yet. Add links to related articles to
          improve crawlability + engagement. Suggestions will appear here
          once you set a category or tag.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-md border bg-card p-3 space-y-3">
      {/* Section header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <LinkIcon className="h-3.5 w-3.5" />
          Internal Links
        </div>
        <span className="text-[11px] text-muted-foreground">
          {links.length} found{broken.length > 0 && (
            <span className="text-red-600 font-medium"> · {broken.length} broken</span>
          )}
          {suggestions.length > 0 && (
            <span className="text-emerald-600"> · {suggestions.length} suggested</span>
          )}
        </span>
      </div>

      {/* ─── Found links ──────────────────────────────────────────────── */}
      {links.length > 0 && (
        <div className="space-y-1">
          {links.map((link, i) => (
            <LinkRow key={i} link={link} />
          ))}
        </div>
      )}

      {/* ─── Broken links callout ─────────────────────────────────────── */}
      {broken.length > 0 && (
        <div className="rounded-md border border-red-200 bg-red-50 p-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-red-800">
            <AlertCircle className="h-3.5 w-3.5" />
            {broken.length} Broken Link{broken.length === 1 ? "" : "s"}
          </div>
          <p className="mt-1 text-red-700">
            These URLs don&apos;t resolve to published content. Fix the slug
            or remove the link.
          </p>
          <ul className="mt-1.5 space-y-0.5">
            {broken.map((url) => (
              <li key={url} className="flex items-center gap-1.5">
                <CornerDownRight className="h-3 w-3 text-red-500 shrink-0" />
                <code className="font-mono text-[11px] text-red-900 truncate">{url}</code>
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-auto text-red-600 hover:text-red-800"
                  aria-label={`Open ${url}`}
                >
                  <ExternalLink className="h-3 w-3" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ─── Suggested articles ───────────────────────────────────────── */}
      {suggestions.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Sparkles className="h-3 w-3" />
            Suggested Links
          </div>
          <p className="text-[11px] text-muted-foreground">
            Related articles you haven&apos;t linked to yet. Click{" "}
            <strong>Copy</strong> + paste the markdown into your content.
          </p>
          {suggestions.map((s) => (
            <SuggestionRow key={s.id} suggestion={s} />
          ))}
        </div>
      )}
    </div>
  )
}

/** A single found internal link row — shows type, anchor text, validity. */
function LinkRow({ link }: { link: InternalLink }) {
  const typeColor: Record<InternalLink["type"], string> = {
    article: "bg-blue-50 text-blue-700 ring-blue-200",
    category: "bg-violet-50 text-violet-700 ring-violet-200",
    tag: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    author: "bg-amber-50 text-amber-700 ring-amber-200",
    match: "bg-cyan-50 text-cyan-700 ring-cyan-200",
    player: "bg-pink-50 text-pink-700 ring-pink-200",
    team: "bg-orange-50 text-orange-700 ring-orange-200",
    series: "bg-lime-50 text-lime-700 ring-lime-200",
    other: "bg-muted text-muted-foreground ring-border",
  }
  return (
    <div className="flex items-center gap-2 rounded-md border bg-background p-1.5 text-xs">
      <Badge
        variant="secondary"
        className={cn(
          "text-[10px] capitalize shrink-0 ring-1 ring-inset",
          typeColor[link.type],
        )}
      >
        {link.type}
      </Badge>
      <span className="truncate flex-1 min-w-0">
        {link.text || <span className="italic text-muted-foreground">(no text)</span>}
      </span>
      <code className="font-mono text-[10px] text-muted-foreground truncate max-w-[140px]">
        {link.url}
      </code>
      {link.valid === true && (
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-label="Valid link" />
      )}
      {link.valid === false && (
        <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" aria-label="Broken link" />
      )}
      {link.valid === null && (
        <span className="text-[10px] text-muted-foreground shrink-0">?</span>
      )}
    </div>
  )
}

/** A single suggested article row — thumbnail, title, reason, copy button. */
function SuggestionRow({ suggestion }: { suggestion: SuggestedLink }) {
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(suggestion.markdown)
      toast.success("Markdown link copied", {
        description: "Paste it into your content where the link should appear.",
      })
    } catch {
      // Fallback for browsers without clipboard API — open a tiny prompt
      // with the text pre-selected so the user can Ctrl+C it.
      const ta = document.createElement("textarea")
      ta.value = suggestion.markdown
      ta.style.position = "fixed"
      ta.style.opacity = "0"
      document.body.appendChild(ta)
      ta.select()
      try {
        document.execCommand("copy")
        toast.success("Markdown link copied")
      } catch {
        toast.error("Couldn't copy — copy this manually", {
          description: suggestion.markdown,
        })
      }
      document.body.removeChild(ta)
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-md border bg-background p-2 text-xs hover:bg-accent/40 transition-colors">
      {suggestion.imageUrl ? (
        <img
          src={suggestion.imageUrl}
          alt=""
          className="h-9 w-12 rounded object-cover shrink-0"
        />
      ) : (
        <div className="grid h-9 w-12 place-items-center rounded bg-muted text-[10px] text-muted-foreground shrink-0">
          no img
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{suggestion.title}</div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className="text-[10px] text-muted-foreground truncate">
            {suggestion.reason}
          </span>
          <Badge variant="outline" className="text-[9px] shrink-0 py-0">
            {suggestion.score} pts
          </Badge>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <a
          href={`/news/${suggestion.slug}`}
          target="_blank"
          rel="noreferrer"
          className="text-muted-foreground hover:text-foreground"
          aria-label={`Open ${suggestion.title}`}
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-[11px] gap-1"
          onClick={handleCopy}
        >
          <Copy className="h-3 w-3" />
          Copy
        </Button>
      </div>
    </div>
  )
}
