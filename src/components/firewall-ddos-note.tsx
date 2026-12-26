/*
 * One line at the top of the Firewall's DDoS tab: the protection an install
 * runs is on from the start and its own to change, and Forkrail Cloud is the
 * place for more. Its own file, so a dashboard that is Forkrail Cloud's leaves
 * it out.
 */

import { ExternalLink } from 'lucide-react'

import { SITE_ORIGIN } from '#/site/links'

export function DdosNote() {
  return (
    <p className="mb-4 text-sm text-muted-foreground">
      Basic protection is on by default, and you can change it here. For advanced firewalls, move to{' '}
      <a href={`${SITE_ORIGIN}/pricing`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline">
        Forkrail Cloud
        <ExternalLink className="size-3" />
      </a>
      .
    </p>
  )
}
