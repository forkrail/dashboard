/** Imports as the build reads them (`#/lib/x`, `./x`, both without `.ts`), for tests of files that write them so. */
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const src = new URL('../src/', import.meta.url)

registerHooks({
  resolve(specifier, context, next) {
    const from = context.parentURL ?? ''
    if (!from.startsWith(src.href)) return next(specifier, context)
    const own = specifier.startsWith('#/') ? new URL(specifier.slice(2), src) : /^\.\.?\//.test(specifier) ? new URL(specifier, from) : null
    const file = own && [own.href, `${own.href}.ts`, `${own.href}/index.ts`].find((f) => /\.\w+$/.test(f) && existsSync(fileURLToPath(f)))
    return next(file || specifier, context)
  },
})
