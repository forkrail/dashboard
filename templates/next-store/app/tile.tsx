import type { Product } from '@/lib/db'

/** A product's picture, drawn from its colour and initials: no image files to host. */
export function Tile({ product, large = false }: { product: Product; large?: boolean }) {
  const initials = product.name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
  return (
    <div
      className={`tile ${large ? 'large' : ''}`}
      style={{ background: `linear-gradient(135deg, hsl(${product.hue} 55% 72%), hsl(${(product.hue + 40) % 360} 50% 48%))` }}
    >
      <span>{initials}</span>
      {product.stock === 0 && <em>Sold out</em>}
    </div>
  )
}
