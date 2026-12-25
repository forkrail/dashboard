export type SupportState = 'yes' | 'no' | 'partial'

export type ComparisonCategory = 'Ownership and billing' | 'Running your apps' | 'Frameworks and config' | 'Safety and team'

export type ComparisonRow = {
  category: ComparisonCategory
  feature: string
  forkrail: string
  forkrailState: SupportState
  competitor: string
  competitorState: SupportState
}

export type ComparisonSummary = {
  slug: 'vercel' | 'netlify' | 'aws-diy'
  /** the other option's name, as used in sentences */
  name: string
  /** one line for the list of comparisons */
  tagline: string
  /** the page's headline */
  headline: string
  /** two or three plain sentences: what is the same, what is different */
  verdict: string
  competitorType: string
  facts: { label: string; forkrail: string; competitor: string }[]
  rows: ComparisonRow[]
  chooseForkrail: string[]
  chooseCompetitor: string[]
}

export const COMPARISON_CATEGORIES: ComparisonCategory[] = [
  'Ownership and billing',
  'Running your apps',
  'Frameworks and config',
  'Safety and team',
]

export const COMPARISONS: ComparisonSummary[] = [
  {
    slug: 'vercel',
    name: 'Vercel',
    tagline: 'The same workflow and config, running in your own AWS account.',
    headline: 'Everything you use Vercel for, in your own AWS account.',
    verdict:
      'The workflow is the same: push to GitHub, get a preview URL, promote to production, roll back in seconds. The difference is where it runs. With forkrail, your apps, logs and secrets live in your AWS account, and AWS bills you directly.',
    competitorType: 'Managed hosting platform',
    facts: [
      { label: 'Where your apps run', forkrail: 'Your own AWS account', competitor: 'Vercel’s cloud' },
      { label: 'Who bills you', forkrail: 'AWS, at AWS prices', competitor: 'Vercel, per seat and per use' },
      { label: 'Where logs and secrets live', forkrail: 'In your account, under your keys', competitor: 'In Vercel’s cloud' },
      { label: 'Config you bring', forkrail: 'Your vercel.json, as it is', competitor: 'vercel.json' },
    ],
    rows: [
      {
        category: 'Ownership and billing',
        feature: 'Where apps run',
        forkrail: 'In your AWS account',
        forkrailState: 'yes',
        competitor: 'In Vercel’s shared cloud',
        competitorState: 'no',
      },
      {
        category: 'Ownership and billing',
        feature: 'Billing',
        forkrail: 'AWS bills you, with no markup; your AWS credits apply',
        forkrailState: 'yes',
        competitor: 'Vercel bills you; AWS credits don’t apply',
        competitorState: 'partial',
      },
      {
        category: 'Ownership and billing',
        feature: 'Logs and secrets',
        forkrail: 'Stay in your account, encrypted with your own AWS keys',
        forkrailState: 'yes',
        competitor: 'Kept in Vercel’s cloud unless you send them elsewhere',
        competitorState: 'partial',
      },
      {
        category: 'Running your apps',
        feature: 'Many requests on one function',
        forkrail: 'Up to 10 requests share one warm function',
        forkrailState: 'yes',
        competitor: 'Functions can share instances across requests',
        competitorState: 'yes',
      },
      {
        category: 'Running your apps',
        feature: 'Previews and rollbacks',
        forkrail: 'A URL for every branch; roll back in about 5 seconds',
        forkrailState: 'yes',
        competitor: 'A URL for every branch; instant rollback',
        competitorState: 'yes',
      },
      {
        category: 'Running your apps',
        feature: 'Close to your AWS databases',
        forkrail: 'Runs in the same AWS account as RDS, DynamoDB or SQS',
        forkrailState: 'yes',
        competitor: 'Reaches them over the internet or extra network setup',
        competitorState: 'partial',
      },
      {
        category: 'Frameworks and config',
        feature: 'SvelteKit, Astro, Nuxt, Remix and more',
        forkrail: 'Built with the same adapters and vercel.json you use now',
        forkrailState: 'yes',
        competitor: 'Supported',
        competitorState: 'yes',
      },
      {
        category: 'Frameworks and config',
        feature: 'Next.js',
        forkrail: 'Works, nothing added to next.config',
        forkrailState: 'yes',
        competitor: 'Fully supported (they make it)',
        competitorState: 'yes',
      },
      {
        category: 'Frameworks and config',
        feature: 'Python, Node, Go and Rust APIs',
        forkrail: 'FastAPI, Django, Flask, Express, Hono, Go, Rust and api/ functions',
        forkrailState: 'yes',
        competitor: 'Supported',
        competitorState: 'yes',
      },
      {
        category: 'Safety and team',
        feature: 'Spend limits',
        forkrail: 'Metered as it happens; a project pauses at its budget',
        forkrailState: 'yes',
        competitor: 'Alerts and pauses, checked periodically',
        competitorState: 'partial',
      },
      {
        category: 'Safety and team',
        feature: 'Firewall',
        forkrail: 'Custom rules, IP blocks, rate limits and attack mode',
        forkrailState: 'yes',
        competitor: 'Custom rules, rate limits and attack mode',
        competitorState: 'yes',
      },
      {
        category: 'Safety and team',
        feature: 'Team access',
        forkrail: 'GitHub sign-in with roles; no AWS access needed; no seat fees',
        forkrailState: 'yes',
        competitor: 'Team sign-in with roles; paid per seat',
        competitorState: 'yes',
      },
    ],
    chooseForkrail: [
      'Your apps, logs and secrets must stay in your own AWS account.',
      'Your databases or queues are already on AWS and you want one bill.',
      'You deploy SvelteKit, Astro, Nuxt, TanStack Start, React Router, Remix, Vite or Python, Node, Go and Rust APIs.',
      'You want a hard monthly spend limit that pauses a project, not just an alert.',
    ],
    chooseCompetitor: [
      'You need every new Next.js feature in production the day it ships.',
      'You don’t want anything running in an AWS account of your own.',
      'You rely on storage products that only exist inside Vercel.',
    ],
  },
  {
    slug: 'netlify',
    name: 'Netlify',
    tagline: 'Git deploys and previews, plus Python and Node APIs, in your own AWS account.',
    headline: 'Netlify’s git-to-URL workflow, in your own AWS account.',
    verdict:
      'Push to GitHub and get a preview link, just like Netlify. forkrail also runs full Python and Node APIs next to your sites, packs requests onto shared functions, and bills through your own AWS account.',
    competitorType: 'Managed web and functions platform',
    facts: [
      { label: 'Where your apps run', forkrail: 'Your own AWS account', competitor: 'Netlify’s cloud' },
      { label: 'Who bills you', forkrail: 'AWS, at AWS prices', competitor: 'Netlify, by plan and usage' },
      { label: 'APIs you can run', forkrail: 'Python, Node, Go and Rust', competitor: 'Mostly JavaScript and Go functions' },
      { label: 'Config you bring', forkrail: 'vercel.json and framework adapters', competitor: 'netlify.toml and Netlify plugins' },
    ],
    rows: [
      {
        category: 'Ownership and billing',
        feature: 'Where apps run',
        forkrail: 'Everything runs in your AWS account',
        forkrailState: 'yes',
        competitor: 'In Netlify’s shared cloud',
        competitorState: 'no',
      },
      {
        category: 'Ownership and billing',
        feature: 'Billing',
        forkrail: 'AWS prices, no seat fees',
        forkrailState: 'yes',
        competitor: 'Per seat, build minutes, bandwidth and invocations',
        competitorState: 'partial',
      },
      {
        category: 'Running your apps',
        feature: 'Many requests on one function',
        forkrail: 'Up to 10 requests share one warm function',
        forkrailState: 'yes',
        competitor: 'One request per function',
        competitorState: 'no',
      },
      {
        category: 'Running your apps',
        feature: 'Previews and rollbacks',
        forkrail: 'A URL for every branch; roll back in about 5 seconds',
        forkrailState: 'yes',
        competitor: 'Deploy previews per pull request; instant rollback',
        competitorState: 'yes',
      },
      {
        category: 'Frameworks and config',
        feature: 'Python APIs',
        forkrail: 'FastAPI, Django and Flask',
        forkrailState: 'yes',
        competitor: 'No Python functions',
        competitorState: 'no',
      },
      {
        category: 'Frameworks and config',
        feature: 'SvelteKit, Astro, Nuxt, Remix and more',
        forkrail: 'Built with the adapters you already use',
        forkrailState: 'yes',
        competitor: 'Supported with Netlify’s own adapters',
        competitorState: 'yes',
      },
      {
        category: 'Safety and team',
        feature: 'Spend limits',
        forkrail: 'A project pauses when it reaches its budget',
        forkrailState: 'yes',
        competitor: 'Usage alerts',
        competitorState: 'partial',
      },
      {
        category: 'Safety and team',
        feature: 'Logs and firewall',
        forkrail: 'Searchable request logs, metrics, custom firewall rules',
        forkrailState: 'yes',
        competitor: 'Function logs; advanced firewall on higher plans',
        competitorState: 'partial',
      },
    ],
    chooseForkrail: [
      'You want your sites and your Python or Node APIs in one place, in your AWS account.',
      'Your projects already use vercel.json rather than netlify.toml.',
      'Your APIs mostly wait on databases or other services, so sharing functions saves money.',
    ],
    chooseCompetitor: [
      'You use Netlify Forms, Identity or Blobs.',
      'You don’t want anything running in an AWS account of your own.',
    ],
  },
  {
    slug: 'aws-diy',
    name: 'AWS on your own',
    tagline: 'The same AWS account and bill, without building and maintaining the platform yourself.',
    headline: 'Your AWS, without building a hosting platform first.',
    verdict:
      'Teams that leave a hosting platform for plain AWS often end up maintaining CloudFront, API Gateway, Terraform and CI scripts by hand. forkrail runs in the same AWS account and gives you previews, logs, rollbacks and limits out of the box.',
    competitorType: 'Building it yourself with CDK, Terraform, CloudFront and API Gateway',
    facts: [
      { label: 'Where your apps run', forkrail: 'Your own AWS account', competitor: 'Your own AWS account' },
      { label: 'Who bills you', forkrail: 'AWS', competitor: 'AWS' },
      { label: 'Work to keep it running', forkrail: 'Installed once, nothing per project', competitor: 'Infrastructure code and CI for every project' },
      { label: 'What developers see', forkrail: 'A dashboard with previews, logs and rollbacks', competitor: 'CI logs and the AWS console' },
    ],
    rows: [
      {
        category: 'Ownership and billing',
        feature: 'Account and billing',
        forkrail: 'Your account, your AWS bill',
        forkrailState: 'yes',
        competitor: 'Your account, your AWS bill',
        competitorState: 'yes',
      },
      {
        category: 'Running your apps',
        feature: 'Many requests on one function',
        forkrail: 'Up to 10 requests share one warm function',
        forkrailState: 'yes',
        competitor: 'One request per Lambda function',
        competitorState: 'no',
      },
      {
        category: 'Running your apps',
        feature: 'More than one region',
        forkrail: 'Run in the regions you choose, behind one address',
        forkrailState: 'yes',
        competitor: 'You build the failover, certificates and caching yourself',
        competitorState: 'partial',
      },
      {
        category: 'Running your apps',
        feature: 'Preview URLs for branches',
        forkrail: 'Automatic, with a comment on every pull request',
        forkrailState: 'yes',
        competitor: 'You script stacks, DNS and cleanup in CI',
        competitorState: 'no',
      },
      {
        category: 'Frameworks and config',
        feature: 'Server rendering, images, middleware',
        forkrail: 'Handled for each framework',
        forkrailState: 'yes',
        competitor: 'Custom setup per framework',
        competitorState: 'partial',
      },
      {
        category: 'Safety and team',
        feature: 'Logs',
        forkrail: 'Every request searchable, with live tail; no CloudWatch bill',
        forkrailState: 'yes',
        competitor: 'CloudWatch logs, function by function',
        competitorState: 'partial',
      },
      {
        category: 'Safety and team',
        feature: 'Spend limits',
        forkrail: 'A project pauses when it reaches its budget',
        forkrailState: 'yes',
        competitor: 'AWS Budgets emails, often hours later',
        competitorState: 'no',
      },
      {
        category: 'Safety and team',
        feature: 'Team access',
        forkrail: 'GitHub sign-in with roles; no AWS access needed',
        forkrailState: 'yes',
        competitor: 'Everyone needs AWS access, or no dashboard',
        competitorState: 'no',
      },
    ],
    chooseForkrail: [
      'Your engineers spend time fixing deploy pipelines instead of shipping.',
      'You want branch previews, live logs, quick rollbacks and team sign-in on top of your AWS.',
      'You want shared functions, spend limits and request logs without building them.',
    ],
    chooseCompetitor: [
      'Your system is mostly non-web workloads: queues, streams, batch jobs, GPUs.',
      'You have a platform team whose job is maintaining your own AWS tooling.',
    ],
  },
]

export function getComparison(slug: string | undefined): ComparisonSummary | undefined {
  return COMPARISONS.find((c) => c.slug === slug)
}
