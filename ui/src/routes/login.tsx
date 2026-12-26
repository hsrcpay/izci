import * as React from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { ActivityIcon } from "lucide-react"

import { PasswordInput } from "@/components/password-input"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"

export const Route = createFileRoute("/login")({ component: LoginPage })

/** shadcn login-03 block, reduced to username and password. */
function LoginPage() {
  const navigate = useNavigate()
  const [username, setUsername] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [tried, setTried] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const noUser = tried && !username.trim()
  const noPass = tried && !password

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setTried(true)
    setError("")
    if (!username.trim() || !password) return
    setBusy(true)
    try {
      await api("POST", "/api/v1/session", { username: username.trim(), password })
      await navigate({ to: "/logs" })
    } catch (x) {
      setError((x as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex items-center gap-2 self-center font-medium">
          <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ActivityIcon className="size-4" />
          </div>
          izci
        </div>
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl"><h1>Log in</h1></CardTitle>
            <CardDescription>Use your dashboard username and password</CardDescription>
          </CardHeader>
          <CardContent>
            <form noValidate onSubmit={submit}>
              <FieldGroup>
                <Field data-invalid={noUser}>
                  <FieldLabel htmlFor="username">Username</FieldLabel>
                  <Input
                    id="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={username}
                    aria-invalid={noUser}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                  {noUser && <FieldError>Enter your username.</FieldError>}
                </Field>
                <Field data-invalid={noPass}>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <PasswordInput
                    id="password"
                    autoComplete="current-password"
                    value={password}
                    aria-invalid={noPass}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  {noPass && <FieldError>Enter your password.</FieldError>}
                </Field>
                <Field>
                  {error && <FieldError>{error}</FieldError>}
                  <Button type="submit" disabled={busy}>{busy ? "Logging in" : "Log in"}</Button>
                  <FieldDescription className="text-center text-balance">Forgot your password? Ask an admin to reset it.</FieldDescription>
                </Field>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
