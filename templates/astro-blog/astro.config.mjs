import { defineConfig } from 'astro/config'

// The site's own address, for the RSS feed's links: its production address when built here.
const production = process.env.VERCEL_PROJECT_PRODUCTION_URL

export default defineConfig({
  site: production ? `https://${production}` : 'http://localhost:4321',
})
