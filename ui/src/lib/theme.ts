import * as React from "react"

/** Runs in the head before anything is drawn, so that a dark page does not flash white. */
export const THEME_SCRIPT = `{
  const mq = matchMedia("(prefers-color-scheme: dark)")
  const apply = () => {
    let saved = null
    try { saved = localStorage.getItem("izci-theme") } catch {}
    const dark = (saved || (mq.matches ? "dark" : "light")) === "dark"
    document.documentElement.classList.toggle("dark", dark)
    document.documentElement.style.colorScheme = dark ? "dark" : "light"
    dispatchEvent(new Event("izci-theme"))
  }
  apply()
  window.applyTheme = apply
  mq.addEventListener("change", apply)
}`

declare global {
  interface Window {
    applyTheme?: () => void
  }
}

const read = () => (document.documentElement.classList.contains("dark") ? "dark" : "light")

export function setTheme(theme: "light" | "dark" | "system") {
  if (theme === "system") localStorage.removeItem("izci-theme")
  else localStorage.setItem("izci-theme", theme)
  window.applyTheme?.()
}

export function useTheme(): { theme: "light" | "dark" } {
  const theme = React.useSyncExternalStore(
    (change) => {
      window.addEventListener("izci-theme", change)
      return () => window.removeEventListener("izci-theme", change)
    },
    read,
    () => "light" as const,
  )
  return { theme }
}
