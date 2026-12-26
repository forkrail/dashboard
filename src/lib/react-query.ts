/*
 * '@tanstack/react-query' for the pages: take `useQuery` and `useInfiniteQuery` from here
 * (test/react-query.test.ts checks). Everything else is the library's own; these two's first render
 * in the browser shows what the server's did.
 *
 * Loaders start their queries and don't wait. The server draws such a query as still loading, and
 * streams its data as it comes, after the HTML. When the data is in before React hydrates that
 * part of the page, the browser's first render would have data where the server's HTML has a
 * skeleton, which React reports as a hydration error and draws again from nothing. So the server
 * notes each of these hooks that had no data yet (lib/waiting.ts, by its `useId`, the same on
 * both sides), the notes stream along ahead of the data, and in the browser such a hook answers "still
 * loading" until its part has hydrated. A hook that had its data on the server has it at once.
 * `useSuspenseQuery` needs none of this: its part of the page is only sent once its data is in.
 */

import { useId } from 'react'
import { useHydrated, useRouter } from '@tanstack/react-router'
import { useInfiniteQuery as libraryInfiniteQuery, useQuery as libraryQuery } from '@tanstack/react-query'

import { waitingOf } from './waiting'

export * from '@tanstack/react-query'

type Result = { isPending: boolean }

/** What a query answers while its data is on its way, over the result it has. */
const LOADING = Object.fromEntries(
  Object.entries({
    data: undefined,
    dataUpdatedAt: 0,
    error: null,
    status: 'pending',
    fetchStatus: 'fetching',
    isPending: true,
    isSuccess: false,
    isError: false,
    isLoadingError: false,
    isLoading: true,
    isInitialLoading: true,
    isFetching: true,
    isFetched: false,
    isFetchedAfterMount: false,
    isRefetching: false,
    isStale: true,
  }).map(([key, value]) => [key, { value, enumerable: true }]),
)

function useAsDrawn<T>(result: T): T {
  const id = useId()
  const hydrated = useHydrated()
  const waiting = waitingOf(useRouter())
  // Read only until the page has hydrated: a result notes what's read of it, to draw again when that changes.
  if (hydrated || !waiting) return result
  if (typeof window === 'undefined') {
    if ((result as Result).isPending) waiting.add(id)
    else waiting.drop(id)
    return result
  }
  return waiting.has(id) && !(result as Result).isPending ? (Object.create(result as object, LOADING) as T) : result
}

export const useQuery = ((options: never, client?: never) => useAsDrawn(libraryQuery(options, client))) as unknown as typeof libraryQuery
export const useInfiniteQuery = ((options: never, client?: never) => useAsDrawn(libraryInfiniteQuery(options, client))) as unknown as typeof libraryInfiniteQuery
