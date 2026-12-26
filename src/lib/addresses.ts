/*
 * What an IP address is: whether the public internet can reach it, and which network it's from.
 * For addresses someone else names (a webhook's, an app's details), which must never lead this
 * server to a private network, and for counting what comes from one place.
 */

/** A dotted IPv4 address (the URL parser has already turned other spellings into this one), or null. */
export function ipv4(host: string): number[] | null {
  const parts = host.split('.')
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return null
  const n = parts.map(Number)
  return n.every((x) => x <= 255) ? n : null
}

/** In a private, shared, loopback, link-local, documentation, benchmarking, multicast or reserved range. */
export function privateV4([a, b, c]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  )
}

/** An IPv6 address's eight groups, `::` filled in and an IPv4 tail turned into two groups; null if it isn't one. */
function groups(text: string): number[] | null {
  let s = text.toLowerCase().split('%')[0]
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (tail) {
    const v4 = ipv4(tail[1])
    if (!v4) return null
    s = s.slice(0, -tail[1].length) + `${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const parse = (h: string) => (h ? h.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)) : [])
  const head = parse(halves[0])
  const rest = halves.length === 2 ? parse(halves[1]) : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const all = [...head, ...Array(halves.length === 2 ? missing : 0).fill(0), ...rest]
  return all.every((g) => Number.isFinite(g)) ? all : null
}

/** In a range of IPv6 no public host is in, or one that stands for such an IPv4 address; what isn't an address counts too. */
export function privateV6(text: string): boolean {
  const g = groups(text)
  if (!g) return true
  const zeroTo = (n: number) => g.slice(0, n).every((x) => x === 0)
  if (zeroTo(8)) return true // ::
  if (zeroTo(7) && g[7] === 1) return true // ::1
  if (zeroTo(5) && g[5] === 0xffff) return privateV4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]) // ::ffff:a.b.c.d
  if (zeroTo(6)) return true // ::a.b.c.d, deprecated
  if (g[0] === 0x64 && g[1] === 0xff9b) return privateV4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]) // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true // documentation
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true // 100::/64 discard
  return false
}

/**
 * Whether `address`, as a name resolved to it, is a host's on the public internet. Stricter than
 * the two above, which read what a person typed: of IPv6 only global unicast (2000::/3) counts, and
 * none of it that carries traffic on to an IPv4 address (6to4, Teredo).
 */
export function publicAddress(address: string): boolean {
  const v4 = ipv4(address)
  if (v4) return !privateV4(v4)
  const g = address.includes(':') ? groups(address) : null
  if (!g || privateV6(address)) return false
  return (g[0] & 0xe000) === 0x2000 && g[0] !== 0x2002 && !(g[0] === 0x2001 && g[1] < 0x0200)
}

/** Where a request came from, for counting: its IPv4 address, or its IPv6 network (a /64, which one customer has whole). */
export function networkOf(ip: string): string {
  const g = ip.includes(':') ? groups(ip) : null
  if (!g) return ip
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.')
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(':')}::/64`
}
