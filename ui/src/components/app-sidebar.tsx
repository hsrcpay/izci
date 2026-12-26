import * as React from "react"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import { ActivityIcon, ChevronsUpDownIcon, KeyRoundIcon, LogOutIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import { toast } from "sonner"

import { NAV } from "@/components/nav"
import { PasswordDialog } from "@/components/password-dialog"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from "@/components/ui/sidebar"
import { api } from "@/lib/api"
import { useMe } from "@/lib/session"
import { setTheme } from "@/lib/theme"

export function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const me = useMe()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const { isMobile, setOpenMobile } = useSidebar()
  const [password, setPassword] = React.useState(false)
  const logOut = async () => {
    try {
      await api("DELETE", "/api/v1/session")
      await navigate({ to: "/login" })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <Sidebar {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/logs" onClick={() => setOpenMobile(false)}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <ActivityIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">izci</span>
                <span className="truncate text-xs text-muted-foreground">Observability</span>
              </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {NAV.filter((group) => !group.adminOnly || me.role === "admin").map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton asChild tooltip={item.title} isActive={path === item.to || path.startsWith(`${item.to}/`)}>
                      <Link to={item.to} onClick={() => setOpenMobile(false)}>
                        <item.icon />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                >
                  <Avatar className="size-8 rounded-lg">
                    <AvatarFallback className="rounded-lg">{me.username.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{me.username}</span>
                    <span className="truncate text-xs text-muted-foreground">{me.role === "admin" ? "Admin" : "Viewer"}</span>
                  </div>
                  <ChevronsUpDownIcon className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
                side={isMobile ? "bottom" : "right"}
                align="end"
                sideOffset={4}
              >
                <DropdownMenuLabel>Theme</DropdownMenuLabel>
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => setTheme("light")}><SunIcon />Light</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTheme("dark")}><MoonIcon />Dark</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTheme("system")}><MonitorIcon />System</DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                {!me.fromSettings && <DropdownMenuItem onSelect={() => setPassword(true)}><KeyRoundIcon />Change password</DropdownMenuItem>}
                <DropdownMenuItem onSelect={logOut}><LogOutIcon />Log out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
      <PasswordDialog open={password} onClose={() => setPassword(false)} />
    </Sidebar>
  )
}
