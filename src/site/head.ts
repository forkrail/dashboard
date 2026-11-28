/** The public pages' head: indexable (the dashboard's root says noindex), with a title and summary. */
export function siteHead(title = 'forkrail: the open-source alternative to Vercel and Netlify, on your own AWS', description?: string) {
  return {
    meta: [
      { title },
      { name: 'robots', content: 'index, follow' },
      {
        name: 'description',
        content:
          description ??
          'Free, open-source hosting for websites and APIs that runs in your own AWS account: git deploys, preview URLs, instant rollbacks, a firewall and spend limits, billed by AWS at cost.',
      },
    ],
  }
}
