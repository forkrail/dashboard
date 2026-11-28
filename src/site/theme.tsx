import { useTheme as useDashboardTheme } from '#/lib/theme'

/** The site's view of the dashboard's theme: one light/dark switch for both. */
export function useTheme() {
  const t = useDashboardTheme()
  return { theme: t.resolved, toggleTheme: t.toggle }
}
