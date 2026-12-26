import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import { EllipsisIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { Confirm, Failed, type ConfirmState } from "@/components/common"
import { PasswordInput } from "@/components/password-input"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, type User } from "@/lib/api"
import { dateTime } from "@/lib/format"
import { useMe } from "@/lib/session"
import { useLoad } from "@/lib/use-load"

export const Route = createFileRoute("/_app/users")({ component: UsersPage })

const ROLES = { admin: "Everything, including users and API keys", viewer: "Reads data only" }
type Role = keyof typeof ROLES

function RoleSelect({ value, onChange, disabled, ...props }: { value: Role; onChange: (r: Role) => void; disabled?: boolean } & Omit<React.ComponentProps<typeof SelectTrigger>, "onChange" | "value">) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Role)} disabled={disabled}>
      <SelectTrigger {...props}><SelectValue /></SelectTrigger>
      <SelectContent>{Object.keys(ROLES).map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
    </Select>
  )
}

function UsersPage() {
  const me = useMe()
  const users = useLoad((signal) => api<{ users: User[] }>("GET", "/api/v1/users", undefined, signal), [])
  const [adding, setAdding] = React.useState(false)
  const [reset, setReset] = React.useState<string | null>(null)
  const [confirm, setConfirm] = React.useState<ConfirmState>(null)

  const act = async (done: string, method: string, name: string, body?: unknown) => {
    try {
      await api(method, `/api/v1/users/${encodeURIComponent(name)}`, body)
      toast.success(done)
    } catch (e) {
      toast.error((e as Error).message)
    }
    users.reload()
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">People who can log in to this dashboard.</p>
        <Button onClick={() => setAdding(true)}><PlusIcon />Add user</Button>
      </div>
      {users.error && <Failed title="The users cannot be read" error={users.error} retry={users.reload} />}
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="pl-4">Username</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Last login (UTC)</TableHead>
              <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.data?.users.map((u) => {
              const self = u.username === me.username
              return (
                <TableRow key={u.username}>
                  <TableCell className="pl-4">
                    <div className="flex items-center gap-3">
                      <Avatar><AvatarFallback>{u.username.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
                      <span className="font-medium">{u.username}</span>
                      {self && <Badge variant="outline">You</Badge>}
                      {u.fromSettings && <Badge variant="secondary">From the server settings</Badge>}
                      {!u.enabled && <Badge variant="secondary">Disabled</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <RoleSelect
                      size="sm"
                      className="w-28"
                      aria-label={`Role of ${u.username}`}
                      value={u.role}
                      disabled={self || u.fromSettings}
                      onChange={(role) => void act(`${u.username} is now ${role}`, "PATCH", u.username, { role })}
                    />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{u.fromSettings ? "" : dateTime(u.lastLogin)}</TableCell>
                  <TableCell className="pr-4 text-right">
                    {!self && !u.fromSettings && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.username}`}><EllipsisIcon /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setReset(u.username)}>Set a new password</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void act(`${u.username} ${u.enabled ? "disabled" : "enabled"}`, "PATCH", u.username, { enabled: String(!u.enabled) })}>
                            {u.enabled ? "Disable" : "Enable"}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() =>
                              setConfirm({
                                title: `Delete ${u.username}?`,
                                body: "They are logged out and can no longer log in.",
                                action: "Delete user",
                                run: () => void act(`${u.username} deleted`, "DELETE", u.username),
                              })
                            }
                          >
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {Object.entries(ROLES).map(([r, help]) => (
          <React.Fragment key={r}><dt className="font-medium">{r}</dt><dd className="text-muted-foreground">{help}</dd></React.Fragment>
        ))}
      </dl>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          {adding && <NewUser onDone={() => { setAdding(false); users.reload() }} />}
        </DialogContent>
      </Dialog>
      <Dialog open={reset !== null} onOpenChange={(o) => !o && setReset(null)}>
        <DialogContent className="sm:max-w-md">
          {reset !== null && <Reset name={reset} onDone={() => setReset(null)} />}
        </DialogContent>
      </Dialog>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}

function NewUser({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [role, setRole] = React.useState<Role>("viewer")
  const [error, setError] = React.useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    try {
      await api("POST", "/api/v1/users", { username: username.trim(), password, role })
      toast.success(`${username.trim()} added`)
      onDone()
    } catch (x) {
      setError((x as Error).message)
    }
  }
  return (
    <form noValidate className="grid gap-6" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Add user</DialogTitle>
        <DialogDescription>Give them the username and password yourself. No email is sent.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="user-name">Username</FieldLabel>
          <Input id="user-name" autoComplete="off" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="user-password">Password</FieldLabel>
          <PasswordInput id="user-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <FieldDescription>At least 12 characters.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="user-role">Role</FieldLabel>
          <RoleSelect id="user-role" className="w-full" value={role} onChange={setRole} />
          <FieldDescription>{ROLES[role]}</FieldDescription>
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
        <Button type="submit">Add user</Button>
      </DialogFooter>
    </form>
  )
}

function Reset({ name, onDone }: { name: string; onDone: () => void }) {
  const [password, setPassword] = React.useState("")
  const [error, setError] = React.useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    try {
      await api("PATCH", `/api/v1/users/${encodeURIComponent(name)}`, { password })
      toast.success(`${name} has a new password`)
      onDone()
    } catch (x) {
      setError((x as Error).message)
    }
  }
  return (
    <form noValidate className="grid gap-6" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>New password for {name}</DialogTitle>
        <DialogDescription>They are logged out. Give them the password yourself.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="reset-password">Password</FieldLabel>
          <PasswordInput id="reset-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <FieldDescription>At least 12 characters.</FieldDescription>
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
        <Button type="submit">Set password</Button>
      </DialogFooter>
    </form>
  )
}
