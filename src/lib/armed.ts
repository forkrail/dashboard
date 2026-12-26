import { useEffect, useState } from 'react'

/** Long enough that the second click of a double click, meant for something else, is over. */
const SETTLE_MS = 700

/**
 * Whether a page that asks for a yes has been in front long enough to take one. Another site can
 * open such a page the moment before a click lands where its button will be; until this is true the
 * button takes none. It starts again each time the page comes back to the front.
 */
export function useArmed(): boolean {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const settle = () => {
      clearTimeout(timer)
      setArmed(false)
      if (document.visibilityState === 'visible') timer = setTimeout(() => setArmed(true), SETTLE_MS)
    }
    settle()
    window.addEventListener('focus', settle)
    document.addEventListener('visibilitychange', settle)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', settle)
      document.removeEventListener('visibilitychange', settle)
    }
  }, [])
  return armed
}
