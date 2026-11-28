/*
 * Placeholders shaped like each page's content, shown while its data loads.
 * Pages render at once on a click; these hold the layout until the numbers come.
 */

import type { ReactNode } from 'react'

import { Skeleton } from '#/components/ui/skeleton'
import { cn } from '#/lib/utils'
import { Page, PageHeader, Panel } from './common'

/** One grey bar. Widths vary between rows so a list doesn't look like a barcode. */
export function Bone({ className }: { className?: string }) {
  // A span, so it can stand in for text inside a paragraph.
  return <span data-slot="skeleton" className={cn('block h-3.5 animate-pulse rounded-md bg-muted', className)} />
}

const WIDTHS = ['w-3/5', 'w-2/5', 'w-4/5', 'w-1/2', 'w-2/3', 'w-1/3', 'w-3/4']
const w = (i: number) => WIDTHS[i % WIDTHS.length]

/** A page while its data loads: the real title, then placeholders. */
export function PageSkeleton({ title, description, children, wide }: { title: ReactNode; description?: ReactNode; children?: ReactNode; wide?: boolean }) {
  return (
    <Page wide={wide}>
      <PageHeader title={title} description={description} />
      {children ?? <PanelSkeleton rows={6} />}
    </Page>
  )
}

/** A search box and a select, as most lists have above them. */
export function ToolbarSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('mb-4 flex flex-wrap items-center gap-2', className)}>
      <Skeleton className="h-9 min-w-[200px] flex-1 rounded-full" />
      <Skeleton className="h-9 w-40 rounded-full" />
    </div>
  )
}

/** Rows of a table or list inside a panel. */
export function PanelSkeleton({ rows = 8, header = false, className }: { rows?: number; header?: boolean; className?: string }) {
  return (
    <Panel className={cn('overflow-hidden', className)} aria-busy="true" aria-label="Loading">
      {header && (
        <div className="flex items-center gap-3 border-b px-5 py-3.5">
          <Bone className="w-32" />
        </div>
      )}
      <div className="divide-y">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3.5">
            <Skeleton className="size-7 shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Bone className={w(i)} />
              <Bone className={cn('h-3 opacity-60', w(i + 3))} />
            </div>
            <Bone className="hidden w-20 sm:block" />
            <Bone className="hidden w-14 md:block" />
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** A grid of numbers with their labels. */
export function StatsSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Bone className="h-3 w-20" />
          <Skeleton className="h-6 w-24" />
          <Bone className="h-3 w-16 opacity-60" />
        </div>
      ))}
    </div>
  )
}

/** A chart's plot area: faint bars rising from the baseline. */
export function ChartSkeleton({ height = 220, bars = 32, className }: { height?: number; bars?: number; className?: string }) {
  return (
    <div className={cn('flex items-end gap-[3px]', className)} style={{ height }} aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <Skeleton key={i} className="flex-1 rounded-sm opacity-70" style={{ height: `${22 + ((i * 37) % 55)}%` }} />
      ))}
    </div>
  )
}

/** A panel with a title and a chart. */
export function ChartPanelSkeleton({ height = 220, className }: { height?: number; className?: string }) {
  return (
    <Panel className={className}>
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <Bone className="w-28" />
        <Bone className="w-16 opacity-60" />
      </div>
      <div className="p-4">
        <ChartSkeleton height={height} />
      </div>
    </Panel>
  )
}

/** Label-value pairs, as on detail pages. */
export function DetailsSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid content-start gap-x-6 gap-y-5 sm:grid-cols-2', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn('flex flex-col gap-2', i < 2 && 'sm:col-span-2')}>
          <Bone className="h-3 w-16 opacity-60" />
          <Bone className={w(i + 1)} />
        </div>
      ))}
    </div>
  )
}

/** Two lists side by side, like Busiest routes and Countries. */
export function BarListsSkeleton({ panels = 2 }: { panels?: number }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {Array.from({ length: panels }, (_, p) => (
        <Panel key={p}>
          <div className="border-b px-4 py-3">
            <Bone className="w-32" />
          </div>
          <div className="flex flex-col gap-3 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className={cn('h-6 rounded-md', ['w-11/12', 'w-3/4', 'w-3/5', 'w-1/2', 'w-1/3', 'w-1/4'][i])} />
                <Bone className="ml-auto w-10 shrink-0" />
              </div>
            ))}
          </div>
        </Panel>
      ))}
    </div>
  )
}

/** Settings cards: a title, a line of help, a field. */
export function SettingsSkeleton({ cards = 2 }: { cards?: number }) {
  return (
    <div className="flex flex-col gap-6">
      {Array.from({ length: cards }, (_, i) => (
        <Panel key={i}>
          <div className="flex flex-col gap-3 p-5">
            <Bone className="h-4 w-36" />
            <Bone className="w-3/4 opacity-60" />
            <Skeleton className="mt-2 h-9 w-full max-w-sm rounded-full" />
          </div>
          <div className="flex justify-end border-t px-5 py-3">
            <Skeleton className="h-8 w-16 rounded-full" />
          </div>
        </Panel>
      ))}
    </div>
  )
}

/** Observability: the range picker, four charts, then the tables under them. */
export function ObservabilitySkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-9 w-44 rounded-full" />
        <Bone className="hidden w-64 opacity-60 sm:block" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Panel key={i}>
            <div className="flex flex-col gap-2 px-4 pt-4">
              <Bone className="h-3 w-20" />
              <Skeleton className="h-6 w-24" />
              <Bone className="h-3 w-40 opacity-60" />
            </div>
            <div className="p-4">
              <ChartSkeleton height={168} />
            </div>
          </Panel>
        ))}
      </div>
      <PanelSkeleton rows={6} header />
    </div>
  )
}

/** Project cards, as on the projects page: two to a row. */
export function ProjectCardsSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid gap-3 @2xl:grid-cols-2" aria-busy="true" aria-label="Loading projects">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex flex-col gap-4 rounded-2xl bg-card p-4 shadow-card">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 shrink-0 rounded-xl" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Bone className={cn('h-4', ['w-24', 'w-32', 'w-20'][i % 3])} />
              <Bone className={cn('opacity-60', ['w-40', 'w-32', 'w-44'][i % 3])} />
            </div>
            <Skeleton className="size-8 shrink-0 rounded-full" />
          </div>
          <div className="flex flex-col gap-2.5">
            <Bone className={cn(['w-3/5', 'w-1/2', 'w-2/3'][i % 3])} />
            <div className="flex items-center gap-2">
              <Skeleton className="size-5 shrink-0 rounded-full" />
              <Bone className="h-3 w-14 opacity-60" />
              <Skeleton className="ml-auto h-3 w-24 opacity-50" />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** A generic page, for any route without its own placeholder. */
export function DefaultPending() {
  return (
    <Page>
      <div className="mb-6 flex flex-col gap-2">
        <Skeleton className="h-7 w-48" />
        <Bone className="w-80 max-w-full opacity-60" />
      </div>
      <PanelSkeleton rows={6} />
    </Page>
  )
}
