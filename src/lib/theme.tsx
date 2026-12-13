import {
  createContext,
  use,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export type Theme = 'light' | 'dark' | 'system'
export type ThemeScope = 'dashboard' | 'site'

/** Stored per browser: the dashboard and the public site keep their own choice. */
const STORAGE_KEYS: Record<ThemeScope, string> = {
  dashboard: 'forkrail-theme',
  site: 'forkrail-site-theme',
}

/**
 * What a first visit gets, whatever the OS is set to: the dashboard opens in
 * dark mode where the lamps read best, while the public website opens in crisp
 * light mode. Once someone flips the switch, their choice is stored and wins
 * on every visit after.
 */
const DEFAULT_THEMES: Record<ThemeScope, Theme> = {
  dashboard: 'dark',
  site: 'light',
}

/**
 * Runs before paint so the page never flashes the wrong paper.
 * Kept as a string because it has to be inlined into the document head.
 */
export function getThemeInitScript(scope: ThemeScope = 'dashboard') {
  const key = STORAGE_KEYS[scope]
  const fallback = DEFAULT_THEMES[scope]
  return `(function(){try{var t=localStorage.getItem('${key}')||'${fallback}';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`
}

export const themeInitScript = getThemeInitScript('dashboard')

type ThemeContextValue = {
  theme: Theme
  resolved: 'light' | 'dark'
  setTheme: (t: Theme) => void
  toggle: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

/**
 * Buttons and rows fade their colours on hover; left on, those fades also run
 * when the palette flips, so parts of the page arrive late. Switch every
 * transition off for the flip, paint, then hand them back.
 */
function repaintAtOnce(flip: () => void) {
  const off = document.createElement('style')
  off.textContent = '*,*::before,*::after{transition:none!important}'
  document.head.append(off)
  flip()
  void getComputedStyle(document.body).color
  // A timer, not a frame: frames never come in a hidden tab, and the style would stay.
  setTimeout(() => off.remove(), 1)
}

function systemDark() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function ThemeProvider({ scope = 'dashboard', children }: { scope?: ThemeScope; children: ReactNode }) {
  const storageKey = STORAGE_KEYS[scope]
  const defaultTheme = DEFAULT_THEMES[scope]
  const [theme, setThemeState] = useState<Theme>(defaultTheme)
  const [resolved, setResolved] = useState<'light' | 'dark'>(defaultTheme === 'dark' ? 'dark' : 'light')

  const apply = useCallback((next: Theme) => {
    const dark = next === 'dark' || (next === 'system' && systemDark())
    repaintAtOnce(() => document.documentElement.classList.toggle('dark', dark))
    setResolved(dark ? 'dark' : 'light')
  }, [])

  // Adopt whatever the pre-paint script already decided (and re-sync if scope changes).
  useEffect(() => {
    let stored: Theme = defaultTheme
    try {
      stored = (localStorage.getItem(storageKey) as Theme | null) ?? defaultTheme
    } catch {
      /* storage blocked: stay on the default */
    }
    setThemeState(stored)
    const dark = stored === 'dark' || (stored === 'system' && systemDark())
    if (document.documentElement.classList.contains('dark') !== dark) {
      repaintAtOnce(() => document.documentElement.classList.toggle('dark', dark))
    }
    setResolved(dark ? 'dark' : 'light')
  }, [storageKey, defaultTheme])

  const setTheme = useCallback(
    (next: Theme) => {
      setThemeState(next)
      try {
        localStorage.setItem(storageKey, next)
      } catch {
        /* private mode: the choice just won't outlive the tab */
      }
      apply(next)
    },
    [storageKey, apply],
  )

  // Follow the OS while the choice is "system".
  useEffect(() => {
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => apply('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme, apply])

  const toggle = useCallback(() => {
    setTheme(resolved === 'dark' ? 'light' : 'dark')
  }, [resolved, setTheme])

  return (
    <ThemeContext value={{ theme, resolved, setTheme, toggle }}>
      {children}
    </ThemeContext>
  )
}

export function useTheme() {
  const ctx = use(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>')
  return ctx
}
