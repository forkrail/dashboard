import type { Metadata } from 'next'
import Link from 'next/link'
import './globals.css'

export const metadata: Metadata = {
  title: 'Fieldwork · outdoor gear',
  description: 'A Next.js store whose catalogue is read from a SQLite database on every request.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <div className="wrap top-inner">
            <Link href="/" className="brand">
              <span className="mark" aria-hidden />
              Fieldwork
            </Link>
            <span className="muted small">Free shipping over $75</span>
            <Link href="/api/products" className="api">
              /api/products
            </Link>
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer className="wrap foot">
          <span>© {new Date().getFullYear()} Fieldwork</span>
          <span className="muted">Next.js and SQLite</span>
        </footer>
      </body>
    </html>
  )
}
