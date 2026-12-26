/*
 * Which of a page's queries the server drew as still loading, noted there and streamed to the
 * browser with the page: what lib/react-query.ts hydrates by.
 */

import type { AnyRouter } from '@tanstack/react-router'

type Waiting = {
  has: (id: string) => boolean
  add: (id: string) => void
  /** Takes a note back: React may draw a part of the page twice on the server, the second time with the data in. */
  drop: (id: string) => void
}

/** Before an id in the stream: it isn't waiting after all. `useId` never starts with it. */
const BACK = '-'

const byRouter = new WeakMap<AnyRouter, Waiting>()

export const waitingOf = (router: AnyRouter): Waiting | undefined => byRouter.get(router)

/** Notes them on the server and reads them in the browser, for a router just made (router.tsx). */
export function setupWaiting(router: AnyRouter) {
  const ids = new Set<string>()
  if (typeof window === 'undefined') {
    let stream: ReadableStreamDefaultController<string> | undefined
    byRouter.set(router, {
      has: (id) => ids.has(id),
      add: (id) => {
        if (ids.has(id)) return
        ids.add(id)
        stream?.enqueue(id)
      },
      drop: (id) => {
        if (ids.delete(id)) stream?.enqueue(BACK + id)
      },
    })
    const dehydrate = router.options.dehydrate
    router.options.dehydrate = async () => {
      const page = await dehydrate?.()
      const waiting = new ReadableStream<string>({
        start: (controller) => {
          stream = controller
          for (const id of ids) controller.enqueue(id)
        },
        cancel: () => void (stream = undefined),
      })
      const end = () => {
        const open = stream
        stream = undefined
        try {
          open?.close()
        } catch {
          // The visitor left, and the stream with them.
        }
      }
      router.serverSsr?.onRenderFinished(end)
      router.serverSsr?.onCleanup(end)
      return { ...page, waiting }
    }
    return
  }
  byRouter.set(router, { has: (id) => ids.has(id), add: (id) => void ids.add(id), drop: (id) => void ids.delete(id) })
  const hydrate = router.options.hydrate
  router.options.hydrate = async (page: { waiting?: ReadableStream<string> }) => {
    void read(page.waiting, ids)
    await hydrate?.(page)
  }
}

async function read(waiting: ReadableStream<string> | undefined, ids: Set<string>) {
  const reader = waiting?.getReader()
  try {
    for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
      if (next.value.startsWith(BACK)) ids.delete(next.value.slice(BACK.length))
      else ids.add(next.value)
    }
  } catch {
    // The page's stream broke off: the queries not in it are asked again by themselves.
  }
}
