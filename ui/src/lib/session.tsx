import * as React from "react"

import type { Me } from "@/lib/api"

const Ctx = React.createContext<Me | null>(null)
export const SessionProvider = Ctx.Provider
/** Who is logged in; only inside the layout of the logged in pages. */
export const useMe = () => React.useContext(Ctx)!
