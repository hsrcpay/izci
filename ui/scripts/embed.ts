/** Writes the built dashboard into the server's source, so that the one program serves it: src/dashboard/assets.xl. */
import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

const root = join(import.meta.dir, "..", "dist", "client")
const out = join(import.meta.dir, "..", "..", "src", "dashboard", "assets.xl")

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  woff2: "font/woff2",
}

const files = [...new Bun.Glob("**/*").scanSync({ cwd: root, onlyFiles: true })]
  // The dashboard is in English; other alphabets fall back to the fonts of the system.
  .filter((f) => !/-(cyrillic|vietnamese|symbols2)/.test(f))
  .sort()

const entries: string[] = []
const hashes: string[] = []
for (const file of files) {
  const data = Buffer.from(await Bun.file(join(root, file)).arrayBuffer())
  const extension = file.slice(file.lastIndexOf(".") + 1)
  const type = TYPES[extension]
  if (!type) throw new Error(`no media type for ${file}`)
  if (extension === "html") {
    // The page may run the scripts it was built with and no others.
    for (const m of data.toString().matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      hashes.push(`'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`)
    }
  }
  const gzipped = extension !== "woff2"
  const body = gzipped ? gzipSync(data, { level: 9 }) : data
  entries.push(`    Asset { path: "${file}", mediaType: "${type}", gzipped: ${gzipped}, base64: "${body.toString("base64")}" },`)
}

const policy = [
  "default-src 'self'",
  `script-src 'self' ${hashes.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ")

mkdirSync(join(out, ".."), { recursive: true })
await Bun.write(
  out,
  `// Made by ui/scripts/embed.ts from the built dashboard. Not in git.
export struct Asset {
    path: str
    mediaType: str
    gzipped: bool           // \`base64\` holds gzip of the file
    base64: str
}

export const CONTENT_POLICY: str = "${policy}"

export const ASSETS: [Asset; ${entries.length}] = [
${entries.join("\n")}
]
`,
)
console.log(`${entries.length} files of the dashboard written into src/dashboard/assets.xl`)
