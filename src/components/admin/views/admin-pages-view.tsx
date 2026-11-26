"use client"

import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"
import { usePages } from "@/lib/use-data"
import { api } from "@/lib/api"
import { AdminShell } from "@/components/admin/admin-shell"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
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
import { Plus, Pencil, Trash2, Search, ExternalLink, FileText } from "lucide-react"
import { toast } from "sonner"
import type { Page } from "@/lib/types"

export function AdminPagesView() {
  const navigate = useAppStore((s) => s.navigate)
  const [search, setSearch] = useState("")
  const [debouncedQ, setDebouncedQ] = useState("")
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  const { data, loading, refetch } = usePages({ all: true })
  const allPages = data ?? []
  const filtered = debouncedQ
    ? allPages.filter(
        (p) =>
          p.title.toLowerCase().includes(debouncedQ.toLowerCase()) ||
          p.slug.toLowerCase().includes(debouncedQ.toLowerCase()),
      )
    : allPages

  const [deleteId, setDeleteId] = useState<string | null>(null)

  function openCreate() {
    navigate("admin-page-edit", "new")
  }
  function openEdit(p: Page) {
    navigate("admin-page-edit", p.id)
  }

  async function handleDelete(id: string) {
    try {
      await api.pages.remove(id)
      toast.success("Page deleted")
      refetch()
    } catch (e) {
      toast.error("Failed to delete", { description: String(e) })
    }
    setDeleteId(null)
  }

  // Toggle showInNav inline — no need to open the editor for this.
  async function toggleNav(p: Page) {
    try {
      await api.pages.update(p.id, { showInNav: !p.showInNav })
      refetch()
    } catch (e) {
      toast.error("Failed to update", { description: String(e) })
    }
  }

  // Toggle published inline.
  async function togglePublished(p: Page) {
    try {
      await api.pages.update(p.id, { published: !p.published })
      refetch()
    } catch (e) {
      toast.error("Failed to update", { description: String(e) })
    }
  }

  return (
    <AdminShell
      title="Custom Pages"
      count={allPages.length}
      actionLabel="+ New Page"
      onAction={openCreate}
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search pages by title or slug..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="max-h-[60vh] overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border">
            <Table>
              <TableHeader className="sticky top-0 bg-card z-10">
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead className="hidden sm:table-cell">URL</TableHead>
                  <TableHead className="text-center">In Nav</TableHead>
                  <TableHead className="text-center">Published</TableHead>
                  <TableHead className="hidden sm:table-cell">Updated</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filtered.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center text-muted-foreground py-8"
                    >
                      <FileText className="mx-auto h-8 w-8 mb-2 opacity-40" />
                      No custom pages yet. Click <strong>+ New Page</strong> to
                      create one (e.g. /about, /privacy, /advertise).
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate max-w-[200px]">{p.title}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <code className="font-mono text-xs text-muted-foreground">
                          /{p.slug}
                        </code>
                      </TableCell>
                      <TableCell className="text-center">
                        <Switch
                          checked={p.showInNav}
                          onCheckedChange={() => toggleNav(p)}
                          aria-label="Toggle nav visibility"
                        />
                      </TableCell>
                      <TableCell className="text-center">
                        <button onClick={() => togglePublished(p)}>
                          {p.published ? (
                            <Badge className="bg-emerald-600 text-white">Live</Badge>
                          ) : (
                            <Badge variant="outline">Draft</Badge>
                          )}
                        </button>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell text-xs text-muted-foreground">
                        {new Date(p.updatedAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {p.published && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="View on site"
                            onClick={() => window.open(`/${p.slug}`, "_blank")}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => openEdit(p)}
                          aria-label="Edit page"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setDeleteId(p.id)}
                          className="text-destructive"
                          aria-label="Delete page"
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

      <AlertDialog
        open={!!deleteId}
        onOpenChange={(o) => !o && setDeleteId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this page?</AlertDialogTitle>
            <AlertDialogDescription>
              The page will be permanently removed. The URL /slug will return a
              404 unless another page or league uses the same slug.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteId && handleDelete(deleteId)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  )
}
