import { useEffect, useState } from 'react'

import { readView } from './view-mode'

/*
 * The projects this browser opened last, for the sidebar's Recent list.
 * Kept in localStorage: it's a convenience, so private windows and blocked
 * storage just show no list.
 */

// Demo values (lib/view-mode.ts) give projects other ids: their list is kept apart, so neither shows the other's.
const KEY = readView().mode === 'demo' ? 'forkrail-recent-projects-demo' : 'forkrail-recent-projects'
const EVENT = 'forkrail-recent-projects'
const MAX = 5

function read(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX) : []
  } catch {
    return []
  }
}

/** Puts a project at the front of the list. */
export function rememberProject(name: string) {
  try {
    const next = [name, ...read().filter((n) => n !== name)].slice(0, MAX)
    localStorage.setItem(KEY, JSON.stringify(next))
    window.dispatchEvent(new Event(EVENT))
  } catch {
    /* storage blocked: no list */
  }
}

/** Newest first. Empty on the server and the first render, so the two agree. */
export function useRecentProjects() {
  const [list, setList] = useState<string[]>([])
  useEffect(() => {
    const load = () => setList(read())
    load()
    window.addEventListener(EVENT, load)
    window.addEventListener('storage', load)
    return () => {
      window.removeEventListener(EVENT, load)
      window.removeEventListener('storage', load)
    }
  }, [])
  return list
}
