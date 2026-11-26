"use client"

import * as React from "react"
import { useAppStore } from "@/lib/store"
import { api } from "@/lib/api"
import { useFetch } from "@/lib/use-data"
import { AdminShell } from "@/components/admin/admin-shell"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { scoreColor, scoreLabel } from "@/lib/seo"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import {
  SearchIcon,
  TrendingUp,
  AlertTriangle,
  ImageOff,
  Type,
  Hash,
  Plus,
  Trash2,
  Pencil,
  Save,
  ExternalLink,
  RefreshCw,
  ArrowRight,
  Ban,
  Gauge,
  Link as LinkIcon,
} from "lucide-react"
import type { Redirect, SeoAuditRow, SeoAuditSummary, SeoSettings } from "@/lib/types"

/* ─────────────────────────── Score badge ──────────────────────────────── */

function ScoreBadge({ score }: { score: number }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-[44px] items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold ring-1 ring-inset",
        scoreColor(score),
      )}
      title={scoreLabel(score)}
    >
      {score}
    </span>
  )
}

/* ───────────────────────────── Audit tab ──────────────────────────────── */

function StatCard({
  label,
  value,
  icon: Icon,
  tone = "default",
  hint,
}: {
  label: string
  value: number | string
  icon: React.ElementType
  tone?: "default" | "warn" | "bad" | "good"
  hint?: string
}) {
  const toneCls = {
    default: "text-foreground bg-card",
    warn: "text-amber-700 bg-amber-50 ring-amber-200",
    bad: "text-red-700 bg-red-50 ring-red-200",
    good: "text-emerald-700 bg-emerald-50 ring-emerald-200",
  }[tone]
  return (
    <div className={cn("rounded-lg border p-3 ring-1 ring-inset", toneCls)}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
          {label}
        </span>
        <Icon className="h-3.5 w-3.5 opacity-70" />
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] opacity-70">{hint}</div>}
    </div>
  )
}

function AuditTab() {
  const navigate = useAppStore((s) => s.navigate)
  const { data, loading, error, refetch } = useFetch(() => api.seo.audit(), [])
  const [search, setSearch] = React.useState("")
  const [filter, setFilter] = React.useState<"all" | "bad" | "missing" | "noindex">("all")

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }
  if (error || !data) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Failed to load audit.{" "}
          <Button size="sm" variant="outline" onClick={refetch}>
            Retry
          </Button>
        </CardContent>
      </Card>
    )
  }

  const { summary, rows } = data
  const filtered = rows.filter((r) => {
    if (search) {
      const q = search.toLowerCase()
      if (
        !r.title.toLowerCase().includes(q) &&
        !r.slug.toLowerCase().includes(q) &&
        !(r.focusKeyword || "").toLowerCase().includes(q)
      )
        return false
    }
    if (filter === "bad") return r.score < 60
    if (filter === "missing")
      return (
        r.issues.missingTitle ||
        r.issues.missingDescription ||
        r.issues.missingImage ||
        r.issues.missingFocusKeyword
      )
    if (filter === "noindex") return r.issues.noindex
    return true
  })

  const maxBucket = Math.max(1, ...summary.scoreBuckets)

  return (
    <div className="space-y-5">
      {/* Headline stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        <StatCard
          label="Articles"
          value={summary.totalArticles}
          icon={Type}
          hint={`${summary.publishedArticles} live · ${summary.draftArticles} drafts`}
        />
        <StatCard
          label="Avg Score"
          value={summary.avgScore}
          icon={Gauge}
          tone={
            summary.avgScore >= 80
              ? "good"
              : summary.avgScore >= 60
                ? "warn"
                : "bad"
          }
        />
        <StatCard
          label="Missing Title"
          value={summary.missingTitle}
          icon={Type}
          tone={summary.missingTitle > 0 ? "bad" : "good"}
        />
        <StatCard
          label="Missing Desc"
          value={summary.missingDescription}
          icon={AlertTriangle}
          tone={summary.missingDescription > 0 ? "warn" : "good"}
        />
        <StatCard
          label="Missing Image"
          value={summary.missingImage}
          icon={ImageOff}
          tone={summary.missingImage > 0 ? "warn" : "good"}
        />
        <StatCard
          label="No Internal Links"
          value={summary.missingInternalLinks}
          icon={LinkIcon}
          tone={summary.missingInternalLinks > 0 ? "warn" : "good"}
          hint={summary.missingInternalLinks > 0 ? "add cross-links" : undefined}
        />
        <StatCard
          label="No-Index"
          value={summary.noindexArticles}
          icon={Ban}
          tone={summary.noindexArticles > 0 ? "warn" : "good"}
        />
      </div>

      {/* Score histogram */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold">Score Distribution</h3>
            <span className="text-xs text-muted-foreground">
              {summary.totalArticles} articles
            </span>
          </div>
          <div className="flex items-end gap-2 h-24">
            {summary.scoreBuckets.map((count, i) => {
              const labels = ["0-20", "21-40", "41-60", "61-80", "81-100"]
              const tones = [
                "bg-red-500",
                "bg-orange-500",
                "bg-amber-500",
                "bg-lime-500",
                "bg-emerald-500",
              ]
              const pct = (count / maxBucket) * 100
              return (
                <div key={i} className="flex-1 flex flex-col items-center gap-1">
                  <div className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {count}
                  </div>
                  <div className="w-full rounded-t-md bg-muted/40 relative" style={{ height: "100%" }}>
                    <div
                      className={cn("absolute bottom-0 left-0 right-0 rounded-t-md", tones[i])}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-muted-foreground">{labels[i]}</div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Worst offenders — "fix these first" */}
      {summary.worstRows.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="h-4 w-4 text-red-600" />
              <h3 className="text-sm font-semibold">Fix These First</h3>
              <span className="text-xs text-muted-foreground">
                Lowest-scoring articles
              </span>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {summary.worstRows.slice(0, 6).map((r) => (
                <button
                  key={r.id}
                  onClick={() => navigate("admin-article-edit", r.id)}
                  className="flex items-center gap-3 rounded-md border bg-card p-2.5 text-left hover:bg-accent transition-colors"
                >
                  <ScoreBadge score={r.score} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.title}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      /news/{r.slug}
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Full audit table */}
      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-2 p-3 border-b">
            <div className="relative flex-1 min-w-[200px]">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by title, slug or keyword..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
              <SelectTrigger className="w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All articles</SelectItem>
                <SelectItem value="bad">Score &lt; 60</SelectItem>
                <SelectItem value="missing">Missing SEO</SelectItem>
                <SelectItem value="noindex">No-index</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={refetch}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border">
            <Table>
              <TableHeader className="sticky top-0 bg-card z-10">
                <TableRow>
                  <TableHead className="w-[60px]">Score</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead className="hidden md:table-cell">Focus Keyword</TableHead>
                  <TableHead className="text-center">Issues</TableHead>
                  <TableHead className="text-center">Index</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                      No articles match this filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((r: SeoAuditRow) => {
                    const issueCount = Object.values(r.issues).filter(Boolean).length
                    return (
                      <TableRow key={r.id}>
                        <TableCell>
                          <ScoreBadge score={r.score} />
                        </TableCell>
                        <TableCell className="max-w-[280px]">
                          <div className="truncate font-medium">{r.title}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            /news/{r.slug}
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {r.focusKeyword ? (
                            <Badge variant="secondary" className="font-mono text-xs">
                              <Hash className="h-3 w-3 mr-0.5" />
                              {r.focusKeyword}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {issueCount === 0 ? (
                            <span className="text-emerald-600 text-xs font-medium">OK</span>
                          ) : (
                            <Badge variant="outline" className="text-xs">
                              {issueCount}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {r.robotsIndex ? (
                            <span className="text-emerald-600 text-xs">Yes</span>
                          ) : (
                            <Badge className="bg-amber-500 text-white text-xs">noindex</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => navigate("admin-article-edit", r.id)}
                            aria-label="Edit article"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          {r.published && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="View on site"
                              onClick={() => {
                                window.open(`/news/${r.slug}`, "_blank")
                              }}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/* ─────────────────────────── Settings tab ─────────────────────────────── */

function SettingsTab() {
  const { data, loading, refetch } = useFetch(() => api.seo.getSettings(), [])
  const [form, setForm] = React.useState<SeoSettings | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (data) setForm(data)
  }, [data])

  if (loading && !form) {
    return <Skeleton className="h-96 w-full" />
  }
  if (!form) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Failed to load settings.{" "}
          <Button size="sm" variant="outline" onClick={refetch}>
            Retry
          </Button>
        </CardContent>
      </Card>
    )
  }

  const update = <K extends keyof SeoSettings>(key: K, value: SeoSettings[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f))

  async function handleSave() {
    if (!form) return
    setSaving(true)
    try {
      await api.seo.saveSettings(form)
      toast.success("SEO settings saved")
    } catch (e) {
      toast.error("Failed to save", { description: String(e) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-5 space-y-4">
          <h3 className="text-sm font-semibold">Site Identity</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="siteName">Site Name</Label>
              <Input
                id="siteName"
                value={form.siteName}
                onChange={(e) => update("siteName", e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="siteTitleTemplate">Title Template</Label>
              <Input
                id="siteTitleTemplate"
                value={form.siteTitleTemplate}
                onChange={(e) => update("siteTitleTemplate", e.target.value)}
                placeholder="%s — site name"
              />
              <p className="text-xs text-muted-foreground">
                <code>%s</code> is replaced with each page&apos;s title.
              </p>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="defaultOgImage">Default OG Image</Label>
              <Input
                id="defaultOgImage"
                value={form.defaultOgImage}
                onChange={(e) => update("defaultOgImage", e.target.value)}
                placeholder="/og-default.png"
              />
              <p className="text-xs text-muted-foreground">
                Used when an article has no hero image.
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="twitterHandle">Twitter Handle</Label>
              <Input
                id="twitterHandle"
                value={form.twitterHandle}
                onChange={(e) => update("twitterHandle", e.target.value)}
                placeholder="@usacricketers"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 space-y-4">
          <h3 className="text-sm font-semibold">Organization (Schema.org)</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="organizationName">Organization Name</Label>
              <Input
                id="organizationName"
                value={form.organizationName}
                onChange={(e) => update("organizationName", e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="organizationLogo">Organization Logo URL</Label>
              <Input
                id="organizationLogo"
                value={form.organizationLogo}
                onChange={(e) => update("organizationLogo", e.target.value)}
                placeholder="/logo.svg"
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="organizationSameAs">Social Profiles (JSON array)</Label>
            <Textarea
              id="organizationSameAs"
              value={form.organizationSameAs}
              onChange={(e) => update("organizationSameAs", e.target.value)}
              rows={3}
              placeholder='["https://twitter.com/...","https://youtube.com/..."]'
            />
            <p className="text-xs text-muted-foreground">
              Rendered as <code>sameAs</code> in the Organization JSON-LD on the homepage.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 space-y-4">
          <h3 className="text-sm font-semibold">Search Engine Verification</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="googleSiteVerification">Google Search Console</Label>
              <Input
                id="googleSiteVerification"
                value={form.googleSiteVerification}
                onChange={(e) => update("googleSiteVerification", e.target.value)}
                placeholder="content value from google-site-verification meta tag"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="bingSiteVerification">Bing Webmaster Tools</Label>
              <Input
                id="bingSiteVerification"
                value={form.bingSiteVerification}
                onChange={(e) => update("bingSiteVerification", e.target.value)}
                placeholder="content value from msvalidate.01 meta tag"
              />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="facebookAppId">Facebook App ID</Label>
              <Input
                id="facebookAppId"
                value={form.facebookAppId}
                onChange={(e) => update("facebookAppId", e.target.value)}
                placeholder="1234567890"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="defaultLocale">Default OG Locale</Label>
              <Input
                id="defaultLocale"
                value={form.defaultLocale}
                onChange={(e) => update("defaultLocale", e.target.value)}
                placeholder="en_US"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">robots.txt</h3>
            <a
              href="/robots.txt"
              target="_blank"
              rel="noreferrer"
              className="text-xs text-primary hover:underline inline-flex items-center gap-1"
            >
              View live <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <Textarea
            value={form.robotsTxtRaw}
            onChange={(e) => update("robotsTxtRaw", e.target.value)}
            rows={10}
            className="font-mono text-xs"
            spellCheck={false}
          />
          <p className="text-xs text-muted-foreground">
            The <code>Sitemap:</code> line is auto-rewritten to an absolute URL when served.
            Changes take effect immediately.
          </p>
        </CardContent>
      </Card>

      <div className="sticky bottom-4 z-20 flex items-center justify-end gap-2 rounded-xl border bg-card/95 p-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <Button variant="outline" onClick={refetch}>
          Reset
        </Button>
        <Button onClick={handleSave} disabled={saving} className="gap-1.5">
          <Save className="h-4 w-4" />
          {saving ? "Saving..." : "Save Settings"}
        </Button>
      </div>
    </div>
  )
}

/* ─────────────────────────── Redirects tab ────────────────────────────── */

function RedirectsTab() {
  const [search, setSearch] = React.useState("")
  const [debouncedQ, setDebouncedQ] = React.useState("")
  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  const { data, loading, refetch } = useFetch(
    () => api.seo.listRedirects(debouncedQ || undefined),
    [debouncedQ],
  )
  const redirects = data ?? []

  const [createOpen, setCreateOpen] = React.useState(false)
  const [createForm, setCreateForm] = React.useState({
    fromPath: "",
    toUrl: "",
    status: 301 as 301 | 302,
    note: "",
  })
  const [creating, setCreating] = React.useState(false)

  const [deleteId, setDeleteId] = React.useState<string | null>(null)

  async function handleCreate() {
    if (!createForm.fromPath.trim() || !createForm.toUrl.trim()) {
      toast.error("Both paths are required")
      return
    }
    setCreating(true)
    try {
      await api.seo.createRedirect(createForm)
      toast.success("Redirect created")
      setCreateForm({ fromPath: "", toUrl: "", status: 301, note: "" })
      setCreateOpen(false)
      refetch()
    } catch (e) {
      toast.error("Failed to create", { description: String(e) })
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.seo.removeRedirect(id)
      toast.success("Redirect removed")
      refetch()
    } catch (e) {
      toast.error("Failed to delete", { description: String(e) })
    }
    setDeleteId(null)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search redirects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button size="sm" variant="outline" onClick={refetch}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
        <Button
          size="sm"
          onClick={() => setCreateOpen((v) => !v)}
          className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          New Redirect
        </Button>
      </div>

      {createOpen && (
        <Card>
          <CardContent className="p-4 space-y-3">
            <h3 className="text-sm font-semibold">New Redirect Rule</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="fromPath">From Path</Label>
                <Input
                  id="fromPath"
                  value={createForm.fromPath}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, fromPath: e.target.value }))
                  }
                  placeholder="/old-url/"
                />
                <p className="text-xs text-muted-foreground">
                  Leading slash enforced; trailing slash + query string stripped.
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="toUrl">To URL</Label>
                <Input
                  id="toUrl"
                  value={createForm.toUrl}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, toUrl: e.target.value }))
                  }
                  placeholder="/new-url or https://..."
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="status">Status Code</Label>
                <Select
                  value={String(createForm.status)}
                  onValueChange={(v) =>
                    setCreateForm((f) => ({
                      ...f,
                      status: Number(v) as 301 | 302,
                    }))
                  }
                >
                  <SelectTrigger id="status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="301">301 — Permanent</SelectItem>
                    <SelectItem value="302">302 — Temporary</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="note">Note (optional)</Label>
                <Input
                  id="note"
                  value={createForm.note}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, note: e.target.value }))
                  }
                  placeholder="why this redirect exists"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleCreate} disabled={creating}>
                {creating ? "Creating..." : "Create Redirect"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="max-h-[60vh] overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border">
            <Table>
              <TableHeader className="sticky top-0 bg-card z-10">
                <TableRow>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-center hidden sm:table-cell">Hits</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={5}>
                      <Skeleton className="h-6 w-full" />
                    </TableCell>
                  </TableRow>
                ) : redirects.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                      No redirect rules yet. Click <strong>New Redirect</strong> to add one.
                    </TableCell>
                  </TableRow>
                ) : (
                  redirects.map((r: Redirect) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs">{r.fromPath}</TableCell>
                      <TableCell className="font-mono text-xs">
                        <div className="flex items-center gap-1">
                          <span className="truncate max-w-[260px]">{r.toUrl}</span>
                          <a
                            href={r.toUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-muted-foreground hover:text-primary"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge
                          variant={r.status === 301 ? "default" : "secondary"}
                          className="text-xs"
                        >
                          {r.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center tabular-nums text-xs hidden sm:table-cell">
                        {r.hits}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setDeleteId(r.id)}
                          className="text-destructive"
                          aria-label="Delete redirect"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this redirect?</AlertDialogTitle>
            <AlertDialogDescription>
              The from-URL will no longer redirect. Visitors hitting it will see a 404 instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteId && handleDelete(deleteId)}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/* ───────────────────────────── Main view ──────────────────────────────── */

export function AdminSeoView() {
  const [tab, setTab] = React.useState<"audit" | "settings" | "redirects">("audit")

  return (
    <AdminShell title="SEO Studio">
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="audit">Audit</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="redirects">Redirects</TabsTrigger>
        </TabsList>
        <TabsContent value="audit" className="mt-4">
          <AuditTab />
        </TabsContent>
        <TabsContent value="settings" className="mt-4">
          <SettingsTab />
        </TabsContent>
        <TabsContent value="redirects" className="mt-4">
          <RedirectsTab />
        </TabsContent>
      </Tabs>
    </AdminShell>
  )
}
