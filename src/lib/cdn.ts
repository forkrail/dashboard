/*
 * A project's CDN section: where its requests ended (a copy at the edge, the
 * firewall, a rule, a file, the server's cache or the app), why the edge
 * didn't answer the rest from a copy, how fast each kind was answered, where
 * the visitors and the functions were, and what each cache did, each beside
 * the window before it.
 *
 * Edge locations are named by the airport code their log lines start with
 * (`CCU50-P1` is Kolkata), the way the CDN names them itself.
 */

import type { Range } from './data/types'

/** One bucket of the window. A time to first byte is null where nothing was answered that way. */
export type CdnPoint = {
  t: number
  requests: number
  /** Answered 5xx. */
  errors: number
  ttfbP90: number | null
  /** Answered from a kept copy, at the edge or on the server. */
  ttfbCachedP90: number | null
  /** Made for the request: by the app, a file read or a rule. */
  ttfbFreshP90: number | null
  /** Answered from a copy kept at the edge. */
  hits: number
  /** Kept-able, fetched from the origin and kept for next time. */
  misses: number
  /** Not for keeping (private, cookies, errors, not GET or HEAD): fetched every time. */
  bypasses: number
  /** Blocked, challenged or rate limited by the firewall. */
  blocked: number
}

export type CdnTotals = Omit<CdnPoint, 't'>

/** What the routers' response cache (ISR pages and kept answers) did. */
export type IsrPoint = { t: number; hits: number; revalidations: number; misses: number }
export type IsrTotals = Omit<IsrPoint, 't'>

/**
 * Where a request ended, in the order a request meets them: a copy kept at
 * the edge, the firewall, a redirect or a rule's answer, a file, the server's
 * cache (pages and answers the routers keep), the app, or the router itself
 * (a 404 for a path nothing serves, a bad request).
 */
export type PathStep = 'edge' | 'firewall' | 'rules' | 'files' | 'server' | 'app' | 'other'

/** Why the edge didn't answer from a copy it keeps. */
/**
 * `off`: the project's edge cache is off. `gone`: the visitor left before the answer, so there was
 * none to keep. `unrecorded`: came through the edge before the routers said why (the window the
 * recording began in).
 */
export type NotCached = 'miss' | 'no_header' | 'private' | 'cookie' | 'visitor' | 'method' | 'error' | 'page' | 'tags' | 'off' | 'gone' | 'unrecorded'

export type CdnOverview = {
  range: Range
  bucketMs: number
  /**
   * Whether CloudFront answered or passed on any of the project's requests, in this window or
   * the one before. Without it (an install's default) there's no edge: `hits` are the routers'
   * own cached answers, `bypasses` the app's, and nothing says why an answer wasn't kept.
   */
  edge: boolean
  series: CdnPoint[]
  totals: CdnTotals
  /** The same window just before, for the change beside each number; null when there's none to compare. */
  before: CdnTotals | null
  /**
   * Whether `misses` and `bypasses` are told apart. Where they aren't (the
   * router doesn't log its edge decision yet), every request the edge didn't
   * answer is a bypass and the pages show them together as not cached.
   */
  split: boolean
  /** The window before told them apart too, so how misses and bypasses moved means something. */
  beforeSplit: boolean
  /** Where requests ended, by step, each beside the window before. */
  path: { step: PathStep; requests: number; before: number | null }[]
  /** Requests the edge didn't answer from a copy, by why; null where they aren't recorded. */
  notCached: { reason: NotCached; requests: number }[] | null
  /** The paths most often not answered from a copy, and why. */
  notCachedPaths: { path: string; reason: NotCached; requests: number }[] | null
  /** Requests by edge location (an airport code, `IAD`), busiest first, with how many it answered from a copy; null where they aren't recorded. */
  edges: { code: string; requests: number; hits: number; ttfbP90: number | null }[] | null
  /** Function runs by region (`us-east-1`), busiest first. */
  functions: { region: string; requests: number }[]
  /** The regions the project's functions are set to run in. */
  functionRegions: string[]
  isr: { series: IsrPoint[]; totals: IsrTotals; before: IsrTotals | null } | null
}

/** The share a number is of all, as a percentage; 0 of 0 is 0. */
export const share = (n: number, of: number) => (of > 0 ? (n / of) * 100 : 0)

/** How a number moved from the window before, in percent; null when there was nothing before. */
export function change(now: number, before: number | null | undefined): number | null {
  if (before == null || before === 0) return null
  return ((now - before) / before) * 100
}

/** Where each edge location is: its city, country and place on the map. */
export const EDGE_PLACES: Record<string, { city: string; country: string; lat: number; lon: number }> = {
  // North America
  IAD: { city: 'Washington, D.C.', country: 'USA', lat: 38.95, lon: -77.45 },
  JFK: { city: 'New York', country: 'USA', lat: 40.64, lon: -73.78 },
  EWR: { city: 'Newark', country: 'USA', lat: 40.69, lon: -74.17 },
  BOS: { city: 'Boston', country: 'USA', lat: 42.36, lon: -71.01 },
  PHL: { city: 'Philadelphia', country: 'USA', lat: 39.87, lon: -75.24 },
  ATL: { city: 'Atlanta', country: 'USA', lat: 33.64, lon: -84.43 },
  MIA: { city: 'Miami', country: 'USA', lat: 25.8, lon: -80.29 },
  ORD: { city: 'Chicago', country: 'USA', lat: 41.98, lon: -87.9 },
  DFW: { city: 'Dallas', country: 'USA', lat: 32.9, lon: -97.04 },
  IAH: { city: 'Houston', country: 'USA', lat: 29.98, lon: -95.34 },
  DEN: { city: 'Denver', country: 'USA', lat: 39.86, lon: -104.67 },
  PHX: { city: 'Phoenix', country: 'USA', lat: 33.43, lon: -112.01 },
  LAX: { city: 'Los Angeles', country: 'USA', lat: 33.94, lon: -118.41 },
  SFO: { city: 'San Francisco', country: 'USA', lat: 37.62, lon: -122.38 },
  SEA: { city: 'Seattle', country: 'USA', lat: 47.45, lon: -122.31 },
  MSP: { city: 'Minneapolis', country: 'USA', lat: 44.88, lon: -93.22 },
  YYZ: { city: 'Toronto', country: 'Canada', lat: 43.68, lon: -79.63 },
  YUL: { city: 'Montréal', country: 'Canada', lat: 45.47, lon: -73.74 },
  YVR: { city: 'Vancouver', country: 'Canada', lat: 49.19, lon: -123.18 },
  MEX: { city: 'Mexico City', country: 'Mexico', lat: 19.44, lon: -99.07 },
  QRO: { city: 'Querétaro', country: 'Mexico', lat: 20.62, lon: -100.19 },
  // South America
  GRU: { city: 'São Paulo', country: 'Brazil', lat: -23.43, lon: -46.47 },
  GIG: { city: 'Rio de Janeiro', country: 'Brazil', lat: -22.81, lon: -43.25 },
  EZE: { city: 'Buenos Aires', country: 'Argentina', lat: -34.82, lon: -58.54 },
  SCL: { city: 'Santiago', country: 'Chile', lat: -33.39, lon: -70.79 },
  BOG: { city: 'Bogotá', country: 'Colombia', lat: 4.7, lon: -74.15 },
  LIM: { city: 'Lima', country: 'Peru', lat: -12.02, lon: -77.11 },
  // Europe
  LHR: { city: 'London', country: 'United Kingdom', lat: 51.47, lon: -0.45 },
  MAN: { city: 'Manchester', country: 'United Kingdom', lat: 53.36, lon: -2.27 },
  DUB: { city: 'Dublin', country: 'Ireland', lat: 53.42, lon: -6.27 },
  CDG: { city: 'Paris', country: 'France', lat: 49.01, lon: 2.55 },
  MRS: { city: 'Marseille', country: 'France', lat: 43.44, lon: 5.22 },
  AMS: { city: 'Amsterdam', country: 'Netherlands', lat: 52.31, lon: 4.76 },
  BRU: { city: 'Brussels', country: 'Belgium', lat: 50.9, lon: 4.48 },
  FRA: { city: 'Frankfurt', country: 'Germany', lat: 50.04, lon: 8.56 },
  MUC: { city: 'Munich', country: 'Germany', lat: 48.35, lon: 11.79 },
  DUS: { city: 'Düsseldorf', country: 'Germany', lat: 51.29, lon: 6.77 },
  HAM: { city: 'Hamburg', country: 'Germany', lat: 53.63, lon: 9.99 },
  BER: { city: 'Berlin', country: 'Germany', lat: 52.36, lon: 13.5 },
  ZRH: { city: 'Zurich', country: 'Switzerland', lat: 47.46, lon: 8.55 },
  VIE: { city: 'Vienna', country: 'Austria', lat: 48.11, lon: 16.57 },
  MXP: { city: 'Milan', country: 'Italy', lat: 45.63, lon: 8.72 },
  FCO: { city: 'Rome', country: 'Italy', lat: 41.8, lon: 12.25 },
  MAD: { city: 'Madrid', country: 'Spain', lat: 40.49, lon: -3.57 },
  BCN: { city: 'Barcelona', country: 'Spain', lat: 41.3, lon: 2.08 },
  LIS: { city: 'Lisbon', country: 'Portugal', lat: 38.77, lon: -9.13 },
  ARN: { city: 'Stockholm', country: 'Sweden', lat: 59.65, lon: 17.92 },
  CPH: { city: 'Copenhagen', country: 'Denmark', lat: 55.62, lon: 12.65 },
  OSL: { city: 'Oslo', country: 'Norway', lat: 60.19, lon: 11.1 },
  HEL: { city: 'Helsinki', country: 'Finland', lat: 60.32, lon: 24.96 },
  WAW: { city: 'Warsaw', country: 'Poland', lat: 52.17, lon: 20.97 },
  PRG: { city: 'Prague', country: 'Czechia', lat: 50.1, lon: 14.26 },
  BUD: { city: 'Budapest', country: 'Hungary', lat: 47.44, lon: 19.26 },
  OTP: { city: 'Bucharest', country: 'Romania', lat: 44.57, lon: 26.08 },
  SOF: { city: 'Sofia', country: 'Bulgaria', lat: 42.7, lon: 23.41 },
  ATH: { city: 'Athens', country: 'Greece', lat: 37.94, lon: 23.94 },
  IST: { city: 'Istanbul', country: 'Türkiye', lat: 41.26, lon: 28.74 },
  // Middle East and Africa
  TLV: { city: 'Tel Aviv', country: 'Israel', lat: 32.01, lon: 34.89 },
  DXB: { city: 'Dubai', country: 'United Arab Emirates', lat: 25.25, lon: 55.36 },
  FJR: { city: 'Fujairah', country: 'United Arab Emirates', lat: 25.11, lon: 56.32 },
  BAH: { city: 'Manama', country: 'Bahrain', lat: 26.27, lon: 50.63 },
  DOH: { city: 'Doha', country: 'Qatar', lat: 25.27, lon: 51.61 },
  JED: { city: 'Jeddah', country: 'Saudi Arabia', lat: 21.68, lon: 39.16 },
  CAI: { city: 'Cairo', country: 'Egypt', lat: 30.12, lon: 31.41 },
  JNB: { city: 'Johannesburg', country: 'South Africa', lat: -26.14, lon: 28.24 },
  CPT: { city: 'Cape Town', country: 'South Africa', lat: -33.97, lon: 18.6 },
  NBO: { city: 'Nairobi', country: 'Kenya', lat: -1.32, lon: 36.93 },
  LOS: { city: 'Lagos', country: 'Nigeria', lat: 6.58, lon: 3.32 },
  // Asia Pacific
  BOM: { city: 'Mumbai', country: 'India', lat: 19.09, lon: 72.87 },
  DEL: { city: 'New Delhi', country: 'India', lat: 28.56, lon: 77.1 },
  BLR: { city: 'Bengaluru', country: 'India', lat: 13.2, lon: 77.71 },
  MAA: { city: 'Chennai', country: 'India', lat: 12.99, lon: 80.17 },
  HYD: { city: 'Hyderabad', country: 'India', lat: 17.24, lon: 78.43 },
  CCU: { city: 'Kolkata', country: 'India', lat: 22.65, lon: 88.45 },
  SIN: { city: 'Singapore', country: 'Singapore', lat: 1.36, lon: 103.99 },
  KUL: { city: 'Kuala Lumpur', country: 'Malaysia', lat: 2.75, lon: 101.71 },
  CGK: { city: 'Jakarta', country: 'Indonesia', lat: -6.13, lon: 106.66 },
  BKK: { city: 'Bangkok', country: 'Thailand', lat: 13.69, lon: 100.75 },
  MNL: { city: 'Manila', country: 'Philippines', lat: 14.51, lon: 121.02 },
  HAN: { city: 'Hanoi', country: 'Vietnam', lat: 21.22, lon: 105.81 },
  SGN: { city: 'Ho Chi Minh City', country: 'Vietnam', lat: 10.82, lon: 106.65 },
  HKG: { city: 'Hong Kong', country: 'Hong Kong', lat: 22.31, lon: 113.92 },
  TPE: { city: 'Taipei', country: 'Taiwan', lat: 25.08, lon: 121.23 },
  ICN: { city: 'Seoul', country: 'South Korea', lat: 37.46, lon: 126.44 },
  NRT: { city: 'Tokyo', country: 'Japan', lat: 35.77, lon: 140.39 },
  KIX: { city: 'Osaka', country: 'Japan', lat: 34.43, lon: 135.24 },
  SYD: { city: 'Sydney', country: 'Australia', lat: -33.95, lon: 151.18 },
  MEL: { city: 'Melbourne', country: 'Australia', lat: -37.67, lon: 144.84 },
  BNE: { city: 'Brisbane', country: 'Australia', lat: -27.38, lon: 153.12 },
  PER: { city: 'Perth', country: 'Australia', lat: -31.94, lon: 115.97 },
  AKL: { city: 'Auckland', country: 'New Zealand', lat: -37.01, lon: 174.79 },
}

/** An edge location's name in words: `Kolkata, India`, or its code where it isn't listed. */
export function edgeName(code: string) {
  const p = EDGE_PLACES[code]
  return p ? placeName(p.city, p.country) : code
}

/** `Kolkata, India`; a city that is its own country once (`Singapore`). */
export const placeName = (city: string, country: string) => (city === country ? city : `${city}, ${country}`)
