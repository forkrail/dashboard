/*
 * What a region charges, from AWS's price list as read in November and
 * December 2026 (on demand, Linux): one table for each thing an install
 * pays for by region. A region the installer offers has to be in every one
 * (test/usage-costs.test.ts), or its cost would read $0.
 */

/** A t4g.small's hour by region; the family's other sizes are multiples of it. */
const SMALL_HOUR: Record<string, number> = {
  'us-east-1': 0.0168,
  'us-east-2': 0.0168,
  'us-west-1': 0.02,
  'us-west-2': 0.0168,
  'ca-central-1': 0.0184,
  'eu-central-1': 0.0192,
  'eu-west-1': 0.0184,
  'eu-west-2': 0.0188,
  'eu-west-3': 0.0188,
  'eu-north-1': 0.0172,
  'ap-south-1': 0.0112,
  'ap-southeast-1': 0.0212,
  'ap-southeast-2': 0.0212,
  'ap-northeast-1': 0.0216,
  'ap-northeast-2': 0.0208,
  'ap-northeast-3': 0.0218,
  'sa-east-1': 0.0268,
}
const SIZE: Record<string, number> = { nano: 0.25, micro: 0.5, small: 1, medium: 2, large: 4, xlarge: 8, '2xlarge': 16 }

/** A gp3 disk's GB for a month, by region. */
const DISK_GB_MONTH: Record<string, number> = {
  'us-east-1': 0.08,
  'us-east-2': 0.08,
  'us-west-1': 0.096,
  'us-west-2': 0.08,
  'ca-central-1': 0.088,
  'eu-central-1': 0.0952,
  'eu-west-1': 0.088,
  'eu-west-2': 0.0928,
  'eu-west-3': 0.0928,
  'eu-north-1': 0.0836,
  'ap-south-1': 0.0912,
  'ap-southeast-1': 0.096,
  'ap-southeast-2': 0.096,
  'ap-northeast-1': 0.096,
  'ap-northeast-2': 0.0912,
  'ap-northeast-3': 0.096,
  'sa-east-1': 0.152,
}

/** A gp3 disk's GB for a month in the region, or null where this table has no figure. */
export function diskGbMonth(region: string): number | null {
  return DISK_GB_MONTH[region] ?? null
}

/**
 * A GB sent out to the internet from a region (the first 10 TB a month), as the
 * routers price it (crates/common/src/prices.rs `egress_gb`).
 */
const EGRESS_GB: Record<string, number> = {
  'af-south-1': 0.154,
  'ap-east-1': 0.12,
  'ap-northeast-1': 0.114,
  'ap-northeast-2': 0.126,
  'ap-northeast-3': 0.114,
  'ap-south-1': 0.1093,
  'ap-southeast-1': 0.12,
  'ap-southeast-2': 0.114,
  'me-central-1': 0.11,
  'sa-east-1': 0.15,
}
export const egressGb = (region: string) => EGRESS_GB[region] ?? 0.09

/** A GB sent to another region, where it isn't the US' and Europe's $0.02 (crates/common/src/prices.rs `inter_region_gb`). */
const BETWEEN_GB: Record<string, number> = {
  'ap-south-1': 0.086,
  'ap-northeast-1': 0.09,
  'ap-northeast-2': 0.08,
  'ap-northeast-3': 0.09,
  'ap-southeast-1': 0.09,
  'ap-southeast-2': 0.098,
  'ap-east-1': 0.09,
  'sa-east-1': 0.138,
  'af-south-1': 0.147,
  'me-south-1': 0.1105,
  'me-central-1': 0.085,
}
export const betweenGb = (region: string) => BETWEEN_GB[region] ?? 0.02

/** A GB-second of a function, by processor. */
export const ARM_GB_SECOND = 0.0000133334
export const X86_GB_SECOND = 0.0000166667

/** A machine's hour, or null for a type or region this table doesn't have. */
export function machineHour(type: string, region: string): number | null {
  const [family, size] = type.split('.')
  const base = SMALL_HOUR[region]
  return family === 't4g' && base != null && SIZE[size] != null ? base * SIZE[size] : null
}

/** A stored GB for a month, by region. */
const STORED_GB_MONTH: Record<string, number> = {
  'us-east-1': 0.023,
  'us-east-2': 0.023,
  'us-west-1': 0.026,
  'us-west-2': 0.023,
  'ca-central-1': 0.025,
  'eu-central-1': 0.0245,
  'eu-west-1': 0.023,
  'eu-west-2': 0.024,
  'eu-west-3': 0.024,
  'eu-north-1': 0.023,
  'ap-south-1': 0.025,
  'ap-southeast-1': 0.025,
  'ap-southeast-2': 0.025,
  'ap-northeast-1': 0.025,
  'ap-northeast-2': 0.025,
  'ap-northeast-3': 0.025,
  'sa-east-1': 0.0405,
}
/** A GB kept in a region for a month, or null where this table has no figure. */
export const storedGbMonth = (region: string): number | null => STORED_GB_MONTH[region] ?? null

/** A GB written to the log service, by region. */
const LOG_GB: Record<string, number> = {
  'us-east-1': 0.5,
  'us-east-2': 0.5,
  'us-west-1': 0.67,
  'us-west-2': 0.5,
  'ca-central-1': 0.55,
  'eu-central-1': 0.63,
  'eu-west-1': 0.57,
  'eu-west-2': 0.5985,
  'eu-west-3': 0.5985,
  'eu-north-1': 0.54,
  'ap-south-1': 0.67,
  'ap-southeast-1': 0.7,
  'ap-southeast-2': 0.67,
  'ap-northeast-1': 0.76,
  'ap-northeast-2': 0.76,
  'ap-northeast-3': 0.76,
  'sa-east-1': 0.9,
}
/** A GB written to the log service, or null for a region this table has no figure for. */
export const logGb = (region: string): number | null => LOG_GB[region] ?? null

const YEAR = 365 * 86_400_000
/** A key is renewed by itself once a year, and the first two versions it keeps from before cost what it does. */
export const keyVersions = (since: number, now: number) => (since > 0 ? 1 + Math.min(2, Math.max(0, Math.floor((now - since) / YEAR))) : 1)
/** A price: cents when it's whole cents, as many decimals as it needs when it's finer. */
export const dollars = (v: number) => (Number.isInteger(Math.round(v * 1e6) / 1e4) ? `$${v.toFixed(2)}` : `$${Number(v.toFixed(4))}`)
