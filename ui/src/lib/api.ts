/** The HTTP API of the server, with the session cookie of the browser. docs/api.md describes it. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Set by the layout: what to do when the server says the session is over. */
export const onSessionEnd = { run: () => {} }

export async function api<T = void>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: { "X-Izci": "1", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ApiError(0, "The server cannot be reached.")
  }
  const text = await res.text()
  if (!res.ok) {
    let detail = `The server answered ${res.status}.`
    try {
      detail = (JSON.parse(text) as { detail?: string }).detail || detail
    } catch {
      // not a JSON error, such as from a proxy in front
    }
    if (res.status === 401 && path !== "/api/v1/session") onSessionEnd.run()
    throw new ApiError(res.status, detail)
  }
  return (text ? JSON.parse(text) : undefined) as T
}

export type Me = { username: string; role: "admin" | "viewer"; fromSettings: boolean }
export type Stream = { name: string; rows: number; bytes: number; first: string; last: string }
export type Row = { time: string } & Record<string, string | number | boolean>
export type Group = { time?: string; by?: Record<string, string | null>; count: number }
export type Filter = { field: string; op: string; value?: string | string[] }
type Answer = { more: boolean; partial: boolean; scannedRows: number; scannedBytes: number; tookMs: number }
export type RowsAnswer = Answer & { rows: Row[] }
export type GroupsAnswer = Answer & { groups: Group[] }
export type ApiKey = { id: string; name: string; scopes: string[]; streams: string[]; created: string }
export type User = {
  username: string
  role: "admin" | "viewer"
  enabled: boolean
  fromSettings: boolean
  created: string
  lastLogin: string
}
export type Server = {
  version: string
  healthy: boolean
  storage: "disk" | "s3"
  location: string
  endpoint: string
  settings: { flag: string; env: string; value: string; from: "flag" | "env" | "default" }[]
}
