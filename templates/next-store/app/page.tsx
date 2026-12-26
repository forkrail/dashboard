import Link from 'next/link'

import { categories, findProducts, isSort, price, type Sort } from '@/lib/db'

import { Tile } from './tile'

const SORT_LABELS: Record<Sort, string> = { popular: 'Most reviewed', rating: 'Top rated', 'price-low': 'Price: low to high', 'price-high': 'Price: high to low' }

type Search = { q?: string; c?: string; sort?: string }

/** Read from the database on every request: the search, category and order come from the address. */
export default async function Shop({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams
  const q = (params.q ?? '').trim().slice(0, 80)
  const sort: Sort = isSort(params.sort) ? params.sort : 'popular'
  const all = categories()
  const category = all.some((c) => c.category === params.c) ? params.c! : null
  const { rows, sql, ms } = findProducts(q, category, sort)
  const link = (change: Partial<Search>) => {
    const next = new URLSearchParams()
    const merged = { q, c: category ?? undefined, sort: sort === 'popular' ? undefined : sort, ...change }
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v)
    const s = next.toString()
    return s ? `/?${s}` : '/'
  }

  return (
    <>
      <section className="hero">
        <h1>Gear for the long way round.</h1>
        <p>Every product on this page is read from a SQLite database by a server function, on each request.</p>
      </section>

      <form className="toolbar" action="/">
        {category && <input type="hidden" name="c" value={category} />}
        <input name="q" defaultValue={q} placeholder="Search packs, boots, stoves…" aria-label="Search" />
        <select name="sort" defaultValue={sort} aria-label="Order">
          {Object.entries(SORT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit">Search</button>
      </form>

      <nav className="pills" aria-label="Categories">
        <Link href={link({ c: undefined })} className={category ? '' : 'on'}>
          All
        </Link>
        {all.map((c) => (
          <Link key={c.category} href={link({ c: c.category })} className={category === c.category ? 'on' : ''}>
            {c.category} <span>{c.count}</span>
          </Link>
        ))}
      </nav>

      {rows.length ? (
        <div className="products">
          {rows.map((p) => (
            <Link key={p.slug} href={`/products/${p.slug}`} className="product">
              <Tile product={p} />
              <div className="product-text">
                <h2>{p.name}</h2>
                <p className="muted">{p.category}</p>
                <div className="product-foot">
                  <span className="price">{price(p.price_cents)}</span>
                  <span className="muted">
                    ★ {p.rating.toFixed(1)} · {p.reviews}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="empty">
          Nothing matches “{q}”. <Link href={link({ q: undefined })}>Clear the search</Link>
        </p>
      )}

      <details className="sql">
        <summary>
          {rows.length} rows in {ms.toFixed(2)} ms · see the query
        </summary>
        <pre>{sql}</pre>
      </details>
    </>
  )
}
