import * as React from "react"

/** What `load` gives, loaded again when a key changes or `reload` is called. The old data stays while the new one is on its way. */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, keys: React.DependencyList) {
  const [state, setState] = React.useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const [turn, setTurn] = React.useState(0)
  React.useEffect(() => {
    const abort = new AbortController()
    setState((old) => ({ ...old, loading: true }))
    load(abort.signal).then(
      (data) => !abort.signal.aborted && setState({ data, loading: false }),
      (e: Error) => !abort.signal.aborted && setState((old) => ({ ...old, error: e.message, loading: false })),
    )
    return () => abort.abort()
  }, [...keys, turn])
  return { ...state, reload: React.useCallback(() => setTurn((t) => t + 1), []) }
}
