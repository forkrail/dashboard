/**
 * The regions a project's functions may run in, as forkrail offers them
 * (crates/common/src/regions.rs `FUNCTION_REGIONS`): every region Vercel runs
 * functions in, by AWS's name, with Vercel's (`iad1`) and where it is.
 */
export type FunctionRegionInfo = {
  /** AWS's name: `us-east-1`. */
  region: string
  /** Vercel's: `iad1`. */
  vercel: string
  city: string
  country: string
  area: RegionArea
  /** AWS opens it only to accounts that turn it on. */
  optIn?: boolean
}

export type RegionArea = 'North America' | 'South America' | 'Europe' | 'Asia Pacific' | 'Middle East and Africa'

export const REGION_AREAS: RegionArea[] = ['North America', 'Europe', 'Asia Pacific', 'South America', 'Middle East and Africa']

export const FUNCTION_REGIONS: FunctionRegionInfo[] = [
  { region: 'us-east-1', vercel: 'iad1', city: 'Washington, D.C.', country: 'USA', area: 'North America' },
  { region: 'us-east-2', vercel: 'cle1', city: 'Cleveland', country: 'USA', area: 'North America' },
  { region: 'us-west-1', vercel: 'sfo1', city: 'San Francisco', country: 'USA', area: 'North America' },
  { region: 'us-west-2', vercel: 'pdx1', city: 'Portland', country: 'USA', area: 'North America' },
  { region: 'ca-central-1', vercel: 'yul1', city: 'Montréal', country: 'Canada', area: 'North America' },
  { region: 'sa-east-1', vercel: 'gru1', city: 'São Paulo', country: 'Brazil', area: 'South America' },
  { region: 'eu-central-1', vercel: 'fra1', city: 'Frankfurt', country: 'Germany', area: 'Europe' },
  { region: 'eu-west-1', vercel: 'dub1', city: 'Dublin', country: 'Ireland', area: 'Europe' },
  { region: 'eu-west-2', vercel: 'lhr1', city: 'London', country: 'United Kingdom', area: 'Europe' },
  { region: 'eu-west-3', vercel: 'cdg1', city: 'Paris', country: 'France', area: 'Europe' },
  { region: 'eu-north-1', vercel: 'arn1', city: 'Stockholm', country: 'Sweden', area: 'Europe' },
  { region: 'ap-south-1', vercel: 'bom1', city: 'Mumbai', country: 'India', area: 'Asia Pacific' },
  { region: 'ap-southeast-1', vercel: 'sin1', city: 'Singapore', country: 'Singapore', area: 'Asia Pacific' },
  { region: 'ap-southeast-2', vercel: 'syd1', city: 'Sydney', country: 'Australia', area: 'Asia Pacific' },
  { region: 'ap-northeast-1', vercel: 'hnd1', city: 'Tokyo', country: 'Japan', area: 'Asia Pacific' },
  { region: 'ap-northeast-2', vercel: 'icn1', city: 'Seoul', country: 'South Korea', area: 'Asia Pacific' },
  { region: 'ap-northeast-3', vercel: 'kix1', city: 'Osaka', country: 'Japan', area: 'Asia Pacific' },
  { region: 'ap-east-1', vercel: 'hkg1', city: 'Hong Kong', country: 'Hong Kong', area: 'Asia Pacific', optIn: true },
  { region: 'af-south-1', vercel: 'cpt1', city: 'Cape Town', country: 'South Africa', area: 'Middle East and Africa', optIn: true },
  { region: 'me-central-1', vercel: 'dxb1', city: 'Dubai', country: 'United Arab Emirates', area: 'Middle East and Africa', optIn: true },
]

/** The region a name means, by AWS's name or Vercel's, in any case. */
export function functionRegion(name: string): FunctionRegionInfo | undefined {
  const n = name.trim().toLowerCase()
  return FUNCTION_REGIONS.find((r) => r.region === n || r.vercel === n)
}

/** Region names as AWS names them, each once, in the order given; unknown names are left out. */
export function awsRegions(names: readonly string[]): string[] {
  return [...new Set(names.map((n) => functionRegion(n)?.region).filter((r): r is string => !!r))]
}

/** `Washington, D.C. (iad1)`, or the name itself for one forkrail doesn't list. */
export function regionLabel(name: string): string {
  const r = functionRegion(name)
  return r ? `${r.city} (${r.vercel})` : name
}

/** The same list in the same order, whatever order each was picked in. */
export function sameRegions(a: readonly string[], b: readonly string[]): boolean {
  const x = [...a].sort()
  const y = [...b].sort()
  return x.length === y.length && x.every((r, i) => r === y[i])
}
