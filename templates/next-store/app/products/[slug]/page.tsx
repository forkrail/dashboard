import Link from 'next/link'
import { notFound } from 'next/navigation'

import { allSlugs, price, productBySlug, related } from '@/lib/db'

import { Tile } from '../../tile'

/** Each product's page is made from the database when the site is built, and served as a file. */
export function generateStaticParams() {
  return allSlugs().map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = productBySlug((await params).slug)
  return { title: p ? `${p.name} · Fieldwork` : 'Not found · Fieldwork' }
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = productBySlug((await params).slug)
  if (!p) notFound()
  const more = related(p)
  return (
    <>
      <p className="crumbs">
        <Link href="/">Shop</Link> / <Link href={`/?c=${encodeURIComponent(p.category)}`}>{p.category}</Link> / {p.name}
      </p>
      <section className="detail">
        <Tile product={p} large />
        <div>
          <p className="muted">{p.category}</p>
          <h1>{p.name}</h1>
          <p className="price big">{price(p.price_cents)}</p>
          <p className="lead">{p.blurb}</p>
          <p className="muted">
            ★ {p.rating.toFixed(1)} from {p.reviews} reviews · {p.stock === 0 ? 'Sold out' : `${p.stock} in stock`}
          </p>
          <button type="button" className="buy" disabled={p.stock === 0}>
            {p.stock === 0 ? 'Sold out' : 'Add to bag'}
          </button>
        </div>
      </section>
      {more.length > 0 && (
        <>
          <h2 className="more">More {p.category.toLowerCase()}</h2>
          <div className="products">
            {more.map((r) => (
              <Link key={r.slug} href={`/products/${r.slug}`} className="product">
                <Tile product={r} />
                <div className="product-text">
                  <h2>{r.name}</h2>
                  <div className="product-foot">
                    <span className="price">{price(r.price_cents)}</span>
                    <span className="muted">★ {r.rating.toFixed(1)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  )
}
