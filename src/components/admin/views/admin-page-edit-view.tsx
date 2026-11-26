"use client"

import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"
import { usePage } from "@/lib/use-data"
import { api } from "@/lib/api"
import { AdminShell } from "@/components/admin/admin-shell"
import { MarkdownEditor } from "@/components/admin/markdown-editor"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { ArrowLeft, Save, FileText } from "lucide-react"
import { toast } from "sonner"
import type { Page } from "@/lib/types"

interface PageFormState {
  title: string
  slug: string
  excerpt: string
  content: string
  // SEO overrides
  seoTitle: string
  seoDescription: string
  focusKeyword: string
  canonicalUrl: string
  ogImageUrl: string
  robotsIndex: boolean
  robotsFollow: boolean
  // Navigation + status
  showInNav: boolean
  navOrder: number
  published: boolean
}

function emptyForm(): PageFormState {
  return {
    title: "",
    slug: "",
    excerpt: "",
    content: "",
    seoTitle: "",
    seoDescription: "",
    focusKeyword: "",
    canonicalUrl: "",
    ogImageUrl: "",
    robotsIndex: true,
    robotsFollow: true,
    showInNav: false,
    navOrder: 100,
    published: true,
  }
}

function slugify(t: string) {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80)
}

export function AdminPageEditView() {
  const id = useAppStore((s) => s.id)
  const navigate = useAppStore((s) => s.navigate)

  const isCreate = !id || id === "new"
  const { data: existing, loading } = usePage(isCreate ? null : id)

  const [form, setForm] = useState<PageFormState>(emptyForm())
  const [saving, setSaving] = useState(false)
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    if (isCreate) {
      setForm(emptyForm())
      setHydrated(true)
      return
    }
    if (existing) {
      setForm({
        title: existing.title,
        slug: existing.slug,
        excerpt: existing.excerpt,
        content: existing.content,
        seoTitle: existing.seoTitle || "",
        seoDescription: existing.seoDescription || "",
        focusKeyword: existing.focusKeyword || "",
        canonicalUrl: existing.canonicalUrl || "",
        ogImageUrl: existing.ogImageUrl || "",
        robotsIndex: existing.robotsIndex ?? true,
        robotsFollow: existing.robotsFollow ?? true,
        showInNav: existing.showInNav,
        navOrder: existing.navOrder,
        published: existing.published,
      })
      setHydrated(true)
    }
  }, [existing, isCreate])

  async function handleSubmit() {
    if (!form.title.trim()) {
      toast.error("Title is required")
      return
    }
    setSaving(true)
    try {
      const payload = {
        ...form,
        slug: form.slug || slugify(form.title),
      }
      if (!isCreate && id) {
        await api.pages.update(id, payload)
        toast.success("Page updated")
      } else {
        await api.pages.create(payload)
        toast.success("Page created")
      }
      navigate("admin-pages")
    } catch (e) {
      toast.error("Failed to save page", { description: String(e) })
    } finally {
      setSaving(false)
    }
  }

  const title = isCreate ? "New Page" : "Edit Page"

  if (!hydrated && !isCreate) {
    return (
      <AdminShell
        title={title}
        actionLabel="← Back to Pages"
        onAction={() => navigate("admin-pages")}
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
      actionLabel="← Back to Pages"
      onAction={() => navigate("admin-pages")}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="secondary">
          {isCreate ? "Creating" : "Editing"}
        </Badge>
        <Badge variant="outline">
          <FileText className="h-3 w-3 mr-1" />
          Custom Page
        </Badge>
        {form.published ? (
          <Badge className="bg-emerald-600 text-white">Live</Badge>
        ) : (
          <Badge variant="outline">Draft</Badge>
        )}
        {form.showInNav && <Badge className="bg-primary text-primary-foreground">In Nav</Badge>}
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
              placeholder="About Us"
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
              placeholder="about-us"
            />
            <p className="text-xs text-muted-foreground">
              URL: <code className="font-mono">/{form.slug || "about-us"}</code>
              {" "}— the page is accessible at this path.
            </p>
          </div>

          {/* Excerpt */}
          <div className="grid gap-1.5">
            <Label htmlFor="excerpt">Excerpt (optional)</Label>
            <Textarea
              id="excerpt"
              value={form.excerpt}
              onChange={(e) =>
                setForm((f) => ({ ...f, excerpt: e.target.value }))
              }
              rows={2}
              placeholder="Short summary shown below the title + used as the meta description if no SEO description is set."
            />
          </div>

          {/* Content */}
          <div className="grid gap-1.5">
            <Label htmlFor="content">Content</Label>
            <MarkdownEditor
              value={form.content}
              onChange={(v) => setForm((f) => ({ ...f, content: v }))}
              placeholder="Write the page body in markdown. Use the toolbar for formatting, links, and images."
              rows={18}
            />
          </div>

          {/* ─── SEO section ─────────────────────────────────────────────── */}
          <Card className="border-primary/30 bg-primary/[0.02]">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold">SEO</h3>
                <Badge variant="secondary" className="text-[10px]">
                  overrides title / excerpt when set
                </Badge>
              </div>

              {/* SERP preview */}
              <div className="rounded-md border bg-white p-3">
                <div className="text-[11px] text-muted-foreground mb-1 font-medium">
                  SERP Preview
                </div>
                <div className="text-[#202124]">
                  <div className="text-[#1a0dab] text-base leading-tight truncate">
                    {form.seoTitle || form.title || "Your page title"}
                  </div>
                  <div className="text-[#006621] text-xs truncate">
                    usacricketers.com › {form.slug || slugify(form.title || "your-page")}
                  </div>
                  <div className="text-[#545454] text-sm mt-0.5 line-clamp-2">
                    {form.seoDescription ||
                      form.excerpt ||
                      "Your meta description will appear here. Add an excerpt or SEO description to control how this page looks in Google search results."}
                  </div>
                </div>
              </div>

              {/* Focus keyword + canonical */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="focusKeyword">Focus Keyword (optional)</Label>
                  <Input
                    id="focusKeyword"
                    value={form.focusKeyword}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, focusKeyword: e.target.value }))
                    }
                    placeholder="e.g. cricket rules"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="canonicalUrl">Canonical URL (optional)</Label>
                  <Input
                    id="canonicalUrl"
                    value={form.canonicalUrl}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, canonicalUrl: e.target.value }))
                    }
                    placeholder={`auto → /${form.slug || "your-page"}`}
                  />
                </div>
              </div>

              {/* SEO title + meta description */}
              <div className="grid gap-1.5">
                <Label htmlFor="seoTitle">SEO Title (optional)</Label>
                <Input
                  id="seoTitle"
                  value={form.seoTitle}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, seoTitle: e.target.value }))
                  }
                  placeholder={form.title || "falls back to page title"}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="seoDescription">Meta Description (optional)</Label>
                <Textarea
                  id="seoDescription"
                  value={form.seoDescription}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, seoDescription: e.target.value }))
                  }
                  rows={2}
                  placeholder={form.excerpt || "falls back to excerpt"}
                />
              </div>

              {/* OG image */}
              <div className="grid gap-1.5">
                <Label htmlFor="ogImageUrl">Social Share Image (optional)</Label>
                <Input
                  id="ogImageUrl"
                  value={form.ogImageUrl}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, ogImageUrl: e.target.value }))
                  }
                  placeholder="/uploads/og-about.png"
                />
              </div>

              {/* Robots */}
              <div className="flex flex-wrap items-center gap-6 pt-2 border-t">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <Switch
                    checked={form.robotsIndex}
                    onCheckedChange={(c) =>
                      setForm((f) => ({ ...f, robotsIndex: c }))
                    }
                  />
                  Allow indexing
                </label>
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <Switch
                    checked={form.robotsFollow}
                    onCheckedChange={(c) =>
                      setForm((f) => ({ ...f, robotsFollow: c }))
                    }
                  />
                  Follow links
                </label>
              </div>
            </CardContent>
          </Card>

          {/* Navigation + status */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="navOrder">Nav Order</Label>
              <Input
                id="navOrder"
                type="number"
                value={form.navOrder}
                onChange={(e) =>
                  setForm((f) => ({ ...f, navOrder: Number(e.target.value) || 100 }))
                }
                placeholder="100"
              />
              <p className="text-xs text-muted-foreground">
                Lower numbers appear first in the site navigation.
              </p>
            </div>
            <div className="flex items-end gap-6 pb-1">
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <Switch
                  checked={form.showInNav}
                  onCheckedChange={(c) =>
                    setForm((f) => ({ ...f, showInNav: c }))
                  }
                />
                Show in nav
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
          </div>
        </CardContent>
      </Card>

      {/* Sticky action bar */}
      <div className="sticky bottom-4 z-20 flex items-center justify-end gap-2 rounded-xl border bg-card/95 p-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <Button
          variant="outline"
          onClick={() => navigate("admin-pages")}
          className="gap-1.5"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Pages
        </Button>
        <Button onClick={handleSubmit} disabled={saving} className="gap-1.5">
          <Save className="h-4 w-4" />
          {saving ? "Saving..." : isCreate ? "Create Page" : "Save Changes"}
        </Button>
      </div>
    </AdminShell>
  )
}
