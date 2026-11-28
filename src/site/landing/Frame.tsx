import type { ReactNode } from 'react'
import { cn } from '#/lib/utils'

/**
 * The page's structure: every section sits in the same column. The two side
 * lines are drawn once for the whole page (App.tsx); each section adds the line
 * across its top and a small square where the lines meet (one cell of the logo).
 */
export function Corner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('absolute z-[60] size-[7px] rounded-[1.5px] border border-input bg-background', className)}
    />
  )
}

export function FrameSection({
  id,
  children,
  className,
  inner,
  backdrop,
  topRule = true,
}: {
  id?: string
  children: ReactNode
  /** classes for the full-width band (background, etc.) */
  className?: string
  /** classes for the framed column (padding) */
  inner?: string
  /** something drawn behind the column, full width */
  backdrop?: ReactNode
  topRule?: boolean
}) {
  return (
    <section id={id} className={cn('relative scroll-mt-16', topRule && 'border-t border-border', className)}>
      {backdrop}
      <div className={cn('frame relative mx-auto', inner ?? 'px-5 py-16 sm:px-10 sm:py-24')}>
        {topRule && (
          <>
            <Corner className="-top-[4px] -left-[4px]" />
            <Corner className="-top-[4px] -right-[4px]" />
          </>
        )}
        {children}
      </div>
    </section>
  )
}
