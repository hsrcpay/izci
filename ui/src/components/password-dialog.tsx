import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"

import { PasswordInput } from "@/components/password-input"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { api } from "@/lib/api"

/** One's own password. The server ends every session then, so the next step is the login. */
export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const [current, setCurrent] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [error, setError] = React.useState("")
  React.useEffect(() => {
    setCurrent("")
    setPassword("")
    setError("")
  }, [open])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api("PUT", "/api/v1/session/password", { current, password })
      toast.success("Password changed. Log in with the new one.")
      await navigate({ to: "/login" })
    } catch (x) {
      setError((x as Error).message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate className="grid gap-6" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>You are logged out everywhere and log in again.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="current-password">Current password</FieldLabel>
              <PasswordInput id="current-password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-password">New password</FieldLabel>
              <PasswordInput id="new-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <FieldDescription>At least 12 characters.</FieldDescription>
            </Field>
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit">Change password</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
