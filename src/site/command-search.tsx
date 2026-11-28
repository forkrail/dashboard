import { useEffect } from 'react'
import { useNavigate } from '#/site/router'
import { BookOpen, GitCompare, Hash, Terminal } from 'lucide-react'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/site/ui/command'
import { COMPARISONS } from '#/site/data/comparisons'
import { DOC_PAGES } from '#/site/data/docs'

const CLI_SHORTCUTS = [
  { cmd: 'forkrail deploy --prod', desc: 'Build, warm workers, and ship to production', to: '/docs/quickstart' },
  { cmd: 'forkrail rollback <project>', desc: 'Instant rollback (~5 seconds) to previous deployment', to: '/docs/deployments-and-rollbacks' },
  { cmd: 'forkrail logs <project> --app --follow', desc: 'Live tail ClickHouse request & console logs', to: '/docs/logs-and-observability' },
  { cmd: 'forkrail firewall import <project> vercel-firewall.json', desc: 'Import Vercel firewall configuration verbatim', to: '/docs/firewall-and-protection' },
  { cmd: 'forkrail spend show', desc: 'Inspect metered AWS spend against monthly budgets', to: '/docs/spend-budgets' },
  { cmd: 'forkrail login <dashboard-url>', desc: 'Authenticate terminal through your team GitHub sign-in', to: '/docs/team-and-sign-in' },
]

export function CommandSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const go = (to: string) => {
    onOpenChange(false)
    navigate(to)
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <Command>
        <CommandInput placeholder="Search docs, comparisons, or CLI commands…" />
        <CommandList>
          <CommandEmpty>No matching pages or commands.</CommandEmpty>

          <CommandGroup heading="Documentation">
            {DOC_PAGES.map((page) => (
              <CommandItem
                key={page.slug}
                value={`${page.title} ${page.category} ${page.summary}`}
                onSelect={() => go(page.slug === 'introduction' ? '/docs' : `/docs/${page.slug}`)}
              >
                <BookOpen className="size-4 shrink-0 text-signal-ink" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-foreground">{page.title}</div>
                  <div className="truncate text-xs text-muted-foreground">{page.summary}</div>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-subtle">{page.category}</span>
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandGroup heading="Docs Sections">
            {DOC_PAGES.flatMap((page) =>
              page.sections.map((sec) => ({
                page,
                sec,
              })),
            ).map(({ page, sec }) => (
              <CommandItem
                key={`${page.slug}-${sec.id}`}
                value={`${sec.title} ${page.title}`}
                onSelect={() => go(page.slug === 'introduction' ? `/docs#${sec.id}` : `/docs/${page.slug}#${sec.id}`)}
              >
                <Hash className="size-3.5 shrink-0 text-subtle" />
                <span className="truncate font-medium">{sec.title}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{page.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandGroup heading="Comparisons">
            <CommandItem value="compare overview vercel netlify aws" onSelect={() => go('/compare')}>
              <GitCompare className="size-4 shrink-0 text-signal-ink" />
              <span className="font-medium">All Comparisons Overview</span>
            </CommandItem>
            {COMPARISONS.map((c) => (
              <CommandItem key={c.slug} value={`forkrail vs ${c.name} ${c.tagline}`} onSelect={() => go(`/compare/${c.slug}`)}>
                <GitCompare className="size-4 shrink-0 text-signal-ink" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">forkrail vs {c.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{c.tagline}</div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandGroup heading="CLI Commands">
            {CLI_SHORTCUTS.map((item) => (
              <CommandItem key={item.cmd} value={`${item.cmd} ${item.desc}`} onSelect={() => go(item.to)}>
                <Terminal className="size-3.5 shrink-0 text-subtle" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs text-foreground">{item.cmd}</div>
                  <div className="truncate text-xs text-muted-foreground">{item.desc}</div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
