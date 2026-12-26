import { createFileRoute } from "@tanstack/react-router"
import { CloudIcon, HardDriveIcon } from "lucide-react"

import { Failed } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, type Server, type Stream } from "@/lib/api"
import { dateTime, num, size } from "@/lib/format"
import { useLoad } from "@/lib/use-load"

export const Route = createFileRoute("/_app/storage")({ component: StoragePage })

function StoragePage() {
  const load = useLoad(
    (signal) =>
      Promise.all([
        api<Server>("GET", "/api/v1/server", undefined, signal),
        api<{ streams: Stream[] }>("GET", "/api/v1/streams", undefined, signal),
      ]),
    [],
  )
  if (load.error && !load.data) return <Failed title="The storage cannot be read" error={load.error} retry={load.reload} />
  if (!load.data) return <Skeleton className="h-64 w-full" />
  const [server, { streams }] = load.data
  const s3 = server.storage === "s3"
  const bytes = streams.reduce((n, s) => n + s.bytes, 0)
  const days = server.settings.find((s) => s.flag === "--retention-days")?.value
  const oldest = streams.map((s) => s.first).sort()[0]
  const Icon = s3 ? CloudIcon : HardDriveIcon

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-4 @4xl/main:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Icon className="size-4" />{s3 ? "S3" : "Local disk"}</CardTitle>
            <CardDescription>All data is written here</CardDescription>
            <CardAction>
              <Badge variant="outline" className={server.healthy ? undefined : "text-destructive"}>
                <span className={`size-1.5 rounded-full ${server.healthy ? "bg-success" : "bg-destructive"}`} />
                {server.healthy ? "Writing" : "Writes fail"}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold">{size(bytes)}</span>
              <span className="text-sm text-muted-foreground">in {num(streams.reduce((n, s) => n + s.rows, 0))} records</span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{s3 ? "Bucket" : "Directory"}</dt>
              <dd className="font-mono text-xs leading-5 break-all">{server.location}</dd>
              {s3 && <><dt className="text-muted-foreground">Endpoint</dt><dd className="font-mono text-xs leading-5 break-all">{server.endpoint}</dd></>}
              <dt className="text-muted-foreground">Oldest data</dt><dd>{oldest ? `${dateTime(oldest)} UTC` : "None yet"}</dd>
              <dt className="text-muted-foreground">Kept for</dt><dd>{days === "0" ? "Ever" : `${days} days`}</dd>
              <dt className="text-muted-foreground">Version</dt><dd>{server.version}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>By stream. Older data is deleted automatically.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Stream</TableHead>
                  <TableHead className="w-1/3">Share</TableHead>
                  <TableHead className="text-right">Records</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {streams.map((s) => (
                  <TableRow key={s.name}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell><Progress value={bytes ? (100 * s.bytes) / bytes : 0} aria-label={`${s.name} share of storage`} /></TableCell>
                    <TableCell className="text-right tabular-nums">{num(s.rows)}</TableCell>
                    <TableCell className="text-right tabular-nums">{size(s.bytes)}</TableCell>
                  </TableRow>
                ))}
                {!streams.length && <TableRow><TableCell colSpan={4} className="h-16 text-center text-muted-foreground">No data yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Server settings</CardTitle>
          <CardDescription>Read only. Change them with a flag or an environment variable, then restart. A flag wins over the variable.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Flag</TableHead>
                <TableHead>Environment variable</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Set by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {server.settings.map((s) => (
                <TableRow key={s.env}>
                  <TableCell className="font-mono text-xs">{s.flag}</TableCell>
                  <TableCell className="font-mono text-xs">{s.env}</TableCell>
                  <TableCell className="max-w-xs font-mono text-xs break-all whitespace-normal">{s.value}</TableCell>
                  <TableCell><Badge variant={s.from === "default" ? "secondary" : "outline"}>{s.from}</Badge></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  )
}
