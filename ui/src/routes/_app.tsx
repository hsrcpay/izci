import * as React from "react"
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router"

import { AppSidebar } from "@/components/app-sidebar"
import { Failed } from "@/components/common"
import { SiteHeader } from "@/components/site-header"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { api, ApiError, onSessionEnd, type Me } from "@/lib/api"
import { SessionProvider } from "@/lib/session"
import { useLoad } from "@/lib/use-load"

export const Route = createFileRoute("/_app")({ component: Layout })

/** Every page behind the login. */
function Layout() {
  const navigate = useNavigate()
  const toLogin = React.useCallback(() => void navigate({ to: "/login", replace: true }), [navigate])
  const me = useLoad(async (signal) => {
    try {
      return await api<Me>("GET", "/api/v1/session", undefined, signal)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) toLogin()
      throw e
    }
  }, [])
  React.useEffect(() => {
    onSessionEnd.run = toLogin
    return () => void (onSessionEnd.run = () => {})
  }, [toLogin])

  if (!me.data) {
    return (
      <div className="p-6">
        {me.error && !me.loading ? <Failed title="The dashboard cannot start" error={me.error} retry={me.reload} /> : <Skeleton className="h-40 w-full" />}
      </div>
    )
  }
  return (
    <SessionProvider value={me.data}>
      <SidebarProvider style={{ "--header-height": "calc(var(--spacing) * 12)" } as React.CSSProperties}>
        <AppSidebar variant="inset" collapsible="icon" />
        <SidebarInset className="min-w-0">
          <SiteHeader />
          <div className="@container/main flex min-w-0 flex-1 flex-col gap-4 p-4 md:gap-6 md:py-6 lg:px-6">
            <Outlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </SessionProvider>
  )
}
