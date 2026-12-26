import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router"

import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import css from "@/index.css?url"
import { THEME_SCRIPT } from "@/lib/theme"

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "izci" },
    ],
    links: [{ rel: "stylesheet", href: css }],
  }),
  shellComponent: Shell,
  component: () => <Outlet />,
  notFoundComponent: NotFound,
})

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster />
        <Scripts />
      </body>
    </html>
  )
}

function NotFound() {
  return (
    <Empty className="min-h-svh">
      <EmptyHeader><EmptyTitle>There is no such page</EmptyTitle></EmptyHeader>
      <EmptyContent><Button asChild><Link to="/logs">Go to the logs</Link></Button></EmptyContent>
    </Empty>
  )
}
