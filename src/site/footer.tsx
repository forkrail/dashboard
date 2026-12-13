import { Link } from '#/site/router'
import { Moon, Sun } from 'lucide-react'
import { GithubMark, Wordmark } from '#/site/brand'
import { GITHUB_URL, MAC_DOWNLOAD } from '#/site/links'
import { useTheme } from '#/site/theme'

/** `href` links leave the site's router: a download, or another site. `macOnly` shows only on a Mac (site/platform.ts). */
const COLUMNS: { title: string; links: { label: string; to?: string; href?: string; macOnly?: boolean }[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'How it works', to: '/#features' },
      { label: 'Frameworks', to: '/frameworks' },
      { label: 'Spend budgets', to: '/docs/spend-budgets' },
      { label: 'Download for Mac', href: MAC_DOWNLOAD, macOnly: true },
      { label: 'Sign in', to: '/sign-in' },
    ],
  },
  {
    title: 'Docs',
    links: [
      { label: 'Quickstart', to: '/docs/quickstart' },
      { label: 'How forkrail works', to: '/docs/how-forkrail-works' },
      { label: 'Moving from Vercel', to: '/docs/moving-from-vercel' },
      { label: 'CLI', to: '/docs/cli' },
    ],
  },
  {
    title: 'Compare',
    links: [
      { label: 'vs Vercel', to: '/compare/vercel' },
      { label: 'vs Netlify', to: '/compare/netlify' },
      { label: 'vs AWS on your own', to: '/compare/aws-diy' },
    ],
  },
]

export function Footer() {
  const { theme, toggleTheme } = useTheme()

  return (
    <footer className="border-t border-border">
      <div className="frame mx-auto px-5 pt-14 pb-10 sm:px-10">
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 md:grid-cols-12">
          <div className="col-span-2 md:col-span-5">
            <Wordmark />
            <p className="mt-4 max-w-[34ch] text-sm leading-relaxed text-muted-foreground">
              Free, open-source hosting for websites and APIs, running in your own AWS account.
            </p>
          </div>

          {COLUMNS.map((col) => (
            <div key={col.title} className="md:col-span-2 md:last:col-span-3">
              <div className="font-mono text-[11px] tracking-wide text-subtle uppercase">{col.title}</div>
              <ul className="mt-4 space-y-2.5">
                {col.links.map((l) => (
                  <li key={l.label} className={l.macOnly ? 'hidden os-mac:list-item' : undefined}>
                    {l.href ? (
                      <a
                        href={l.href}
                        {...(l.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
                        className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {l.label}
                      </a>
                    ) : (
                      <Link to={l.to ?? '/'} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
                        {l.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-border pt-6 text-xs text-subtle sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 forkrail. Vercel, Netlify, Render, Railway, Heroku and Northflank are trademarks of their owners.</span>
          <div className="flex items-center gap-5">
            <a
              href="/llms.txt"
              className="font-mono text-muted-foreground transition-colors hover:text-foreground"
            >
              llms.txt
            </a>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="forkrail on GitHub"
              className="inline-flex items-center text-muted-foreground transition-colors hover:text-foreground"
            >
              <GithubMark className="size-3.5" />
            </a>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
            >
              {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  )
}
