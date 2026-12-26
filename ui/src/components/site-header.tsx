import * as React from "react"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { SearchIcon } from "lucide-react"

import { NAV } from "@/components/nav"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { useMe } from "@/lib/session"

export function SiteHeader() {
  const me = useMe()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const [open, setOpen] = React.useState(false)
  const pages = NAV.filter((g) => !g.adminOnly || me.role === "admin").flatMap((g) => [...g.items])

  // A page below one of these, such as a trace, has its own heading.
  const page = pages.find((p) => path === p.to || path.startsWith(`${p.to}/`))

  React.useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    document.addEventListener("keydown", on)
    return () => document.removeEventListener("keydown", on)
  }, [])

  return (
    <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b px-4 lg:px-6">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mx-2 data-[orientation=vertical]:h-4" />
      <Breadcrumb className="min-w-0">
        <BreadcrumbList className="flex-nowrap">
          <BreadcrumbItem>
            {page && path === page.to ? <h1><BreadcrumbPage>{page.title}</BreadcrumbPage></h1> : <BreadcrumbPage>{page?.title}</BreadcrumbPage>}
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <Button variant="outline" size="sm" className="ml-auto text-muted-foreground" onClick={() => setOpen(true)} aria-label="Go to a page">
        <SearchIcon />
        <span className="hidden sm:inline">Search</span>
        <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Go to a page">
        <CommandInput placeholder="Go to a page" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Pages">
            {pages.map((p) => (
              <CommandItem
                key={p.to}
                onSelect={() => {
                  setOpen(false)
                  void navigate({ to: p.to })
                }}
              >
                <p.icon />
                {p.title}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </header>
  )
}
