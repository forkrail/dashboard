import type { ReactNode } from 'react'
import { cn } from '#/lib/utils'

/** Small uppercase label above a section heading, marked with one logo cell. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-2.5 font-mono text-[11.5px] font-medium tracking-[0.08em] text-signal-ink uppercase',
        className,
      )}
    >
      <span aria-hidden="true" className="size-2 rounded-[2px] bg-signal-mark" />
      <span>{children}</span>
    </div>
  )
}

/** Section heading: the label and statement on the left, one supporting line on the right. */
export function SectionIntro({
  eyebrow,
  title,
  lead,
  className,
}: {
  eyebrow: ReactNode
  title: ReactNode
  lead?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-end lg:gap-10', className)}>
      <div className="lg:col-span-7">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 className="font-statement mt-4 text-[clamp(1.9rem,3.4vw,2.75rem)] leading-[1.1] text-foreground">{title}</h2>
      </div>
      {lead && <p className="max-w-[52ch] text-base leading-relaxed text-muted-foreground lg:col-span-5 lg:pb-1">{lead}</p>}
    </div>
  )
}
