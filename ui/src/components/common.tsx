import * as React from "react"
import { BugIcon, CircleAlertIcon, CopyIcon, InfoIcon, TriangleAlertIcon } from "lucide-react"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export function Failed({ title, error, retry }: { title: string; error: string; retry?: () => void }) {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {error}
        {retry && <Button variant="outline" size="sm" onClick={retry}>Try again</Button>}
      </AlertDescription>
    </Alert>
  )
}

export type ConfirmState = { title: string; body: string; action: string; run: () => void } | null

export function Confirm({ state, onClose }: { state: ConfirmState; onClose: () => void }) {
  return (
    <AlertDialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{state?.title}</AlertDialogTitle>
          <AlertDialogDescription>{state?.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={state?.run}>{state?.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const LEVEL: Record<string, { icon: React.ComponentType; className: string }> = {
  fatal: { icon: CircleAlertIcon, className: "text-destructive" },
  error: { icon: CircleAlertIcon, className: "text-destructive" },
  warn: { icon: TriangleAlertIcon, className: "text-warning" },
  info: { icon: InfoIcon, className: "text-muted-foreground" },
  debug: { icon: BugIcon, className: "text-muted-foreground" },
}

export function LevelBadge({ level }: { level: string }) {
  const { icon: Icon, className } = LEVEL[level] ?? LEVEL.info
  return <Badge variant="outline" className={className}><Icon />{level || "none"}</Badge>
}

export async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`${what} copied`)
  } catch {
    // Also on a page without HTTPS, where the browser has no clipboard.
    toast.error("The browser blocked copying. Select the text and copy it.")
  }
}

export function CopyButton({ text, what }: { text: string; what: string }) {
  return (
    <Button variant="ghost" size="icon-xs" aria-label={`Copy ${what.toLowerCase()}`} onClick={() => copy(text, what)}>
      <CopyIcon />
    </Button>
  )
}
