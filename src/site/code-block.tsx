import { useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, Terminal } from 'lucide-react'
import { cn } from '#/lib/utils'
import type { CodeLanguage } from '#/site/data/doc-pages/types'
import type { InstallKind } from '#/site/platform'

export type { CodeLanguage }

export type CodeTab = {
  label: string
  language?: CodeLanguage
  code: string
  /** An install command's tab: opens first on the computers it's for (site/platform.ts). */
  install?: InstallKind
}

function highlightLine(line: string, language: string): ReactNode {
  if (language === 'bash') {
    if (line.trimStart().startsWith('#')) {
      return <span className="text-syn-punct italic">{line}</span>
    }
    const tokens = line.split(/(\s+)/)
    let seenCmd = false
    return tokens.map((tok, i) => {
      if (!tok || /^\s+$/.test(tok)) return tok
      if (tok === '$' || tok === '&&' || tok === '|') {
        return (
          <span key={i} className="text-syn-punct">
            {tok}
          </span>
        )
      }
      if (!seenCmd && (tok === 'forkrail' || tok === 'curl' || tok === 'irm' || tok === 'cargo' || tok === 'npm' || tok === 'npx' || tok === 'pnpm' || tok === 'uv' || tok === 'pip' || tok === 'go' || tok === 'python' || tok === 'deploy/aws/stack.sh')) {
        seenCmd = true
        return (
          <span key={i} className="font-semibold text-signal-ink">
            {tok}
          </span>
        )
      }
      seenCmd = true
      if (tok.startsWith('-')) {
        return (
          <span key={i} className="text-syn-key">
            {tok}
          </span>
        )
      }
      if ((tok.startsWith('"') && tok.endsWith('"')) || (tok.startsWith("'") && tok.endsWith("'")) || tok.startsWith('https://')) {
        return (
          <span key={i} className="text-syn-string">
            {tok}
          </span>
        )
      }
      if (/^\d+$/.test(tok)) {
        return (
          <span key={i} className="text-syn-number">
            {tok}
          </span>
        )
      }
      return tok
    })
  }

  if (language === 'json') {
    const parts: ReactNode[] = []
    const regex = /("(?:\\.|[^"\\])*")\s*:|("(?:\\.|[^"\\])*")|\b(true|false|null)\b|\b(-?\d+(?:\.\d+)?)\b/g
    let last = 0
    let match: RegExpExecArray | null
    let k = 0
    while ((match = regex.exec(line)) !== null) {
      if (match.index > last) {
        parts.push(<span key={k++}>{line.slice(last, match.index)}</span>)
      }
      if (match[1]) {
        parts.push(
          <span key={k++} className="text-syn-key">
            {match[1]}
          </span>,
        )
        parts.push(
          <span key={k++} className="text-syn-punct">
            :
          </span>,
        )
      } else if (match[2]) {
        parts.push(
          <span key={k++} className="text-syn-string">
            {match[2]}
          </span>,
        )
      } else if (match[3]) {
        parts.push(
          <span key={k++} className="text-syn-atom">
            {match[3]}
          </span>,
        )
      } else if (match[4]) {
        parts.push(
          <span key={k++} className="text-syn-number">
            {match[4]}
          </span>,
        )
      }
      last = match.index + match[0].length
    }
    if (last < line.length) {
      parts.push(<span key={k++}>{line.slice(last)}</span>)
    }
    return parts.length ? parts : line
  }

  if (language === 'http') {
    const idx = line.indexOf(':')
    if (idx > 0 && !line.startsWith('HTTP/') && !line.startsWith('GET ') && !line.startsWith('POST ')) {
      return (
        <>
          <span className="text-syn-key">{line.slice(0, idx + 1)}</span>
          <span className="text-syn-string">{line.slice(idx + 1)}</span>
        </>
      )
    }
    if (line.startsWith('HTTP/') || line.startsWith('GET ') || line.startsWith('POST ')) {
      return <span className="font-semibold text-signal-ink">{line}</span>
    }
    return line
  }

  if (language === 'ts') {
    if (line.trimStart().startsWith('//')) {
      return <span className="text-syn-punct italic">{line}</span>
    }
    const regex = /('(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:import|export|from|const|async|await|function|return|default|type|interface)\b)|(\b\d+\b)/g
    const parts: ReactNode[] = []
    let last = 0
    let match: RegExpExecArray | null
    let k = 0
    while ((match = regex.exec(line)) !== null) {
      if (match.index > last) parts.push(<span key={k++}>{line.slice(last, match.index)}</span>)
      if (match[1]) {
        parts.push(
          <span key={k++} className="text-syn-string">
            {match[1]}
          </span>,
        )
      } else if (match[2]) {
        parts.push(
          <span key={k++} className="text-syn-atom">
            {match[2]}
          </span>,
        )
      } else if (match[3]) {
        parts.push(
          <span key={k++} className="text-syn-number">
            {match[3]}
          </span>,
        )
      }
      last = match.index + match[0].length
    }
    if (last < line.length) parts.push(<span key={k++}>{line.slice(last)}</span>)
    return parts.length ? parts : line
  }

  if (language === 'python') {
    if (line.trimStart().startsWith('#')) {
      return <span className="text-syn-punct italic">{line}</span>
    }
    const regex = /('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|(\b(?:from|import|def|async|await|return|class|if|else|elif|in|for|with|as|True|False|None)\b)|(@[\w.]+)|(\b\d+\b)/g
    const parts: ReactNode[] = []
    let last = 0
    let match: RegExpExecArray | null
    let k = 0
    while ((match = regex.exec(line)) !== null) {
      if (match.index > last) parts.push(<span key={k++}>{line.slice(last, match.index)}</span>)
      if (match[1]) {
        parts.push(<span key={k++} className="text-syn-string">{match[1]}</span>)
      } else if (match[2]) {
        parts.push(<span key={k++} className="text-syn-atom">{match[2]}</span>)
      } else if (match[3]) {
        parts.push(<span key={k++} className="text-syn-key">{match[3]}</span>)
      } else if (match[4]) {
        parts.push(<span key={k++} className="text-syn-number">{match[4]}</span>)
      }
      last = match.index + match[0].length
    }
    if (last < line.length) parts.push(<span key={k++}>{line.slice(last)}</span>)
    return parts.length ? parts : line
  }

  if (language === 'go' || language === 'rust') {
    if (line.trimStart().startsWith('//')) {
      return <span className="text-syn-punct italic">{line}</span>
    }
    const kw =
      language === 'go'
        ? '\\b(?:package|import|func|return|var|const|type|struct|if|else|defer|go|true|false|nil)\\b'
        : '\\b(?:use|fn|pub|async|await|let|mut|struct|impl|return|mod|if|else|true|false|Ok|Err|Some|None)\\b'
    const regex = new RegExp(`("(?:\\\\.|[^"\\\\])*")|(${kw})|(\\b\\d+\\b)`, 'g')
    const parts: ReactNode[] = []
    let last = 0
    let match: RegExpExecArray | null
    let k = 0
    while ((match = regex.exec(line)) !== null) {
      if (match.index > last) parts.push(<span key={k++}>{line.slice(last, match.index)}</span>)
      if (match[1]) {
        parts.push(<span key={k++} className="text-syn-string">{match[1]}</span>)
      } else if (match[2]) {
        parts.push(<span key={k++} className="text-syn-atom">{match[2]}</span>)
      } else if (match[3]) {
        parts.push(<span key={k++} className="text-syn-number">{match[3]}</span>)
      }
      last = match.index + match[0].length
    }
    if (last < line.length) parts.push(<span key={k++}>{line.slice(last)}</span>)
    return parts.length ? parts : line
  }

  if (language === 'toml') {
    const trimmed = line.trimStart()
    if (trimmed.startsWith('#')) {
      return <span className="text-syn-punct italic">{line}</span>
    }
    if (trimmed.startsWith('[')) {
      return <span className="font-semibold text-signal-ink">{line}</span>
    }
    const eq = line.indexOf('=')
    if (eq > 0) {
      return (
        <>
          <span className="text-syn-key">{line.slice(0, eq)}</span>
          <span className="text-syn-punct">=</span>
          <span className="text-syn-string">{line.slice(eq + 1)}</span>
        </>
      )
    }
    return line
  }

  return line
}

export function CodeBlock({
  code,
  language = 'bash',
  title,
  tabs,
  className,
}: {
  code?: string
  language?: CodeLanguage
  title?: string
  tabs?: CodeTab[]
  className?: string
}) {
  const [activeIdx, setActiveIdx] = useState(0)
  const [copied, setCopied] = useState(false)

  // The visitor's own install command first: the page is rendered before the computer is known.
  useEffect(() => {
    const mine = document.documentElement.getAttribute('data-install')
    const i = tabs?.findIndex((t) => t.install !== undefined && t.install === mine) ?? -1
    if (i > 0) setActiveIdx(i)
  }, [tabs])

  const currentTab = tabs ? tabs[activeIdx] ?? tabs[0] : undefined
  const activeCode = (currentTab?.code ?? code ?? '').trimEnd()
  const activeLang = currentTab?.language ?? language
  const lines = activeCode.split('\n')

  const copy = () => {
    void navigator.clipboard.writeText(activeCode)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className={cn('overflow-hidden rounded-md border border-console-line/80 bg-console shadow-panel', className)}>
      {(title || tabs) && (
        <div className="flex items-center justify-between gap-3 border-b border-console-line/70 bg-console-bar/80 px-4 py-2">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {tabs ? (
              tabs.map((t, i) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => setActiveIdx(i)}
                  className={cn(
                    'cursor-pointer rounded-[4px] px-2.5 py-0.5 font-mono text-[11px] font-medium transition-colors',
                    i === activeIdx ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.label}
                </button>
              ))
            ) : (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-muted-foreground">
                <Terminal className="size-3.5 text-signal-ink" />
                {title}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={copy}
            aria-label="Copy code"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[4px] border border-border/80 bg-card/60 px-2.5 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
          >
            {copied ? (
              <>
                <Check className="size-3 text-success" />
                <span className="text-success">Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      )}

      <div className="relative">
        {!title && !tabs && (
          <button
            type="button"
            onClick={copy}
            aria-label="Copy code"
            className="absolute top-2.5 right-2.5 inline-flex cursor-pointer items-center gap-1 rounded-[4px] border border-border/80 bg-card/80 px-2.5 py-1 font-mono text-[11px] text-muted-foreground backdrop-blur-xs transition-colors hover:bg-card hover:text-foreground"
          >
            {copied ? (
              <>
                <Check className="size-3 text-success" />
                <span className="text-success">Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        )}
        <pre className="scroll-thin overflow-x-auto px-4 py-3.5 font-mono text-[12.5px] leading-6 text-foreground">
          <code>
            {lines.map((line, idx) => (
              <div key={idx} className="min-h-[1.5rem]">
                {highlightLine(line, activeLang)}
              </div>
            ))}
          </code>
        </pre>
      </div>
    </div>
  )
}
