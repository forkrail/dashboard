import { DatabaseSync } from 'node:sqlite'

import seed from '@/data/products.json'

export type Product = {
  id: number
  slug: string
  name: string
  category: string
  price_cents: number
  rating: number
  reviews: number
  hue: number
  blurb: string
  stock: number
}

let db: DatabaseSync | undefined

/**
 * The catalogue, as a SQLite database: made in memory from data/products.json the first time a
 * server function asks, then kept for as long as that function instance lives. Swap this file for
 * a hosted database (Postgres, say, with DATABASE_URL in the project's env vars) and the pages stay
 * as they are.
 */
export function database(): DatabaseSync {
  if (db) return db
  const made = new DatabaseSync(':memory:')
  made.exec(`
    create table products (
      id integer primary key,
      slug text not null unique,
      name text not null,
      category text not null,
      price_cents integer not null,
      rating real not null,
      reviews integer not null,
      hue integer not null,
      blurb text not null,
      stock integer not null
    );
    create index products_category on products (category);
  `)
  const insert = made.prepare(
    'insert into products (slug, name, category, price_cents, rating, reviews, hue, blurb, stock) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  made.exec('begin')
  for (const p of seed) insert.run(p.slug, p.name, p.category, p.price_cents, p.rating, p.reviews, p.hue, p.blurb, p.stock)
  made.exec('commit')
  db = made
  return made
}

export const SORTS = {
  popular: 'reviews desc',
  rating: 'rating desc, reviews desc',
  'price-low': 'price_cents asc',
  'price-high': 'price_cents desc',
} as const

export type Sort = keyof typeof SORTS

export function isSort(value: unknown): value is Sort {
  return typeof value === 'string' && value in SORTS
}

/** Products matching a search and a category, in an order; the SQL it ran and how long it took. */
export function findProducts(q: string, category: string | null, sort: Sort) {
  const where: string[] = []
  const params: string[] = []
  if (q) {
    where.push('(name like ? or blurb like ?)')
    params.push(`%${q}%`, `%${q}%`)
  }
  if (category) {
    where.push('category = ?')
    params.push(category)
  }
  const sql = `select * from products${where.length ? ` where ${where.join(' and ')}` : ''} order by ${SORTS[sort]} limit 60`
  const started = performance.now()
  const rows = database()
    .prepare(sql)
    .all(...params) as unknown as Product[]
  return { rows, sql, ms: performance.now() - started }
}

export function categories(): { category: string; count: number }[] {
  return database().prepare('select category, count(*) as count from products group by category order by category').all() as unknown as {
    category: string
    count: number
  }[]
}

export function productBySlug(slug: string): Product | undefined {
  return database().prepare('select * from products where slug = ?').get(slug) as unknown as Product | undefined
}

export function allSlugs(): string[] {
  return (database().prepare('select slug from products').all() as unknown as { slug: string }[]).map((r) => r.slug)
}

export function related(p: Product): Product[] {
  return database().prepare('select * from products where category = ? and id != ? order by rating desc limit 3').all(p.category, p.id) as unknown as Product[]
}

export function price(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`
}
