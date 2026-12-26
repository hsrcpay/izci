import * as React from "react"
import { createFileRoute } from "@tanstack/react-router"
import {
  BellOffIcon, CircleAlertIcon, CircleCheckIcon, ClockIcon, PauseIcon, PencilIcon, PlayIcon, PlusIcon, SendIcon, Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react"
import { toast } from "sonner"

import { AlertPreview } from "@/components/alert-preview"
import { Confirm, Failed, type ConfirmState } from "@/components/common"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  amount, condition, duration, MEASURES, type Channel, type Incident, type Rule, type RuleBody, type Source, type State,
} from "@/lib/alerts"
import { api, type Stream } from "@/lib/api"
import { dateTime } from "@/lib/format"
import type { Metric } from "@/lib/metrics"
import { filtersOf, term } from "@/lib/query"
import { useMe } from "@/lib/session"
import { useLoad } from "@/lib/use-load"

type Tab = "rules" | "history" | "channels"

export const Route = createFileRoute("/_app/alerts")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => ({ tab: s.tab === "history" || s.tab === "channels" ? s.tab : undefined }),
  component: AlertsPage,
})

/** How often the page asks again. */
const REFRESH_MS = 10_000

function StateBadge({ state }: { state: State }) {
  if (state === "firing") return <Badge variant="destructive"><CircleAlertIcon />Firing</Badge>
  if (state === "pending") return <Badge variant="outline" className="text-warning"><ClockIcon />Pending</Badge>
  if (state === "error") return <Badge variant="outline" className="text-destructive"><TriangleAlertIcon />Check failed</Badge>
  if (state === "paused") return <Badge variant="secondary"><PauseIcon />Paused</Badge>
  return <Badge variant="outline"><CircleCheckIcon className="text-success" />{state === "resolved" ? "Resolved" : "Normal"}</Badge>
}

const ORDER: Record<State, number> = { firing: 0, error: 1, pending: 2, resolved: 3, normal: 4, paused: 5 }
const severity = (s: string) => (s === "critical" ? "Critical" : "Warning")

/** The server's answer as a rule to send back. */
const bodyOf = (r: Rule): RuleBody => ({
  name: r.name, source: r.source, stream: r.stream, filters: r.filters, measure: r.measure, field: r.field, metric: r.metric,
  op: r.op, threshold: r.threshold, windowSeconds: r.windowSeconds, forSeconds: r.forSeconds, severity: r.severity,
  channels: r.channels, enabled: r.enabled,
})

async function attempt(work: () => Promise<unknown>, done: string): Promise<boolean> {
  try {
    await work()
    toast.success(done)
    return true
  } catch (e) {
    toast.error((e as Error).message)
    return false
  }
}

function AlertsPage() {
  const admin = useMe().role === "admin"
  const tab = Route.useSearch().tab ?? "rules"
  const navigate = Route.useNavigate()
  const rules = useLoad((signal) => api<{ rules: Rule[]; intervalSeconds: number }>("GET", "/api/v1/alerts/rules", undefined, signal), [])
  const history = useLoad((signal) => api<{ incidents: Incident[] }>("GET", "/api/v1/alerts/history", undefined, signal), [])
  const channels = useLoad((signal) => api<{ channels: Channel[] }>("GET", "/api/v1/alerts/channels", undefined, signal), [])
  const reload = () => {
    rules.reload()
    history.reload()
    channels.reload()
  }
  React.useEffect(() => {
    const t = setInterval(() => {
      rules.reload()
      history.reload()
    }, REFRESH_MS)
    return () => clearInterval(t)
  }, [])

  const [editing, setEditing] = React.useState<Rule | "new" | null>(null)
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [adding, setAdding] = React.useState(false)
  const [confirm, setConfirm] = React.useState<ConfirmState>(null)

  const error = rules.error ?? history.error ?? channels.error
  if (!rules.data || !history.data || !channels.data) {
    return error ? <Failed title="The alerts cannot be read" error={error} retry={reload} /> : <Skeleton className="h-64 w-full" />
  }
  const rows = [...rules.data.rules].sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name))
  const open = rows.find((r) => r.id === openId)
  const incidents = history.data.incidents
  const list = channels.data.channels
  const named = (ids: string[]) => ids.map((id) => list.find((c) => c.id === id)?.name ?? id).join(", ") || "Nobody"

  return (
    <>
      {rules.data.intervalSeconds === 0 && (
        <Alert>
          <TriangleAlertIcon />
          <AlertTitle>Alerts are not checked</AlertTitle>
          <AlertDescription>This server runs with --alert-interval 0.</AlertDescription>
        </Alert>
      )}
      <Tabs value={tab} onValueChange={(v) => void navigate({ search: { tab: v === "rules" ? undefined : (v as Tab) }, replace: true })} className="gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="rules">Rules</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="channels">Channels</TabsTrigger>
          </TabsList>
          {admin && (tab === "channels"
            ? <Button onClick={() => setAdding(true)}><PlusIcon />New channel</Button>
            : <Button onClick={() => setEditing("new")}><PlusIcon />New alert</Button>)}
        </div>

        <TabsContent value="rules">
          {rows.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><BellOffIcon /></EmptyMedia>
                <EmptyTitle>No alerts yet</EmptyTitle>
                <EmptyDescription>Create one to be told when logs, traces or metrics cross a threshold.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader className="bg-muted">
                  <TableRow>
                    <TableHead className="w-32 pl-4">State</TableHead>
                    <TableHead>Alert</TableHead>
                    <TableHead className="hidden @3xl/main:table-cell">Stream</TableHead>
                    <TableHead>Severity</TableHead>
                    <TableHead className="text-right">Now</TableHead>
                    <TableHead className="hidden pr-4 @4xl/main:table-cell">Notifies</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => setOpenId(r.id)}>
                      <TableCell className="pl-4"><StateBadge state={r.state} /></TableCell>
                      <TableCell className="whitespace-normal">
                        <button className="rounded-sm text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                          <span className="block font-medium">{r.name}</span>
                          <span className="block text-xs text-muted-foreground">{condition(r)}</span>
                        </button>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground @3xl/main:table-cell">{r.stream}</TableCell>
                      <TableCell>{severity(r.severity)}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.value === undefined || r.value === null ? "-" : amount(r.value, r)}</TableCell>
                      <TableCell className="hidden pr-4 text-muted-foreground @4xl/main:table-cell">{named(r.channels)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="history">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead className="pl-4">Alert</TableHead>
                  <TableHead>Started (UTC)</TableHead>
                  <TableHead>Lasted</TableHead>
                  <TableHead className="pr-4 text-right">Peak</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {incidents.map((i) => {
                  const rule = rows.find((r) => r.id === i.rule)
                  const lasted = duration(((i.endedAt ? Date.parse(i.endedAt) : Date.now()) - Date.parse(i.startedAt)) / 1000)
                  return (
                    <TableRow key={i.id}>
                      <TableCell className="pl-4 whitespace-normal">
                        <span className="block font-medium">{i.name}</span>
                        {i.notifyError && <span className="block text-xs text-destructive">Not delivered: {i.notifyError}</span>}
                      </TableCell>
                      <TableCell className="tabular-nums">{dateTime(i.startedAt)}</TableCell>
                      <TableCell className="tabular-nums">
                        {i.endedAt ? lasted : <span className="inline-flex items-center gap-2">{lasted} <StateBadge state="firing" /></span>}
                      </TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">{rule ? amount(i.peak, rule) : i.peak}</TableCell>
                    </TableRow>
                  )
                })}
                {incidents.length === 0 && (
                  <TableRow><TableCell colSpan={4} className="h-24 text-center text-muted-foreground">Nothing has fired.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="channels">
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead className="pl-4">Name</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="pl-4 font-medium">{c.name}</TableCell>
                    <TableCell>{c.kind === "slack" ? "Slack" : "Webhook"}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{c.url}</TableCell>
                    <TableCell className="pr-4 text-right">
                      {admin && (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => void attempt(() => api("POST", `/api/v1/alerts/channels/${c.id}/test`), `Test sent to ${c.name}`)}>
                            <SendIcon />Test
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive"
                            aria-label={`Delete ${c.name}`}
                            onClick={() =>
                              setConfirm({
                                title: `Delete ${c.name}?`,
                                body: "Alerts that notify it stop doing so.",
                                action: "Delete channel",
                                run: () => void attempt(() => api("DELETE", `/api/v1/alerts/channels/${c.id}`), `${c.name} deleted`).then(reload),
                              })
                            }
                          >
                            <Trash2Icon />Delete
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {list.length === 0 && (
                  <TableRow><TableCell colSpan={4} className="h-24 text-center text-muted-foreground">No channels. Add a webhook or Slack to be notified.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
          {editing && (
            <RuleForm
              rule={editing === "new" ? undefined : editing}
              channels={list}
              onSaved={() => {
                setEditing(null)
                reload()
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent onOpenAutoFocus={(e) => e.preventDefault()} className="w-full gap-0 overflow-y-auto sm:max-w-lg">
          {open && (
            <>
              <SheetHeader className="pr-12">
                <div className="mb-1"><StateBadge state={open.state} /></div>
                <SheetTitle>{open.name}</SheetTitle>
                <SheetDescription>{condition(open)}</SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-6 px-4">
                {open.state === "pending" && (
                  <p className="text-sm">The condition has held since {dateTime(open.since)} UTC. The alert fires after {duration(open.forSeconds)}.</p>
                )}
                {open.error && (
                  <Alert variant="destructive">
                    <TriangleAlertIcon />
                    <AlertTitle>The last check failed</AlertTitle>
                    <AlertDescription>{open.error}</AlertDescription>
                  </Alert>
                )}
                <AlertPreview rule={bodyOf(open)} />
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Stream</dt><dd>{open.stream}</dd>
                  <dt className="text-muted-foreground">Filter</dt>
                  <dd className="break-all">{open.filters.map((f) => term(f.field, String(f.value ?? ""))).join(" ") || "None"}</dd>
                  <dt className="text-muted-foreground">Severity</dt><dd>{severity(open.severity)}</dd>
                  <dt className="text-muted-foreground">Notifies</dt><dd>{named(open.channels)}</dd>
                  <dt className="text-muted-foreground">Last check</dt><dd>{open.checkedAt ? `${dateTime(open.checkedAt)} UTC` : "Not on this server yet"}</dd>
                </dl>
              </div>
              {admin && (
                <SheetFooter className="flex-row flex-wrap justify-end">
                  <Button
                    variant="outline"
                    className="mr-auto text-destructive"
                    onClick={() =>
                      setConfirm({
                        title: `Delete ${open.name}?`,
                        body: "It is no longer checked and notifies nobody. Its history is deleted too.",
                        action: "Delete alert",
                        run: () =>
                          void attempt(() => api("DELETE", `/api/v1/alerts/rules/${open.id}`), `${open.name} deleted`).then(() => {
                            setOpenId(null)
                            reload()
                          }),
                      })
                    }
                  >
                    <Trash2Icon />Delete
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setEditing(open)
                      setOpenId(null)
                    }}
                  >
                    <PencilIcon />Edit
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() =>
                      void attempt(
                        () => api("PUT", `/api/v1/alerts/rules/${open.id}`, { ...bodyOf(open), enabled: !open.enabled }),
                        `${open.name} ${open.enabled ? "paused" : "resumed"}`,
                      ).then(reload)
                    }
                  >
                    {open.enabled ? <><PauseIcon />Pause</> : <><PlayIcon />Resume</>}
                  </Button>
                </SheetFooter>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          {adding && (
            <ChannelForm
              onSaved={() => {
                setAdding(false)
                reload()
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}

function Picker({ id, value, onChange, options }: { id: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}</SelectContent>
    </Select>
  )
}

const WINDOWS = [60, 300, 900, 1800, 3600, 21_600, 86_400]
const WAITS = [0, 60, 300, 900, 1800, 3600]

/** The choices of a number of seconds, with the one a rule has already even when it is not among them. */
const seconds = (all: number[], has: number): [string, string][] =>
  [...new Set([...all, has])].sort((a, b) => a - b).map((n) => [String(n), n ? duration(n) : "At once"])

const NEW: RuleBody = {
  name: "", source: "logs", stream: "logs", filters: [], measure: "count", field: "", metric: "", op: "above", threshold: 0,
  windowSeconds: 300, forSeconds: 0, severity: "warning", channels: [], enabled: true,
}

function RuleForm({ rule, channels, onSaved }: { rule?: Rule; channels: Channel[]; onSaved: () => void }) {
  const [draft, setDraft] = React.useState<RuleBody>(rule ? bodyOf(rule) : NEW)
  const [threshold, setThreshold] = React.useState(rule ? String(rule.threshold) : "")
  // Filters the text cannot say, made with the API, stay as they are while the text is not touched.
  const [typed, setTyped] = React.useState<string>((rule?.filters ?? []).map((f) => term(f.field, String(f.value ?? ""))).join(" "))
  const [touched, setTouched] = React.useState(false)
  const [error, setError] = React.useState("")
  const set = (p: Partial<RuleBody>) => setDraft((d) => ({ ...d, ...p }))

  const streams = useLoad((signal) => api<{ streams: Stream[] }>("GET", "/api/v1/streams", undefined, signal), [])
  const names = [...new Set([...(streams.data?.streams.map((s) => s.name) ?? []), draft.stream])].sort()
  const metrics = useLoad(
    async (signal) => {
      if (draft.source !== "metrics") return { metrics: [] as Metric[] }
      return api<{ metrics: Metric[] }>("GET", `/api/v1/metrics?${new URLSearchParams({ stream: draft.stream })}`, undefined, signal)
    },
    [draft.source, draft.stream],
  )
  const metricNames = [...new Set([...(metrics.data?.metrics.map((m) => m.name) ?? []), draft.metric].filter(Boolean))]

  const needsLimit = draft.op !== "no_data"
  const limit = threshold.trim() === "" ? NaN : Number(threshold)
  const filters = rule && !touched ? rule.filters : filtersOf(typed, [])
  const body: RuleBody = { ...draft, filters, threshold: needsLimit ? limit : 0 }
  const complete =
    (!needsLimit || Number.isFinite(limit)) &&
    (draft.source !== "metrics" || !!draft.metric) &&
    (draft.source !== "logs" || draft.measure === "count" || !!draft.field)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    if (!draft.name.trim()) return setError("Give the alert a name.")
    if (needsLimit && !Number.isFinite(limit)) return setError("Enter a number as the threshold.")
    try {
      await api(rule ? "PUT" : "POST", rule ? `/api/v1/alerts/rules/${rule.id}` : "/api/v1/alerts/rules", body)
      toast.success(`${draft.name.trim()} saved`)
      onSaved()
    } catch (x) {
      setError((x as Error).message)
    }
  }

  const source = (v: string) => {
    const next = v as Source
    set({ source: next, stream: next, measure: next === "metrics" ? "" : "count", field: "", metric: "" })
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>{rule ? "Edit alert" : "New alert"}</SheetTitle>
        <SheetDescription>{rule ? "Saving starts the alert again from normal." : "The chart shows what the condition would have seen."}</SheetDescription>
      </SheetHeader>
      <form id="rule-form" noValidate className="px-4" onSubmit={submit}>
        <FieldGroup className="gap-5">
          <Field>
            <FieldLabel htmlFor="rule-name">Name</FieldLabel>
            <Input id="rule-name" value={draft.name} placeholder="Errors in the API" onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field>
              <FieldLabel htmlFor="rule-source">Data</FieldLabel>
              <Picker id="rule-source" value={draft.source} onChange={source} options={[["logs", "Logs"], ["traces", "Traces"], ["metrics", "Metrics"]]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="rule-stream">Stream</FieldLabel>
              <Picker id="rule-stream" value={draft.stream} onChange={(v) => set({ stream: v, metric: "" })} options={names.map((n) => [n, n])} />
            </Field>
          </div>
          {draft.source === "metrics" ? (
            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel htmlFor="rule-metric">Metric</FieldLabel>
                <Picker id="rule-metric" value={draft.metric} onChange={(v) => set({ metric: v, measure: "" })} options={metricNames.map((n) => [n, n])} />
                {metrics.data && metricNames.length === 0 && <FieldDescription>No metrics in the last 24 hours.</FieldDescription>}
              </Field>
              <Field>
                <FieldLabel htmlFor="rule-measure">Aggregation</FieldLabel>
                <Picker
                  id="rule-measure"
                  value={draft.measure || "default"}
                  onChange={(v) => set({ measure: v === "default" ? "" : v })}
                  options={["default", "avg", "min", "max", "sum", "count", "increase", "rate", "p50", "p95", "p99"].map((a) => [a, a === "default" ? "Default" : a])}
                />
              </Field>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <Field className={draft.source === "logs" && draft.measure !== "count" ? "" : "col-span-2"}>
                <FieldLabel htmlFor="rule-measure">Measure</FieldLabel>
                <Picker id="rule-measure" value={draft.measure} onChange={(v) => set({ measure: v, field: v === "count" ? "" : draft.field })} options={MEASURES[draft.source]} />
              </Field>
              {draft.source === "logs" && draft.measure !== "count" && (
                <Field>
                  <FieldLabel htmlFor="rule-field">Field</FieldLabel>
                  <Input id="rule-field" value={draft.field} placeholder="duration_ms" autoCapitalize="none" spellCheck={false} onChange={(e) => set({ field: e.target.value.trim() })} />
                </Field>
              )}
            </div>
          )}
          <Field>
            <FieldLabel htmlFor="rule-filter">Filter</FieldLabel>
            <Input
              id="rule-filter"
              value={typed}
              placeholder="level:error service:api"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setTyped(e.target.value)
                setTouched(true)
              }}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field className={needsLimit ? "" : "col-span-2"}>
              <FieldLabel htmlFor="rule-op">Fires when</FieldLabel>
              <Picker id="rule-op" value={draft.op} onChange={(v) => set({ op: v as RuleBody["op"] })} options={[["above", "Above"], ["below", "Below"], ["no_data", "No data arrives"]]} />
            </Field>
            {needsLimit && (
              <Field>
                <FieldLabel htmlFor="rule-threshold">Threshold</FieldLabel>
                <Input id="rule-threshold" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="rule-window">Over the last</FieldLabel>
              <Picker id="rule-window" value={String(draft.windowSeconds)} onChange={(v) => set({ windowSeconds: Number(v) })} options={seconds(WINDOWS, draft.windowSeconds)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="rule-for">Holding for</FieldLabel>
              <Picker id="rule-for" value={String(draft.forSeconds)} onChange={(v) => set({ forSeconds: Number(v) })} options={seconds(WAITS, draft.forSeconds)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="rule-severity">Severity</FieldLabel>
              <Picker id="rule-severity" value={draft.severity} onChange={(v) => set({ severity: v as RuleBody["severity"] })} options={[["warning", "Warning"], ["critical", "Critical"]]} />
            </Field>
          </div>
          <FieldSet className="gap-3">
            <FieldLegend variant="label">Notify</FieldLegend>
            {channels.length === 0 && <FieldDescription>There are no channels yet. The alert shows here only.</FieldDescription>}
            {channels.map((c) => (
              <Field key={c.id} orientation="horizontal">
                <Checkbox
                  id={`to-${c.id}`}
                  checked={draft.channels.includes(c.id)}
                  onCheckedChange={(on) => set({ channels: on ? [...draft.channels, c.id] : draft.channels.filter((x) => x !== c.id) })}
                />
                <FieldLabel htmlFor={`to-${c.id}`}>{c.name}</FieldLabel>
              </Field>
            ))}
          </FieldSet>
          {complete && <AlertPreview rule={body} />}
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
      <SheetFooter className="flex-row justify-end">
        <SheetClose asChild><Button variant="outline">Cancel</Button></SheetClose>
        <Button type="submit" form="rule-form">{rule ? "Save" : "Create alert"}</Button>
      </SheetFooter>
    </>
  )
}

function ChannelForm({ onSaved }: { onSaved: () => void }) {
  const [name, setName] = React.useState("")
  const [kind, setKind] = React.useState("slack")
  const [url, setUrl] = React.useState("")
  const [error, setError] = React.useState("")

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    try {
      await api("POST", "/api/v1/alerts/channels", { name: name.trim(), kind, url: url.trim() })
      toast.success(`${name.trim()} added`)
      onSaved()
    } catch (x) {
      setError((x as Error).message)
    }
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>New channel</DialogTitle>
        <DialogDescription>The address is kept as a secret: only its host is shown afterwards.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="channel-name">Name</FieldLabel>
          <Input id="channel-name" value={name} placeholder="on-call" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="channel-kind">Kind</FieldLabel>
          <Picker id="channel-kind" value={kind} onChange={setKind} options={[["slack", "Slack incoming webhook"], ["webhook", "Webhook (JSON)"]]} />
        </Field>
        <Field>
          <FieldLabel htmlFor="channel-url">Address</FieldLabel>
          <Input id="channel-url" type="url" value={url} autoCapitalize="none" spellCheck={false} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
        <Button type="submit">Add channel</Button>
      </DialogFooter>
    </form>
  )
}
