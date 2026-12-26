import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { CopyIcon, KeyRoundIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { Confirm, copy, Failed, type ConfirmState } from "@/components/common"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, type ApiKey } from "@/lib/api"
import { dateTime } from "@/lib/format"
import { useLoad } from "@/lib/use-load"

export const Route = createFileRoute("/_app/api-keys")({ component: ApiKeysPage })

const SCOPES = [
  ["ingest", "Send logs"],
  ["query", "Read and search data"],
  ["admin", "Everything, including users and keys"],
] as const

function ApiKeysPage() {
  const keys = useLoad((signal) => api<{ keys: ApiKey[] }>("GET", "/api/v1/keys", undefined, signal), [])
  const [open, setOpen] = React.useState(false)
  const [confirm, setConfirm] = React.useState<ConfirmState>(null)
  const revoke = async (k: ApiKey) => {
    try {
      await api("DELETE", `/api/v1/keys/${encodeURIComponent(k.id)}`)
      toast.success(`${k.name} revoked`)
    } catch (e) {
      toast.error((e as Error).message)
    }
    keys.reload()
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Services use these keys to send and read data. Dashboard users log in with a password instead.</p>
        <Button onClick={() => setOpen(true)}><PlusIcon />Create key</Button>
      </div>
      {keys.error && <Failed title="The keys cannot be read" error={keys.error} retry={keys.reload} />}
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="pl-4">Name</TableHead>
              <TableHead>Key id</TableHead>
              <TableHead>Scopes</TableHead>
              <TableHead>Streams</TableHead>
              <TableHead>Created (UTC)</TableHead>
              <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.data?.keys.map((k) => (
              <TableRow key={k.id}>
                <TableCell className="pl-4 font-medium">{k.name}</TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">{k.id}</TableCell>
                <TableCell><div className="flex gap-1">{k.scopes.map((s) => <Badge key={s} variant="secondary">{s}</Badge>)}</div></TableCell>
                <TableCell className="text-muted-foreground">{k.streams.join(", ") || "All streams"}</TableCell>
                <TableCell className="text-muted-foreground">{dateTime(k.created)}</TableCell>
                <TableCell className="pr-4 text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    aria-label={`Revoke ${k.name}`}
                    onClick={() =>
                      setConfirm({
                        title: `Revoke ${k.name}?`,
                        body: "Anything that uses this key is refused from now on. You cannot undo this.",
                        action: "Revoke key",
                        run: () => void revoke(k),
                      })
                    }
                  >
                    Revoke
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {keys.data?.keys.length === 0 && (
              <TableRow><TableCell colSpan={6} className="h-24 text-center text-muted-foreground">No keys. Create one to start sending data.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">{open && <NewKey onMade={keys.reload} />}</DialogContent>
      </Dialog>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}

/** The form, and after it the key, which is shown once. */
function NewKey({ onMade }: { onMade: () => void }) {
  const [name, setName] = React.useState("")
  const [scopes, setScopes] = React.useState<string[]>(["ingest"])
  const [streams, setStreams] = React.useState("")
  const [error, setError] = React.useState("")
  const [token, setToken] = React.useState("")
  const admin = scopes.includes("admin")

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    try {
      const list = admin ? [] : streams.split(",").map((s) => s.trim()).filter(Boolean)
      const made = await api<{ token: string }>("POST", "/api/v1/keys", { name: name.trim(), scopes, streams: list })
      setToken(made.token)
      onMade()
    } catch (x) {
      setError((x as Error).message)
    }
  }

  if (token) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Key created</DialogTitle>
          <DialogDescription>Send it in the Authorization header as a bearer token.</DialogDescription>
        </DialogHeader>
        <Alert>
          <KeyRoundIcon />
          <AlertTitle>Copy the key now</AlertTitle>
          <AlertDescription>It is shown only once.</AlertDescription>
        </Alert>
        <InputGroup>
          <InputGroupInput readOnly aria-label="New API key" className="font-mono text-xs" value={token} onFocus={(e) => e.target.select()} />
          <InputGroupAddon align="inline-end">
            <InputGroupButton onClick={() => copy(token, "Key")}><CopyIcon />Copy</InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        <DialogFooter><DialogClose asChild><Button>Done</Button></DialogClose></DialogFooter>
      </>
    )
  }
  return (
    <form noValidate className="grid gap-6" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Create key</DialogTitle>
        <DialogDescription>Use one key per service, so you can revoke it alone.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="key-name">Name</FieldLabel>
          <Input id="key-name" value={name} placeholder="backend" onChange={(e) => setName(e.target.value)} />
        </Field>
        <FieldSet className="gap-3">
          <FieldLegend variant="label">Scopes</FieldLegend>
          {SCOPES.map(([s, help]) => (
            <Field key={s} orientation="horizontal">
              <Checkbox id={`scope-${s}`} checked={scopes.includes(s)} onCheckedChange={(on) => setScopes((old) => (on ? [...old, s] : old.filter((x) => x !== s)))} />
              <FieldContent>
                <FieldLabel htmlFor={`scope-${s}`}>{s}</FieldLabel>
                <FieldDescription>{help}</FieldDescription>
              </FieldContent>
            </Field>
          ))}
        </FieldSet>
        <Field data-disabled={admin}>
          <FieldLabel htmlFor="key-streams">Streams</FieldLabel>
          <Input id="key-streams" value={admin ? "" : streams} disabled={admin} placeholder="All streams" autoCapitalize="none" onChange={(e) => setStreams(e.target.value)} />
          <FieldDescription>{admin ? "An admin key is for all streams." : "Names separated by commas. Empty means all of them."}</FieldDescription>
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
        <Button type="submit">Create key</Button>
      </DialogFooter>
    </form>
  )
}
