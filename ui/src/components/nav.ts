import { HardDriveIcon, KeyRoundIcon, ScrollTextIcon, UsersIcon, WaypointsIcon } from "lucide-react"

/** The pages of the dashboard. A page without a server behind it has no place here. */
export const NAV = [
  { label: "Explore", adminOnly: false, items: [{ to: "/logs", title: "Logs", icon: ScrollTextIcon }, { to: "/traces", title: "Traces", icon: WaypointsIcon }] },
  {
    label: "Administration",
    adminOnly: true,
    items: [
      { to: "/api-keys", title: "API keys", icon: KeyRoundIcon },
      { to: "/users", title: "Users", icon: UsersIcon },
      { to: "/storage", title: "Storage", icon: HardDriveIcon },
    ],
  },
] as const
