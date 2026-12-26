/*
 * "Fix with AI" on a failed deployment's page: a click copies a prompt for an AI agent (the error,
 * the build log's last lines with secrets hidden, where the app came from: src/lib/fix-prompt.ts);
 * the menu beside it opens the same prompt in Claude Code, Cursor, Claude or ChatGPT, and copies
 * it too, in case the app doesn't open.
 */

import { useState } from 'react'
import { Check, ChevronDown, Copy, Sparkles } from 'lucide-react'
import { toast } from 'sonner'

import claudeCodeLogo from './agent-logos/claudecode-color.svg?raw'
import claudeLogo from './agent-logos/claude-color.svg?raw'
import cursorLogo from './agent-logos/cursor.svg?raw'
import openaiLogo from './agent-logos/openai.svg?raw'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { buildView, useBuildLog } from '#/lib/build'
import type { Deployment } from '#/lib/data/types'
import { OPEN_IN, fixPrompt, openLink, type FixInput, type OpenIn } from '#/lib/fix-prompt'
import { cn } from '#/lib/utils'

const LOGOS: Record<OpenIn, string> = { claudeCode: claudeCodeLogo, cursor: cursorLogo, claude: claudeLogo, chatgpt: openaiLogo }

export function FixWithAI({ d, envKeys, className }: { d: Deployment; envKeys?: string[]; className?: string }) {
  // The same log the Build logs section reads (one request between them).
  const log = useBuildLog(d.id, d.hasBuildLog !== false)
  const [done, setDone] = useState(false)

  const has = d.hasBuildLog !== false
  const inputFrom = (data: typeof log.data): FixInput => {
    const view = data ? buildView(data.lines, d.status, !!d.redeployOf && !d.remote, Date.now()) : null
    return {
      project: d.project,
      id: d.id,
      target: d.target,
      framework: d.framework,
      git: d.git,
      failedStep: view?.steps.find((s) => s.status === 'failed')?.name,
      error: d.error,
      lines: view?.lines ?? [],
      envKeys,
    }
  }
  // Read now when the log is here (it nearly always is: the page loads it), so a link opens within the click.
  const input = async () => inputFrom(log.data ?? (has ? (await log.refetch()).data : undefined))

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(fixPrompt(await input()))
      setDone(true)
      setTimeout(() => setDone(false), 1500)
      toast.success('Prompt copied', { description: 'Paste it into your AI agent or chat.' })
    } catch {
      toast.error('Your browser didn’t let the page copy')
    }
  }

  const open = async (where: OpenIn) => {
    const fix = log.data || !has ? inputFrom(log.data) : await input()
    const o = OPEN_IN[where]
    // Copied first, while this page has the focus; then the app or a tab opens.
    const copied = navigator.clipboard.writeText(fixPrompt(fix)).then(
      () => true,
      () => false,
    )
    const url = openLink(where, fix)
    if (o.app) window.location.href = url
    else window.open(url, '_blank', 'noopener,noreferrer')
    if (await copied) toast.success(`Opening ${o.name}`, { description: 'The prompt is copied too, in case it doesn’t open.' })
  }

  return (
    <div className={cn('flex shrink-0 items-center', className)}>
      <Button variant="outline" size="sm" className="rounded-r-none" onClick={() => void copyPrompt()} title="Copy a prompt with the error and the build log, secrets hidden">
        {done ? <Check className="text-success" /> : <Sparkles />}
        Fix with AI
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-sm" className="-ml-px w-7 rounded-l-none" aria-label="Open the prompt in an AI app">
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={16} className="w-52">
          <DropdownMenuItem onSelect={() => void copyPrompt()}>
            <Copy />
            Copy prompt
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {(Object.keys(OPEN_IN) as OpenIn[])
            // Claude Code opens in the repository's clone: without one, it would open in the home folder.
            .filter((where) => where !== 'claudeCode' || d.git)
            .map((where) => (
              <DropdownMenuItem key={where} onSelect={() => void open(where)}>
                {/* The logos are files of ours (agent-logos/), not anyone's input. */}
                <span aria-hidden className="flex size-4 shrink-0 items-center justify-center [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: LOGOS[where] }} />
                Open in {OPEN_IN[where].name}
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
