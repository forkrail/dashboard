import type { ReactNode } from 'react'
import { BrandBackdrop } from '#/site/landing/Backdrop'
import { cn } from '#/lib/utils'

/**
 * A screenshot of the real dashboard (sample data, the made-up "Acme" team) in a
 * browser window. Images live in public/screens at 2400 px wide.
 */
export function Screenshot({
  src,
  alt,
  url,
  className,
  priority = false,
}: {
  src: string
  alt: string
  url: string
  className?: string
  priority?: boolean
}) {
  return (
    <figure className={cn('shot', className)}>
      <div className="flex h-9 items-center gap-3 border-b border-white/[0.07] bg-white/[0.03] px-4">
        <span aria-hidden="true" className="flex gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-white/15" />
          <span className="size-2.5 rounded-[3px] bg-white/15" />
          <span className="size-2.5 rounded-[3px] bg-white/15" />
        </span>
        <span className="mx-auto max-w-[60%] truncate rounded-md bg-white/[0.05] px-3 py-0.5 font-mono text-[11px] text-white/55">
          {url}
        </span>
        <span aria-hidden="true" className="w-[42px]" />
      </div>
      <img
        src={src}
        alt={alt}
        width={2400}
        height={1500}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        className="bg-[oklch(0.14_0.01_280)]"
      />
    </figure>
  )
}

export type CalloutData = { icon: ReactNode; title: string; sub: string }

/** A small floating note that points out what the screenshot shows. */
export function Callout({ icon, title, sub, className }: CalloutData & { className?: string }) {
  return (
    <div
      className={cn(
        'absolute z-10 max-w-[290px] rounded-md border border-border bg-popover/92 px-3.5 py-2.5 shadow-[var(--shadow-float)] backdrop-blur-md transition-transform duration-500 ease-out',
        className,
      )}
    >
      <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
        <span className="flex size-4 items-center justify-center [&_svg]:size-3.5">{icon}</span>
        {title}
      </div>
      <div className="mt-0.5 truncate pl-6 font-mono text-[11.5px] text-muted-foreground">{sub}</div>
    </div>
  )
}

/**
 * A screenshot set on a stage: a panel with the contour background, the
 * window bleeding off one side and the bottom, and two notes floating over it.
 * Hovering lifts the window and the notes a little; nothing moves at rest.
 */
export function ShotStage({
  shot,
  callouts,
  flip = false,
  className,
}: {
  shot: { src: string; url: string; alt: string }
  callouts: [CalloutData, CalloutData?]
  flip?: boolean
  className?: string
}) {
  const [first, second] = callouts
  return (
    <div className={cn('group/shot relative', className)}>
      <div className="relative aspect-[16/11] overflow-hidden rounded-[10px] border border-border bg-canvas">
        <BrandBackdrop />
        <div aria-hidden="true" className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 70% 60% at 50% 100%, var(--glow), transparent 70%)' }} />
        <div className={cn('relative pt-10 sm:pt-14', flip ? 'pr-8 sm:pr-14' : 'pl-8 sm:pl-14')}>
          <Screenshot
            {...shot}
            className={cn(
              'transition-transform duration-500 ease-out group-hover/shot:-translate-y-1.5',
              flip ? 'rounded-l-none border-l-0' : 'rounded-r-none border-r-0',
            )}
          />
        </div>
      </div>

      <Callout
        {...first}
        className={cn(
          'bottom-8 group-hover/shot:-translate-y-2 max-sm:hidden',
          flip ? '-right-5 lg:-right-8' : '-left-5 lg:-left-8',
        )}
      />
      {second && (
        <Callout
          {...second}
          className={cn('top-4 group-hover/shot:-translate-y-1 max-sm:hidden', flip ? 'left-6' : 'right-6')}
        />
      )}
    </div>
  )
}
