import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

// The server bundle's warnings that say nothing here. MODULE_LEVEL_DIRECTIVE is one warning of ten lines for every
// library file that starts with "use client" (TanStack's router and query), most of a build's log: the directive only
// matters to React Server Components, which this app doesn't use. The rest are the ones Nitro itself leaves out.
const QUIET = new Set(['MODULE_LEVEL_DIRECTIVE', 'EVAL', 'CIRCULAR_DEPENDENCY', 'THIS_IS_UNDEFINED', 'EMPTY_BUNDLE'])

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // In development, transform the pages before the first click asks for them.
  server: { warmup: { clientFiles: ['./src/routes/**/*.tsx', './src/components/**/*.tsx'] } },
  plugins: [
    nitro({ rolldownConfig: { onwarn: (warning, warn) => void (QUIET.has(warning.code ?? '') || warn(warning)) } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})
