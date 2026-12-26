/*
 * The page about Queues and workflows, at /docs/queues, after the Functions pages
 * (src/site/data/docs.ts): apps that use `@vercel/queue` or the Workflow SDK run
 * unchanged, how a message is delivered and retried, the limits, what the
 * dashboard and the CLI show, and what it costs in your AWS account. The numbers
 * are the router's (crates/common/src/queue.rs, crates/router/src/queue.rs).
 */

import type { DocPage } from './types'

export const QUEUES_PAGE: DocPage = {
  slug: 'queues',
  category: 'Functions',
  title: 'Queues and workflows',
  nav: 'Queues and workflows',
  seoTitle: 'Queues and workflows: @vercel/queue and the Workflow SDK',
  summary: 'Send messages from your app and have a route take them in the background, with retries, or run durable workflows. Apps that use @vercel/queue or the Workflow SDK run unchanged.',
  description: 'How Queues and the Workflow SDK work on forkrail: sending with @vercel/queue, consumer routes in vercel.json, retries, limits, workflow runs and costs.',
  sections: [
    {
      id: 'how-it-works',
      title: 'How it works',
      blocks: [
        {
          type: 'p',
          text: 'Your app sends a message to a topic. Each route that consumes the topic gets its own copy, as a POST request, and answers it like any other request. A failed delivery is tried again after a delay. The messages stay in your own AWS account.',
        },
        {
          type: 'list',
          items: [
            'Apps that use `@vercel/queue` or `workflow` need no changes and no keys.',
            'Consumer routes are private: visitors get a 404 from them.',
            'A delivery runs as a function request, with its logs, and costs what one costs.',
            'A deployment only ever gets its own project’s messages.',
          ],
        },
      ],
    },
    {
      id: 'send',
      title: 'Send a message',
      blocks: [
        {
          type: 'code',
          language: 'ts',
          code: "import { send } from '@vercel/queue'\n\nawait send('orders', { orderId: 'ord_123' })",
        },
        {
          type: 'p',
          text: 'Options such as a delay, an idempotency key or a retention time work as they do on Vercel.',
        },
      ],
    },
    {
      id: 'consume',
      title: 'Take messages in a route',
      blocks: [
        {
          type: 'p',
          text: 'Set the route’s trigger in `vercel.json`. Each new deployment reads it. A framework whose build writes queue triggers itself needs nothing here.',
        },
        {
          type: 'code',
          language: 'json',
          code: '{\n  "functions": {\n    "app/api/orders/route.ts": {\n      "experimentalTriggers": [\n        {\n          "type": "queue/v2beta",\n          "topic": "orders",\n          "retryAfterSeconds": 30,\n          "maxDeliveries": 5,\n          "maxConcurrency": 10\n        }\n      ]\n    }\n  }\n}',
        },
        {
          type: 'code',
          language: 'ts',
          code: "import { handleCallback } from '@vercel/queue'\n\nexport const POST = handleCallback(async (message, metadata) => {\n  await fulfil(message.orderId)\n})",
        },
        {
          type: 'table',
          headers: ['Setting', 'What it does'],
          rows: [
            ['`topic`', 'The topic it takes. A name ending in `*` takes every topic that starts with it.'],
            ['`retryAfterSeconds`', 'How long a failed delivery waits before it’s tried again. 60 seconds if not set.'],
            ['`initialDelaySeconds`', 'How long a new message waits before its first delivery.'],
            ['`maxDeliveries`', 'Tries before the message is given up on. Without it, a message is tried until its retention ends.'],
            ['`maxConcurrency`', 'Deliveries to this route at once, at most.'],
          ],
        },
      ],
    },
    {
      id: 'retries',
      title: 'Retries and messages given up on',
      blocks: [
        {
          type: 'p',
          text: 'A delivery fails when the route answers with an error, times out, or its function crashes. After 32 tries the wait grows on each try, up to an hour.',
        },
        {
          type: 'p',
          text: 'A message given up on is kept for 7 days. Open **Workflows**, then **Queues**, then the topic, to see why each one failed and send it again once the problem is fixed. From a terminal: `forkrail queues inspect PROJECT TOPIC`, then `forkrail queues resend PROJECT TOPIC --all`.',
        },
      ],
    },
    {
      id: 'workflows',
      title: 'Workflows',
      blocks: [
        {
          type: 'p',
          text: 'Functions marked `\'use workflow\'` from the `workflow` package (4 and later) run as durable workflows: each step, sleep and hook is kept, so a run survives deploys and picks up where it was. There is nothing to set: forkrail gives the SDK its own backend, and the build adds the route the SDK needs. An app that sets `WORKFLOW_TARGET_WORLD` itself keeps the backend it names.',
        },
        {
          type: 'code',
          language: 'ts',
          code: "import { sleep } from 'workflow'\n\nexport async function welcome(email: string) {\n  'use workflow'\n  await sendEmail(email, 'welcome')\n  await sleep('3 days')\n  await sendEmail(email, 'tips')\n}\n\nasync function sendEmail(to: string, kind: string) {\n  'use step'\n  // ...\n}",
        },
        {
          type: 'list',
          items: [
            'The **Workflows** page lists a project’s runs of the last 30 days. A run’s page shows each step with its tries, and can cancel it or run it again.',
            'A run’s data is kept until 7 days after it ends. A deployment that runs are still waiting on is kept until they end.',
            'Deleting a project deletes its runs that haven’t ended.',
          ],
        },
        {
          type: 'code',
          language: 'bash',
          code: 'forkrail workflows ls my-app --status failed\nforkrail workflows inspect my-app wrun_01K…\nforkrail workflows cancel my-app wrun_01K…   # or rerun',
        },
      ],
    },
    {
      id: 'limits',
      title: 'Limits',
      blocks: [
        {
          type: 'table',
          headers: ['', 'Limit'],
          rows: [
            ['Message size', '100 MB'],
            ['Retention', '60 seconds to 7 days, 24 hours if not set'],
            ['Delay', 'Up to 7 days, and no longer than the retention'],
            ['Consumers', '100 a deployment'],
            ['Topics', 'No limit'],
          ],
        },
        {
          type: 'p',
          text: 'Every delivery runs a function. A new AWS account may run only 10 functions at once in a region: past that, deliveries wait and are tried again, and the topic’s last error says so. The dashboard’s **Infrastructure** page shows the limit and asks AWS for more (Service Quotas, Lambda, Concurrent executions).',
        },
      ],
    },
    {
      id: 'costs',
      title: 'What it costs',
      blocks: [
        {
          type: 'p',
          text: 'Queues and workflows use AWS’s own services in your account, at AWS’s prices, and spend budgets count them with everything else: about $0.40 per million queue requests (each 64 KB of a message counts as one), $1 per million messages held for later, and a few cents for the tables and storage of most apps. The routes that take deliveries cost what any function request costs.',
        },
        {
          type: 'p',
          text: 'While no deployment takes messages, nothing polls the queue, so an install whose apps don’t use queues pays nothing for them.',
        },
      ],
    },
  ],
}
