"use client"

import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"
import { useArticle, useCategories } from "@/lib/use-data"
import { api } from "@/lib/api"
import { AdminShell } from "@/components/admin/admin-shell"
import { MarkdownEditor } from "@/components/admin/markdown-editor"
import { UploadButton } from "@/components/admin/upload-button"
import { AuthorCombobox } from "@/components/admin/author-combobox"
import { InternalLinksPanel } from "@/components/admin/internal-links-panel"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Checkbox } from "@/components/ui/checkbox"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import { ArrowLeft, Save, Search, Gauge, X, Plus, Sparkles, Loader2 } from "lucide-react"
import { toast } from "sonner"
import type { Article, SeoAnalysisResult } from "@/lib/types"
import { TITLE_MAX, TITLE_MIN, DESC_MAX, DESC_MIN, scoreColor, scoreLabel } from "@/lib/seo"

// Default categories shown when the /api/categories list hasn't loaded yet
// or fails to load. The actual editor uses the dynamic list from the DB.
const FALLBACK_CATEGORIES = ["news", "feature", "analysis", "interview", "opinion"] as const

interface ArticleFormState {
  title: string
  slug: string
  excerpt: string
  content: string
  imageUrl: string
  imageCaption: string
  categories: string[]
  // Author — `authorSlug` is the canonical reference (resolved to an Author
  // entity by the API on save). `authorName` is kept for the legacy
  // `Article.author: String` column + shown in the byline during editing.
  authorSlug: string | null
  authorName: string
  tags: string[] // array of tag names/slugs — sent to API which resolves to Tag entities
  featured: boolean
  published: boolean
  publishedAt: string
  // SEO overrides
  seoTitle: string
  seoDescription: string
  focusKeyword: string
  canonicalUrl: string
  ogImageUrl: string
  robotsIndex: boolean
  robotsFollow: boolean
}

function emptyForm(): ArticleFormState {
  return {
    title: "",
    slug: "",
    excerpt: "",
    content: "",
    imageUrl: "",
    imageCaption: "",
    categories: ["news"],
    authorSlug: null,
    authorName: "",
    tags: [],
    featured: false,
    published: true,
    publishedAt: new Date().toISOString().slice(0, 16),
    seoTitle: "",
    seoDescription: "",
    focusKeyword: "",
    canonicalUrl: "",
    ogImageUrl: "",
    robotsIndex: true,
    robotsFollow: true,
  }
}

/** Split a legacy CSV tags string into a string[] of trimmed values.
 *  Used when populating the form from an existing article whose `tags`
 *  field is still a CSV string (from before the taxonomy upgrade). */
function splitTagsCsv(csv: string): string[] {
  if (!csv) return []
  return csv.split(",").map((t) => t.trim()).filter((t) => t.length > 0)
}

function slugify(t: string) {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80)
}

function toLocalInput(iso: string) {
  try {
    return new Date(iso).toISOString().slice(0, 16)
  } catch {
    return new Date().toISOString().slice(0, 16)
  }
}

export function AdminArticleEditView() {
  const id = useAppStore((s) => s.id)
  const navigate = useAppStore((s) => s.navigate)

  // id === "new" (or null) → create mode. Otherwise → edit mode.
  const isCreate = !id || id === "new"
  const { data: existing, loading } = useArticle(isCreate ? null : id)

  // Dynamic categories list — replaces the hardcoded CATEGORIES const.
  // Falls back to FALLBACK_CATEGORIES while loading or on error so the
  // editor is always usable.
  const { data: categoriesData } = useCategories(false)
  const categorySlugs: string[] =
    categoriesData && categoriesData.length > 0
      ? categoriesData.map((c) => c.slug)
      : [...FALLBACK_CATEGORIES]

  const [form, setForm] = useState<ArticleFormState>(emptyForm())
  const [saving, setSaving] = useState(false)
  const [hydrated, setHydrated] = useState(false)

  // When editing, populate the form once the article loads.
  useEffect(() => {
    if (isCreate) {
      setForm(emptyForm())
      setHydrated(true)
      return
    }
    if (existing) {
      // Prefer tag entities from the join table (tagObjects); fall back to
      // splitting the legacy CSV column. Either way, the form's `tags` is
      // now a string[] — the chips input consumes that shape.
      const tagNames: string[] =
        existing.tagObjects && existing.tagObjects.length > 0
          ? existing.tagObjects.map((t) => t.name)
          : splitTagsCsv(existing.tags)

      // Prefer category entities (categoryObjects); fall back to the legacy
      // `categories` string[] of slugs.
      const catSlugs: string[] =
        existing.categoryObjects && existing.categoryObjects.length > 0
          ? existing.categoryObjects.map((c) => c.slug)
          : existing.categories.length > 0
            ? existing.categories
            : ["news"]

      setForm({
        title: existing.title,
        slug: existing.slug,
        excerpt: existing.excerpt,
        content: existing.content,
        imageUrl: existing.imageUrl || "",
        imageCaption: existing.imageCaption || "",
        categories: catSlugs,
        // Author — prefer the entity from the FK (authorObject); fall back
        // to the legacy `author: String` column when authorId is null.
        authorSlug: existing.authorObject?.slug ?? null,
        authorName: existing.authorObject?.name ?? existing.author,
        tags: tagNames,
        featured: existing.featured,
        published: existing.published,
        publishedAt: toLocalInput(existing.publishedAt),
        // SEO overrides — pull from the article if set, fall back to empty
        // (the renderer treats empty as "use the base field").
        seoTitle: existing.seoTitle || "",
        seoDescription: existing.seoDescription || "",
        focusKeyword: existing.focusKeyword || "",
        canonicalUrl: existing.canonicalUrl || "",
        ogImageUrl: existing.ogImageUrl || "",
        robotsIndex: existing.robotsIndex ?? true,
        robotsFollow: existing.robotsFollow ?? true,
      })
      setHydrated(true)
    }
  }, [existing, isCreate])

  // ─── Live SEO analyzer ─────────────────────────────────────────────────
  // Debounced: send the current draft to /api/seo/analyze and render the
  // score + suggestions + SERP preview. Skip when there's nothing useful
  // yet (no title + no content) to avoid noisy initial analysis.
  const [analysis, setAnalysis] = useState<SeoAnalysisResult | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  // OG image generation state — the "Generate social card" button calls the
  // AI image generator + sharp text composite. Takes ~10-20s.
  const [generatingOg, setGeneratingOg] = useState(false)
  useEffect(() => {
    if (!form.title && !form.content) {
      setAnalysis(null)
      return
    }
    setAnalyzing(true)
    const t = setTimeout(async () => {
      try {
        const result = await api.seo.analyze({
          title: form.title,
          excerpt: form.excerpt,
          content: form.content,
          slug: form.slug || slugify(form.title),
          imageUrl: form.imageUrl || null,
          seoTitle: form.seoTitle || null,
          seoDescription: form.seoDescription || null,
          focusKeyword: form.focusKeyword || null,
          ogImageUrl: form.ogImageUrl || null,
          canonicalUrl: form.canonicalUrl || null,
          robotsIndex: form.robotsIndex,
          // Pass the currently-selected category/tag slugs so the
          // suggestion engine can score candidates by shared taxonomy.
          categorySlugs: form.categories,
          tagSlugs: form.tags,
        })
        setAnalysis(result)
      } catch {
        // silent — analyzer is best-effort
      } finally {
        setAnalyzing(false)
      }
    }, 600)
    return () => clearTimeout(t)
  }, [
    form.title,
    form.excerpt,
    form.content,
    form.slug,
    form.imageUrl,
    form.seoTitle,
    form.seoDescription,
    form.focusKeyword,
    form.ogImageUrl,
    form.canonicalUrl,
    form.robotsIndex,
    // Taxonomy changes affect the suggested-links scoring, so re-run the
    // analyzer when categories or tags change.
    form.categories,
    form.tags,
  ])

  // ─── OG image generation ────────────────────────────────────────────────
  // Calls the AI image generator + sharp text composite to produce a branded
  // 1344×768 social share card. The generated image is saved to
  // /og/{slug}.png and the form's ogImageUrl field is updated.
  async function handleGenerateOg() {
    if (!form.title.trim()) {
      toast.error("Add a title first — it's rendered on the social card")
      return
    }
    setGeneratingOg(true)
    try {
      const slug = form.slug || slugify(form.title)
      const result = await api.seo.generateOgImage({
        title: form.title,
        slug,
        category: form.categories[0],
        focusKeyword: form.focusKeyword || undefined,
        // If editing an existing article, pass the articleId so the API
        // also persists the ogImageArticle field to the DB.
        articleId: (!isCreate && id) ? id : undefined,
      })
      setForm((f) => ({ ...f, ogImageUrl: result.url }))
      toast.success(result.fallback ? "Social card generated (gradient)" : "Social card generated", {
        description: "Saved to /og/" + slug + ".png",
      })
    } catch (e) {
      toast.error("Failed to generate social card", { description: String(e) })
    } finally {
      setGeneratingOg(false)
    }
  }

  async function handleSubmit() {
    if (!form.title.trim()) {
      toast.error("Title is required")
      return
    }
    if (form.categories.length === 0) {
      toast.error("Pick at least one category")
      return
    }
    setSaving(true)
    try {
      // Send the canonical author reference (authorSlug) + the legacy
      // authorName string (so the API can fall back to it if needed).
      const payload = {
        ...form,
        author: form.authorName,
        authorSlug: form.authorSlug,
        slug: form.slug || slugify(form.title),
      }
      if (!isCreate && id) {
        await api.articles.update(id, payload)
        toast.success("Article updated")
      } else {
        await api.articles.create(payload)
        toast.success("Article created")
      }
      navigate("admin-articles")
    } catch (e) {
      toast.error("Failed to save article", { description: String(e) })
    } finally {
      setSaving(false)
    }
  }

  const title = isCreate ? "New Article" : "Edit Article"

  // Loading state for edit mode (waiting for the article to fetch).
  if (!hydrated && !isCreate) {
    return (
      <AdminShell
        title={title}
        actionLabel="← Back to Articles"
        onAction={() => navigate("admin-articles")}
      >
        <Card>
          <CardContent className="p-6 space-y-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-48 w-full" />
          </CardContent>
        </Card>
      </AdminShell>
    )
  }

  return (
    <AdminShell
      title={title}
      actionLabel="← Back to Articles"
      onAction={() => navigate("admin-articles")}
    >
      {/* Status chips */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="secondary">
          {isCreate ? "Creating" : "Editing"}
        </Badge>
        {form.published ? (
          new Date(form.publishedAt) > new Date() ? (
            <Badge className="bg-amber-500 text-white">⏰ Scheduled</Badge>
          ) : (
            <Badge className="bg-emerald-600 text-white">Live</Badge>
          )
        ) : (
          <Badge variant="outline">Draft</Badge>
        )}
        {form.featured && <Badge className="bg-primary text-primary-foreground">Featured</Badge>}
      </div>

      <Card>
        <CardContent className="p-6 space-y-5">
          {/* Title */}
          <div className="grid gap-1.5">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={form.title}
              onChange={(e) => {
                const t = e.target.value
                setForm((f) => ({
                  ...f,
                  title: t,
                  slug: isCreate ? slugify(t) : f.slug,
                }))
              }}
              placeholder="Enter article title"
              autoFocus={isCreate}
            />
          </div>

          {/* Slug */}
          <div className="grid gap-1.5">
            <Label htmlFor="slug">Slug</Label>
            <Input
              id="slug"
              value={form.slug}
              onChange={(e) =>
                setForm((f) => ({ ...f, slug: e.target.value }))
              }
              placeholder="auto-from-title"
            />
            <p className="text-xs text-muted-foreground">
              URL: /news/<span className="font-mono">{form.slug || "auto-from-title"}</span>
            </p>
          </div>

          {/* Excerpt */}
          <div className="grid gap-1.5">
            <Label htmlFor="excerpt">Excerpt</Label>
            <Textarea
              id="excerpt"
              value={form.excerpt}
              onChange={(e) =>
                setForm((f) => ({ ...f, excerpt: e.target.value }))
              }
              rows={2}
              placeholder="Short summary"
            />
          </div>

          {/* Content */}
          <div className="grid gap-1.5">
            <Label htmlFor="content">Content</Label>
            <MarkdownEditor
              value={form.content}
              onChange={(v) => setForm((f) => ({ ...f, content: v }))}
              placeholder="Write the article body. Use the toolbar for bold, italic, alignment, headings, links and photos."
              rows={18}
            />
          </div>

          {/* Categories + Author */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label>Categories</Label>
              <p className="text-xs text-muted-foreground">
                Select all that apply — the post appears in each selected
                category&apos;s archive at{" "}
                <code className="font-mono text-[10px]">/news/category/&lt;slug&gt;</code>.
              </p>
              <div className="flex flex-wrap gap-2 rounded-md border bg-card p-2.5 max-h-[140px] overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border">
                {categorySlugs.map((c) => {
                  const checked = form.categories.includes(c)
                  // Look up the display name from the loaded Category entities;
                  // fall back to capitalizing the slug.
                  const catObj = categoriesData?.find((x) => x.slug === c)
                  const label = catObj?.name || c.charAt(0).toUpperCase() + c.slice(1)
                  return (
                    <label
                      key={c}
                      className={cn(
                        "flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                        checked
                          ? "border-primary bg-primary/10 text-primary"
                          : "text-muted-foreground hover:bg-accent"
                      )}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() =>
                          setForm((f) => ({
                            ...f,
                            categories: checked
                              ? f.categories.filter((x) => x !== c)
                              : [...f.categories, c],
                          }))
                        }
                      />
                      {label}
                    </label>
                  )
                })}
                {/* Show any categories the article has that aren't in the
                    loaded list (e.g. created inline on a previous save and
                    the list cache hasn't refreshed yet). */}
                {form.categories
                  .filter((c) => !categorySlugs.includes(c))
                  .map((c) => {
                    const checked = true
                    return (
                      <label
                        key={c}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md border border-primary bg-primary/10 text-primary px-2.5 py-1.5 text-xs font-medium capitalize"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() =>
                            setForm((f) => ({
                              ...f,
                              categories: f.categories.filter((x) => x !== c),
                            }))
                          }
                        />
                        {c}
                      </label>
                    )
                  })}
              </div>
              {/* Inline "Add new category" — type a name, press Enter, it
                  gets added to the form state. The Category entity is
                  created on save by the API's resolveCategoryIds(). */}
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  const v = (e.currentTarget.elements.namedItem("newcat") as HTMLInputElement).value.trim()
                  if (!v) return
                  const slug = slugify(v)
                  if (!slug) return
                  if (form.categories.includes(slug)) {
                    toast.error("Category already selected")
                    return
                  }
                  setForm((f) => ({ ...f, categories: [...f.categories, slug] }))
                  ;(e.currentTarget.elements.namedItem("newcat") as HTMLInputElement).value = ""
                }}
              >
                <Input
                  name="newcat"
                  placeholder="Add new category…"
                  className="text-xs h-8"
                />
                <Button type="submit" size="sm" variant="outline" className="h-8 px-2">
                  <Plus className="h-3.5 w-3.5" /> Add
                </Button>
              </form>
              {form.categories.length === 0 && (
                <p className="text-xs text-red-600">
                  Pick at least one category.
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label>Author</Label>
              <p className="text-xs text-muted-foreground">
                Searchable list — pick an existing author or click{" "}
                <strong>+ New author</strong> at the bottom to create one.
                Each author gets an indexable profile at{" "}
                <code className="font-mono text-[10px]">/authors/&lt;slug&gt;</code>.
              </p>
              <AuthorCombobox
                value={form.authorSlug}
                onChange={(slug, author) => {
                  setForm((f) => ({
                    ...f,
                    authorSlug: slug,
                    // Update the legacy authorName field too — used for the
                    // byline preview + as a fallback if the authorSlug
                    // lookup fails on save.
                    authorName: author?.name ?? "",
                  }))
                }}
              />
            </div>
          </div>

          {/* Tags + Published At */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="tags">Tags</Label>
              <p className="text-xs text-muted-foreground">
                Type a tag + press Enter or comma — each tag becomes an
                indexable archive at{" "}
                <code className="font-mono text-[10px]">/news/tag/&lt;slug&gt;</code>.
              </p>
              {/* Chips input — shows existing tags as removable chips, plus a
                  text input for adding new ones. Tags are auto-slugified on
                  save by the API. */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-card p-2 min-h-[44px] focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1">
                {form.tags.map((t, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200"
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({ ...f, tags: f.tags.filter((_, idx) => idx !== i) }))
                      }
                      className="ml-0.5 rounded-full p-0.5 hover:bg-emerald-200"
                      aria-label={`Remove tag ${t}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  placeholder={form.tags.length === 0 ? "india, t20-world-cup, virat-kohli" : "Add another…"}
                  className="flex-1 min-w-[140px] bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault()
                      const v = (e.target as HTMLInputElement).value.trim().replace(/,$/, "")
                      if (!v) return
                      // De-dup by slug — don't add "Kohli" if "kohli" already exists.
                      const newSlug = slugify(v)
                      if (form.tags.some((t) => slugify(t) === newSlug)) {
                        ;(e.target as HTMLInputElement).value = ""
                        return
                      }
                      setForm((f) => ({ ...f, tags: [...f.tags, v] }))
                      ;(e.target as HTMLInputElement).value = ""
                    } else if (e.key === "Backspace" && (e.target as HTMLInputElement).value === "") {
                      // Backspace on empty input removes the last chip.
                      setForm((f) => ({ ...f, tags: f.tags.slice(0, -1) }))
                    }
                  }}
                  onBlur={(e) => {
                    // On blur, commit any in-progress text as a tag.
                    const v = e.target.value.trim()
                    if (!v) return
                    const newSlug = slugify(v)
                    if (form.tags.some((t) => slugify(t) === newSlug)) {
                      e.target.value = ""
                      return
                    }
                    setForm((f) => ({ ...f, tags: [...f.tags, v] }))
                    e.target.value = ""
                  }}
                />
              </div>
              {form.tags.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {form.tags.length} tag{form.tags.length === 1 ? "" : "s"} ·{" "}
                  {form.tags.map((t) => slugify(t)).join(", ")}
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="publishedAt">Published At</Label>
              <Input
                id="publishedAt"
                type="datetime-local"
                value={form.publishedAt}
                onChange={(e) =>
                  setForm((f) => ({ ...f, publishedAt: e.target.value }))
                }
              />
              {form.published && new Date(form.publishedAt) > new Date() && (
                <p className="text-xs text-amber-600 font-medium">
                  ⏰ This article is scheduled — it will go live at{" "}
                  {new Date(form.publishedAt).toLocaleString()}.
                </p>
              )}
            </div>
          </div>

          {/* Hero image */}
          <div className="grid gap-1.5">
            <Label htmlFor="imageUrl">Hero image URL (optional)</Label>
            <Input
              id="imageUrl"
              value={form.imageUrl}
              onChange={(e) =>
                setForm((f) => ({ ...f, imageUrl: e.target.value }))
              }
              placeholder="https://… or /uploads/your-image.png"
            />
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <UploadButton
                label="Upload hero photo"
                withBrowse
                onUploaded={(url) =>
                  setForm((f) => ({ ...f, imageUrl: url }))
                }
              />
              {form.imageUrl && (
                <img
                  src={form.imageUrl}
                  alt="Hero preview"
                  className="h-16 w-24 rounded border object-cover"
                />
              )}
            </div>
          </div>

          {/* Image caption */}
          <div className="grid gap-1.5">
            <Label htmlFor="imageCaption">Image caption (optional)</Label>
            <Input
              id="imageCaption"
              value={form.imageCaption}
              onChange={(e) =>
                setForm((f) => ({ ...f, imageCaption: e.target.value }))
              }
              placeholder="e.g. India celebrate with the Champions Trophy in Dubai. Photo: Getty Images"
            />
            <p className="text-xs text-muted-foreground">
              Shown as a small caption beneath the hero image on the article page.
            </p>
          </div>

          {/* ─── SEO Studio section ─────────────────────────────────────── */}
          <Card className="border-primary/30 bg-primary/[0.02]">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Search className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-semibold">SEO</h3>
                  <Badge variant="secondary" className="text-[10px]">
                    overrides title / excerpt / image when set
                  </Badge>
                </div>
                {/* Live score */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">SEO score</span>
                  {analyzing ? (
                    <span className="text-xs text-muted-foreground">analyzing…</span>
                  ) : analysis ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ring-1 ring-inset",
                        scoreColor(analysis.score),
                      )}
                    >
                      <Gauge className="h-3 w-3" />
                      {analysis.score}
                      <span className="opacity-70 font-normal">· {scoreLabel(analysis.score)}</span>
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </div>
              </div>

              {/* SERP preview — what Google will show in search results */}
              <div className="rounded-md border bg-white p-3">
                <div className="text-[11px] text-muted-foreground mb-1 font-medium">
                  SERP Preview
                </div>
                <div className="text-[#202124]">
                  <div className="text-[#1a0dab] text-base leading-tight truncate">
                    {analysis?.effectiveTitle || form.seoTitle || form.title || "Your article title"}
                  </div>
                  <div className="text-[#006621] text-xs truncate">
                    usacricketers.com › news ›{" "}
                    {form.slug || slugify(form.title || "your-article")}
                  </div>
                  <div className="text-[#545454] text-sm mt-0.5 line-clamp-2">
                    {analysis?.effectiveDescription ||
                      form.seoDescription ||
                      form.excerpt ||
                      "Your meta description will appear here. Add an excerpt or SEO description to control how this article looks in Google search results."}
                  </div>
                </div>
              </div>

              {/* Focus keyword */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="focusKeyword">Focus Keyword</Label>
                  <Input
                    id="focusKeyword"
                    value={form.focusKeyword}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, focusKeyword: e.target.value }))
                    }
                    placeholder="e.g. india champions trophy"
                  />
                  <p className="text-xs text-muted-foreground">
                    The primary keyword this article targets. Used for SEO scoring.
                  </p>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="canonicalUrl">Canonical URL (optional)</Label>
                  <Input
                    id="canonicalUrl"
                    value={form.canonicalUrl}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, canonicalUrl: e.target.value }))
                    }
                    placeholder="auto → /news/[slug]"
                  />
                  <p className="text-xs text-muted-foreground">
                    Override only when this article is syndicated from another source.
                  </p>
                </div>
              </div>

              {/* SEO title */}
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="seoTitle">SEO Title</Label>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      (form.seoTitle || form.title).length > TITLE_MAX
                        ? "text-red-600 font-medium"
                        : (form.seoTitle || form.title).length < TITLE_MIN
                          ? "text-amber-600"
                          : "text-emerald-600",
                    )}
                  >
                    {(form.seoTitle || form.title).length} / {TITLE_MIN}-{TITLE_MAX}
                  </span>
                </div>
                <Input
                  id="seoTitle"
                  value={form.seoTitle}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, seoTitle: e.target.value }))
                  }
                  placeholder={form.title || "falls back to article title"}
                />
                <p className="text-xs text-muted-foreground">
                  Overrides the title tag + OG title. Falls back to the article title when empty.
                </p>
              </div>

              {/* SEO description */}
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="seoDescription">Meta Description</Label>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      (form.seoDescription || form.excerpt).length > DESC_MAX
                        ? "text-red-600 font-medium"
                        : (form.seoDescription || form.excerpt).length < DESC_MIN
                          ? "text-amber-600"
                          : "text-emerald-600",
                    )}
                  >
                    {(form.seoDescription || form.excerpt).length} / {DESC_MIN}-{DESC_MAX}
                  </span>
                </div>
                <Textarea
                  id="seoDescription"
                  value={form.seoDescription}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, seoDescription: e.target.value }))
                  }
                  rows={2}
                  placeholder={form.excerpt || "falls back to excerpt"}
                />
                <p className="text-xs text-muted-foreground">
                  The snippet Google shows in search results. Aim for 120–155 characters.
                </p>
              </div>

              {/* OG image + Generate social card button */}
              <div className="grid gap-1.5">
                <Label htmlFor="ogImageUrl">Social Share Image</Label>
                <Input
                  id="ogImageUrl"
                  value={form.ogImageUrl}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, ogImageUrl: e.target.value }))
                  }
                  placeholder="falls back to hero image"
                />
                <p className="text-xs text-muted-foreground">
                  Override the OG/Twitter share image. Falls back to the hero image.
                  Generate a branded social card with the article title + site name.
                </p>
                {/* Generate button + preview */}
                <div className="flex flex-wrap items-center gap-3 mt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleGenerateOg}
                    disabled={generatingOg || !form.title.trim()}
                    className="gap-1.5"
                  >
                    {generatingOg ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Generating… (~15s)
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        Generate social card
                      </>
                    )}
                  </Button>
                  {form.ogImageUrl && (
                    <img
                      src={form.ogImageUrl}
                      alt="OG image preview"
                      className="h-16 w-[112px] rounded border object-cover"
                    />
                  )}
                </div>
              </div>

              {/* Robots index/follow */}
              <div className="flex flex-wrap items-center gap-6 pt-2 border-t">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <Switch
                    checked={form.robotsIndex}
                    onCheckedChange={(c) =>
                      setForm((f) => ({ ...f, robotsIndex: c }))
                    }
                  />
                  Allow indexing
                  <span className="text-xs text-muted-foreground font-normal">
                    (off → <code>noindex</code>)
                  </span>
                </label>
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <Switch
                    checked={form.robotsFollow}
                    onCheckedChange={(c) =>
                      setForm((f) => ({ ...f, robotsFollow: c }))
                    }
                  />
                  Follow links
                  <span className="text-xs text-muted-foreground font-normal">
                    (off → <code>nofollow</code>)
                  </span>
                </label>
              </div>

              {/* Suggestions list */}
              {analysis && analysis.suggestions.length > 0 && (
                <div className="rounded-md border bg-card p-3 space-y-1.5 max-h-56 overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                    Analysis
                  </div>
                  {analysis.suggestions.map((s, i) => (
                    <div
                      key={i}
                      className={cn(
                        "flex items-start gap-2 text-xs leading-relaxed",
                        s.severity === "good" && "text-emerald-700",
                        s.severity === "warning" && "text-amber-700",
                        s.severity === "bad" && "text-red-700",
                      )}
                    >
                      <span className="mt-0.5 shrink-0">
                        {s.severity === "good" ? "✓" : s.severity === "warning" ? "⚠" : "✗"}
                      </span>
                      <span>{s.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Word count + score meter */}
              {analysis && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {analysis.wordCount} words · {analysis.titleLength}-char title ·{" "}
                      {analysis.descriptionLength}-char description
                    </span>
                    <span>{scoreLabel(analysis.score)}</span>
                  </div>
                  <Progress
                    value={analysis.score}
                    className={cn(
                      "h-1.5",
                      analysis.score >= 80 && "[&>div]:bg-emerald-500",
                      analysis.score >= 60 && analysis.score < 80 && "[&>div]:bg-amber-500",
                      analysis.score >= 40 && analysis.score < 60 && "[&>div]:bg-orange-500",
                      analysis.score < 40 && "[&>div]:bg-red-500",
                    )}
                  />
                </div>
              )}

              {/* ─── Internal Links panel ────────────────────────────────
                  Shows: (1) found internal links with valid/broken status,
                  (2) broken-link warnings, (3) suggested articles to link
                  to with one-click "copy markdown" buttons. */}
              {analysis && (
                <InternalLinksPanel analysis={analysis} />
              )}
            </CardContent>
          </Card>

          {/* Toggles */}
          <div className="flex flex-wrap items-center gap-6 pt-1 border-t">
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <Switch
                checked={form.featured}
                onCheckedChange={(c) =>
                  setForm((f) => ({ ...f, featured: c }))
                }
              />
              Featured
            </label>
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <Switch
                checked={form.published}
                onCheckedChange={(c) =>
                  setForm((f) => ({ ...f, published: c }))
                }
              />
              Published
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Sticky action bar — Save + Back */}
      <div className="sticky bottom-4 z-20 flex items-center justify-end gap-2 rounded-xl border bg-card/95 p-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <Button
          variant="outline"
          onClick={() => navigate("admin-articles")}
          className="gap-1.5"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Articles
        </Button>
        <Button onClick={handleSubmit} disabled={saving} className="gap-1.5">
          <Save className="h-4 w-4" />
          {saving
            ? "Saving..."
            : isCreate
              ? "Create Article"
              : "Save Changes"}
        </Button>
      </div>
    </AdminShell>
  )
}
