"use client"

import * as React from "react"
import { api } from "@/lib/api"
import { useAuthors } from "@/lib/use-data"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { cn } from "@/lib/utils"
import { Check, ChevronsUpDown, Plus, User } from "lucide-react"
import { toast } from "sonner"
import type { Author } from "@/lib/types"

interface AuthorComboboxProps {
  /** Currently selected author slug (or null if none). */
  value: string | null
  /** Called when the user picks an author from the list or creates one. */
  onChange: (authorSlug: string | null, author?: Author) => void
  /** When true, the trigger button renders smaller (for compact forms). */
  compact?: boolean
}

/**
 * Searchable author combobox for the article editor.
 *
 * - Type to filter the author list by name.
 * - Pick an existing author → calls onChange with their slug.
 * - Click "+ New author" at the bottom of the list → opens an inline form
 *   (name, slug, bio, avatar, role, twitter, website) that creates the
 *   Author entity via POST /api/authors and immediately selects it.
 *
 * Falls back to a free-text mode if the author list fails to load — the
 * editor can still type any name and it'll be created on save by the
 * article API's resolveAuthor() helper.
 */
export function AuthorCombobox({ value, onChange, compact }: AuthorComboboxProps) {
  const { data: authors, loading, refetch } = useAuthors({ limit: 200 })
  const [open, setOpen] = React.useState(false)
  const [createMode, setCreateMode] = React.useState(false)
  const [creating, setCreating] = React.useState(false)

  // Find the currently-selected author object (so we can show the name
  // + avatar on the trigger button).
  const selected: Author | undefined = React.useMemo(() => {
    if (!value || !authors) return undefined
    return authors.find((a) => a.slug === value)
  }, [value, authors])

  // ─── Create-new-author form state ────────────────────────────────────
  const [createForm, setCreateForm] = React.useState({
    name: "",
    slug: "",
    role: "Staff Writer",
    bio: "",
    avatarUrl: "",
    twitterHandle: "",
    websiteUrl: "",
  })

  function slugify(s: string): string {
    return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80)
  }

  async function handleCreate() {
    if (!createForm.name.trim()) {
      toast.error("Name is required")
      return
    }
    setCreating(true)
    try {
      const payload = {
        ...createForm,
        slug: createForm.slug || slugify(createForm.name),
        avatarUrl: createForm.avatarUrl || undefined,
        twitterHandle: createForm.twitterHandle || undefined,
        websiteUrl: createForm.websiteUrl || undefined,
      }
      const a = await api.authors.create(payload)
      toast.success(`Author "${a.name}" created`)
      onChange(a.slug, a)
      // Reset the form + close the popover.
      setCreateForm({
        name: "",
        slug: "",
        role: "Staff Writer",
        bio: "",
        avatarUrl: "",
        twitterHandle: "",
        websiteUrl: "",
      })
      setCreateMode(false)
      setOpen(false)
      // Refresh the authors list so the new author appears in future combobox opens.
      refetch()
    } catch (e) {
      toast.error("Failed to create author", { description: String(e) })
    } finally {
      setCreating(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={(o) => {
      setOpen(o)
      if (!o) setCreateMode(false)
    }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "w-full justify-between font-normal",
            compact ? "h-8" : "h-10",
            !selected && "text-muted-foreground",
          )}
        >
          {selected ? (
            <span className="flex items-center gap-2 min-w-0">
              {selected.avatarUrl ? (
                <img
                  src={selected.avatarUrl}
                  alt=""
                  className="h-5 w-5 rounded-full object-cover shrink-0"
                />
              ) : (
                <span className="grid h-5 w-5 place-items-center rounded-full bg-muted text-[10px] shrink-0">
                  <User className="h-3 w-3" />
                </span>
              )}
              <span className="truncate">{selected.name}</span>
              {selected.role && (
                <Badge variant="secondary" className="text-[10px] shrink-0">
                  {selected.role}
                </Badge>
              )}
            </span>
          ) : loading ? (
            <span>Loading authors…</span>
          ) : (
            <span>Pick an author…</span>
          )}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[400px] p-0" align="start">
        {createMode ? (
          // ─── Inline create-new-author form ──────────────────────────────
          <div className="p-3 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">New Author</h4>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                onClick={() => setCreateMode(false)}
              >
                ← Back to list
              </Button>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-author-name" className="text-xs">Name *</Label>
              <Input
                id="new-author-name"
                value={createForm.name}
                onChange={(e) => setCreateForm((f) => ({
                  ...f,
                  name: e.target.value,
                  slug: f.slug || slugify(e.target.value),
                }))}
                placeholder="Jane Doe"
                className="h-8"
                autoFocus
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="new-author-slug" className="text-xs">Slug</Label>
                <Input
                  id="new-author-slug"
                  value={createForm.slug}
                  onChange={(e) => setCreateForm((f) => ({ ...f, slug: e.target.value }))}
                  placeholder="jane-doe"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="new-author-role" className="text-xs">Role</Label>
                <Input
                  id="new-author-role"
                  value={createForm.role}
                  onChange={(e) => setCreateForm((f) => ({ ...f, role: e.target.value }))}
                  placeholder="Staff Writer"
                  className="h-8"
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-author-bio" className="text-xs">Bio (optional)</Label>
              <Textarea
                id="new-author-bio"
                value={createForm.bio}
                onChange={(e) => setCreateForm((f) => ({ ...f, bio: e.target.value }))}
                rows={2}
                placeholder="Short author bio…"
                className="text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="new-author-avatar" className="text-xs">Avatar URL</Label>
                <Input
                  id="new-author-avatar"
                  value={createForm.avatarUrl}
                  onChange={(e) => setCreateForm((f) => ({ ...f, avatarUrl: e.target.value }))}
                  placeholder="/uploads/jane.png"
                  className="h-8 text-xs"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="new-author-twitter" className="text-xs">Twitter</Label>
                <Input
                  id="new-author-twitter"
                  value={createForm.twitterHandle}
                  onChange={(e) => setCreateForm((f) => ({ ...f, twitterHandle: e.target.value }))}
                  placeholder="@jane"
                  className="h-8 text-xs"
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-author-website" className="text-xs">Website (optional)</Label>
              <Input
                id="new-author-website"
                value={createForm.websiteUrl}
                onChange={(e) => setCreateForm((f) => ({ ...f, websiteUrl: e.target.value }))}
                placeholder="https://jane.example"
                className="h-8 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => setCreateMode(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleCreate} disabled={creating}>
                {creating ? "Creating…" : "Create Author"}
              </Button>
            </div>
          </div>
        ) : (
          // ─── Searchable list of existing authors ────────────────────────
          <Command>
            <CommandInput placeholder="Search authors…" />
            <CommandList className="max-h-[280px]">
              <CommandEmpty>
                {loading ? "Loading…" : "No author found."}
              </CommandEmpty>
              <CommandGroup>
                {authors?.map((a) => (
                  <CommandItem
                    key={a.id}
                    value={`${a.name} ${a.slug} ${a.role}`}
                    onSelect={() => {
                      onChange(a.slug === value ? null : a.slug, a)
                      setOpen(false)
                    }}
                    className="gap-2"
                  >
                    <Check
                      className={cn(
                        "h-4 w-4 shrink-0",
                        value === a.slug ? "opacity-100" : "opacity-0",
                      )}
                    />
                    {a.avatarUrl ? (
                      <img
                        src={a.avatarUrl}
                        alt=""
                        className="h-5 w-5 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-muted shrink-0">
                        <User className="h-3 w-3" />
                      </span>
                    )}
                    <span className="truncate">{a.name}</span>
                    {a.role && (
                      <Badge variant="secondary" className="text-[10px] ml-auto shrink-0">
                        {a.role}
                      </Badge>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup>
                <CommandItem
                  onSelect={() => setCreateMode(true)}
                  className="text-emerald-700"
                >
                  <Plus className="h-4 w-4" />
                  New author…
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  )
}
