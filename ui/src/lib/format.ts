/** Times are shown in UTC, as the server writes them. */
export const clock = (iso: string) => iso.slice(11, 23)
export const dateTime = (iso: string) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 19)}` : "Never")

const NUMBER = new Intl.NumberFormat("en-US")
export const num = (n: number) => NUMBER.format(n)

export function size(bytes: number): string {
  let [n, unit] = [bytes, 0]
  while (n >= 1024 && unit < 4) [n, unit] = [n / 1024, unit + 1]
  return `${unit ? n.toFixed(1) : n} ${["B", "KB", "MB", "GB", "TB"][unit]}`
}
