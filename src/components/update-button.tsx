/*
 * The update button in the top bar: when a newer release of forkrail is out,
 * an owner sees it on every page, and it opens Settings > Updates, where the
 * notes and the upgrade itself are. Green, so it stands apart from the pages'
 * own main buttons (iris). While an upgrade runs it says so instead. Everyone
 * else sees nothing: upgrading is an owner's (lib/updates.ts, `topbarUpdate`).
 */

import { Link, useParams, useRouterState } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { CircleArrowUp, Loader2 } from 'lucide-react'

import { Button } from '#/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import { q } from '#/lib/api'
import { type UpdatesView, topbarUpdate } from '#/lib/updates'

export function UpdateButton() {
  const { data } = useQuery({
    ...q.updates(),
    // Often while a run goes, now and then otherwise; once a page load for those it isn't shown to.
    refetchInterval: (query) => {
      const v = query.state.data as UpdatesView | undefined
      if (v && !v.owner) return false
      return topbarUpdate(v)?.kind === 'going' ? 10_000 : 60_000
    },
  })
  // That page has the upgrade itself: a button to it there would do nothing.
  const there = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, '') === '/settings/updates' })
  // On a phone, a project's pages need the room to say where you are: there it's the icon alone.
  const { project } = useParams({ strict: false }) as { project?: string }
  const word = project ? 'hidden sm:inline' : undefined
  const say = topbarUpdate(data)
  if (!say || there) return null

  if (say.kind === 'going') {
    const doing = say.op === 'back' ? 'Going back…' : 'Updating…'
    return (
      <Button asChild variant="outline" size="sm">
        <Link to="/settings/updates" aria-label={doing}>
          <Loader2 className="animate-spin text-signal-ink" />
          <span className={word}>{doing}</span>
        </Link>
      </Button>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button asChild size="sm" className="bg-success text-background hover:bg-success/88">
          <Link to="/settings/updates" aria-label={`Update to forkrail ${say.version}`}>
            <CircleArrowUp />
            <span className={word}>
              Update<span className="hidden sm:inline"> to {say.version}</span>
            </span>
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        forkrail {say.version} is out. You run {data?.version}.
      </TooltipContent>
    </Tooltip>
  )
}
