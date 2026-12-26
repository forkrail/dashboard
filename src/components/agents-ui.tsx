/*
 * The pieces the New project page's terminal card (`routes/_app.new.tsx`) and Team settings → Agents & CLI
 * (`agents-page.tsx`) both draw: the CLI's install line for the visitor's system, a command to copy,
 * an agent's logo, and one step of an agent's setup.
 */

import { useEffect, useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'

import { Copyable } from '#/components/common'
import { q } from '#/lib/api'
import { cn } from '#/lib/utils'

import type { Agent, Step } from '#/lib/agents'

export type Os = 'unix' | 'windows'

export const INSTALL: Record<Os, { line: string; label: string }> = {
  unix: { line: 'curl -fsSL https://forkrail.com/install | sh', label: 'macOS and Linux' },
  windows: { line: 'irm https://forkrail.com/install.ps1 | iex', label: 'Windows (PowerShell)' },
}

/** This dashboard's own address, https://dashboard.example.com: what `agentsFor` and `loginLine` take. */
export function useDashboard(): string {
  return useSuspenseQuery(q.shell()).data.dashboard
}

/** The visitor's system, from what the browser says it runs on: Windows, or anything else. */
export function useOs(): [Os, (os: Os) => void] {
  const [os, setOs] = useState<Os>('unix')
  useEffect(() => {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
    const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent
    if (/win/i.test(platform)) setOs('windows')
  }, [])
  return [os, setOs]
}

/** A command in a line of words: a click copies it. */
export function CopyChip({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      title={`Copy ${text}`}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1200)
        })
      }}
      className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-xs text-foreground ring-1 ring-border transition-colors hover:bg-muted"
    >
      {text}
      {done ? <Check className="size-3 text-success" /> : <Copy className="size-3 text-subtle" />}
    </button>
  )
}

/** A command on a line of its own, with its copy button at the end. */
export function Line({ text }: { text: string }) {
  return (
    <div className="flex min-w-0 items-center rounded-md bg-muted/60 py-1 pr-1 pl-2.5 ring-1 ring-border">
      <Copyable text={text} className="w-full justify-between" />
    </div>
  )
}

export function AgentLogo({ agent, className }: { agent: Agent; className?: string }) {
  if (!agent.logo) {
    return <span className={cn('flex items-center justify-center rounded-md bg-foreground text-[10px] font-bold text-background', className)}>{agent.name.replace(/[^A-Z0-9]/g, '').slice(0, 2)}</span>
  }
  // The logos are files of ours (agent-logos/), not anyone's input.
  return <span aria-hidden className={cn('flex items-center justify-center [&>svg]:size-full', className)} dangerouslySetInnerHTML={{ __html: agent.logo }} />
}

/** Copy what adds forkrail to the agent; for one with its own install link, open that too. */
export async function copyFor(agent: Agent) {
  try {
    await navigator.clipboard.writeText(agent.copy)
    toast.success(`Copied ${agent.copied}`, { description: agent.copy.includes('\n') ? undefined : agent.copy })
  } catch {
    toast.error('Your browser didn’t let the page copy', { description: agent.copy })
  }
  if (agent.open) window.location.href = agent.open
}

/** One step of an agent's setup: what to do, and the command or JSON to copy. */
export function StepText({ step }: { step: Step }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      <p className="text-xs text-muted-foreground">{step.text}</p>
      {step.code &&
        (step.code.includes('\n') ? (
          <div className="flex min-w-0 items-start rounded-md bg-muted/60 pr-1 ring-1 ring-border">
            <pre className="min-w-0 flex-1 overflow-x-auto p-2.5 font-mono text-xs">{step.code}</pre>
            <span className="shrink-0 pt-1">
              <Copyable text={step.code} display={<span />} />
            </span>
          </div>
        ) : (
          <Line text={step.code} />
        ))}
    </div>
  )
}
