/*
 * What Concurrent compute saved on an item, shown on hover: function duration
 * and invocations, on the usage page's breakdown and the projects page's card.
 */

import type { ReactElement } from 'react'

import { Tooltip, TooltipContent, TooltipTrigger } from '#/components/ui/tooltip'
import type { UsageItem } from '#/lib/data/types'
import { money } from '#/lib/format'
import { savedOn, usageQuantity } from '#/lib/usage'

type Item = Pick<UsageItem, 'unit' | 'quantity' | 'usd' | 'alone'>

/** The mark on a figure that has something behind it on hover. */
export const HOVER_MARK = 'underline decoration-subtle decoration-dotted underline-offset-4'

/** `children` (one element, which takes the hover and the focus) with the saving on hover; as it is when nothing was saved. */
export function SavedTip({ item, children }: { item: Item; children: ReactElement }) {
  const saved = savedOn(item)
  if (!saved) return children
  const rows = [
    { label: 'One worker per request', quantity: saved.quantity, usd: saved.without },
    { label: 'With Concurrent compute', quantity: item.quantity, usd: item.usd },
  ]
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" align="end" className="block max-w-none px-3.5 py-2.5 whitespace-nowrap">
        <p className="font-medium">
          Concurrent compute saved {money(saved.usd)} ({Math.round(saved.share * 100)}%)
        </p>
        <dl className="tnum mt-1.5 grid grid-cols-[auto_auto_auto] gap-x-4 gap-y-1 opacity-80">
          {rows.map((r) => (
            <div key={r.label} className="contents">
              <dt>{r.label}</dt>
              <dd className="text-right">{usageQuantity(item.unit, r.quantity)}</dd>
              <dd className="text-right">{money(r.usd)}</dd>
            </div>
          ))}
        </dl>
      </TooltipContent>
    </Tooltip>
  )
}
