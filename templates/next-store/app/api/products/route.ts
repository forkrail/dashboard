import { findProducts, isSort } from '@/lib/db'

// The same query as the shop's page, as JSON: /api/products?q=boot&c=Shoes&sort=rating
export const dynamic = 'force-dynamic'

export function GET(request: Request) {
  const url = new URL(request.url)
  const sort = url.searchParams.get('sort')
  const { rows, ms } = findProducts(url.searchParams.get('q')?.slice(0, 80) ?? '', url.searchParams.get('c'), isSort(sort) ? sort : 'popular')
  return Response.json({ count: rows.length, ms: Math.round(ms * 100) / 100, products: rows })
}
