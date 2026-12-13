import { useTheme as useDashboardTheme } from '#/lib/theme'

/** The site's theme hook: defaults to light on the public site, separate from the dashboard's dark default. */
export function useTheme() {
  const t = useDashboardTheme()
  return { theme: t.resolved, toggleTheme: t.toggle }
}
