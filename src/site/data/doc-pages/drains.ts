/*
 * The page about drains, at /docs/drains, after the Monitor pages (../docs.ts): sending a
 * project's logs or Web Analytics events to your own endpoint, in Vercel's shapes and with its
 * signature. The numbers are the router's (forkrail `crates/router/src/drains.rs`,
 * `crates/common/src/drains.rs`).
 */

import type { DocPage } from './types'
import { MAX_DRAINS, MAX_HEADERS } from '#/lib/drains'

const LOG_RECORD = `{
  "id": "1b6e2f0c9a4d8e71",
  "deploymentId": "8f3a91c2",
  "source": "lambda",
  "host": "shop.example.com",
  "timestamp": 1798069510947,
  "projectId": "shop",
  "projectName": "shop",
  "level": "info",
  "message": "GET /api/cart 200",
  "path": "/api/cart",
  "statusCode": 200,
  "requestId": "1b6e2f0c9a4d8e71",
  "environment": "production",
  "executionRegion": "iad1",
  "proxy": {
    "timestamp": 1798069510902,
    "method": "GET",
    "host": "shop.example.com",
    "path": "/api/cart?item=3",
    "userAgent": ["Mozilla/5.0 …"],
    "region": "iad1",
    "statusCode": 200,
    "clientIp": "203.0.113.7",
    "scheme": "https"
  }
}`

const ANALYTICS_RECORD = `{
  "schema": "vercel.analytics.v2",
  "eventType": "pageview",
  "timestamp": 1798069510947,
  "projectId": "shop",
  "deviceId": 4192837465,
  "origin": "https://shop.example.com",
  "path": "/pricing",
  "referrer": "https://news.example.org",
  "country": "DE",
  "osName": "macOS",
  "clientName": "Safari",
  "clientType": "browser",
  "deviceType": "desktop",
  "vercelEnvironment": "production",
  "vercelUrl": "shop.example.com"
}`

const VERIFY = `import { createHmac, timingSafeEqual } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

export async function POST(request: Request) {
  let body = Buffer.from(await request.arrayBuffer())
  if (request.headers.get('content-encoding') === 'gzip') body = gunzipSync(body)
  const expected = createHmac('sha1', process.env.DRAIN_SECRET!).update(body).digest()
  const given = Buffer.from(request.headers.get('x-vercel-signature') ?? '', 'hex')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response('Bad signature', { status: 403 })
  }
  const records = JSON.parse(body.toString()) // NDJSON: one JSON value a line
  // …
  return new Response(null, { status: 200 })
}`

export const DRAINS_PAGE: DocPage = {
  slug: 'drains',
  category: 'Monitor',
  title: 'Drains',
  seoTitle: 'Drains: send logs and analytics to your own endpoint',
  summary: 'Send a project’s logs or Web Analytics events to your own HTTPS endpoint as they happen. Records use Vercel’s drain format, so receivers written for Vercel’s drains work unchanged.',
  description: 'How drains work: log and Web Analytics drains, record shapes, the signature, retries, limits and what they cost.',
  sections: [
    {
      id: 'how-it-works',
      title: 'How it works',
      blocks: [
        {
          type: 'p',
          text: 'A drain belongs to a project. It sends one type of data to one endpoint, within a few seconds of it happening, as HTTPS POST requests of up to 1 MB each.',
        },
        {
          type: 'table',
          headers: ['Type', 'What it sends'],
          rows: [
            ['Logs', 'A record for each request, each line your functions print, and each line of a build.'],
            ['Web Analytics', 'Each page view and custom event your sites send to Web Analytics.'],
          ],
        },
        {
          type: 'callout',
          tone: 'note',
          title: 'What it costs',
          body: 'What a drain sends is outgoing data from your routers, counted in spend with the project’s other traffic, retries and tests included. A project paused by its budget sends nothing until it’s resumed.',
        },
      ],
    },
    {
      id: 'add',
      title: 'Add a drain',
      blocks: [
        {
          type: 'steps',
          items: [
            { title: 'Open the project’s settings', text: 'Go to **Settings → Drains** and choose **Add drain**.' },
            { title: 'Choose the data', text: '**Logs** or **Web Analytics**.' },
            { title: 'Configure it', text: 'Pick the sources (for logs), the environments, and a sampling rate if you don’t need everything.' },
            { title: 'Set the destination', text: 'Your endpoint’s HTTPS URL, JSON or NDJSON, gzip if your endpoint takes it, and any headers it needs. Put an API key in a header rather than the URL: header values are kept encrypted.' },
          ],
        },
        {
          type: 'p',
          text: 'The drain’s signing secret is shown once, when it’s added. A test record is sent at once, and **Send test** sends another whenever you like.',
        },
      ],
    },
    {
      id: 'logs',
      title: 'Log records',
      blocks: [
        {
          type: 'p',
          text: 'A request’s record has its details under `proxy`. A line a function printed has `type` `stdout` or `stderr` and the `requestId` of its request. A build’s line has `buildId`.',
        },
        { type: 'code', title: 'A request', language: 'json', code: LOG_RECORD },
        {
          type: 'table',
          headers: ['Source', 'What it is'],
          rows: [
            ['`lambda`', 'Requests to functions, and what they print'],
            ['`static`', 'Files and cached pages'],
            ['`external`', 'Requests sent on to another site by a rewrite'],
            ['`redirect`', 'Requests a redirect answered'],
            ['`firewall`', 'Requests the firewall denied, challenged or rate limited'],
            ['`build`', 'Build output'],
          ],
        },
        {
          type: 'p',
          text: 'Sampling keeps a share of requests, and a kept request’s lines go with it. Requests the CDN in front of your routers answers from its own cache never reach a router, so they aren’t sent.',
        },
      ],
    },
    {
      id: 'analytics',
      title: 'Web Analytics records',
      blocks: [
        { type: 'p', text: 'Events have `eventName` and, when given, `eventData` as a JSON string. `deviceId` is the day’s visitor number: it changes each day, and no cookie is used.' },
        { type: 'code', title: 'A page view', language: 'json', code: ANALYTICS_RECORD },
      ],
    },
    {
      id: 'signature',
      title: 'Check the signature',
      blocks: [
        {
          type: 'p',
          text: 'Each request carries `x-vercel-signature`: the HMAC-SHA1 of the body, in hex, keyed with the drain’s signing secret. With gzip on, it’s of the body before compression. `x-forkrail-signature` carries the same value.',
        },
        { type: 'code', title: 'app/api/drain/route.ts', language: 'ts', code: VERIFY },
        {
          type: 'table',
          headers: ['Header', 'Value'],
          rows: [
            ['`content-type`', '`application/json` or `application/x-ndjson`'],
            ['`content-encoding`', '`gzip`, when it’s on'],
            ['`user-agent`', '`ForkrailDrain/1.0 (+https://forkrail.com/docs/drains)`'],
            ['`x-forkrail-drain`', 'The drain’s id'],
          ],
        },
      ],
    },
    {
      id: 'delivery',
      title: 'Delivery',
      blocks: [
        {
          type: 'list',
          items: [
            'Answer with any 2xx status within 15 seconds.',
            'A request that gets no answer, a 408, a 429 or a 5xx is sent again after 1 second, then after 5. After that it’s dropped and shown on the drain as failing.',
            'If your endpoint falls behind, up to 16 MB waits for it. Records past that are dropped and counted on the drain.',
            'A drain whose endpoint is served by the same project sends nothing, so it can’t loop.',
            'Endpoints must be public: private and internal addresses are refused.',
          ],
        },
      ],
    },
    {
      id: 'limits',
      title: 'Limits and cost',
      blocks: [
        {
          type: 'table',
          headers: ['', 'Limit'],
          rows: [
            ['Drains', `${MAX_DRAINS} a project`],
            ['Custom headers', `${MAX_HEADERS} a drain`],
            ['Request size', 'Up to 1 MB'],
          ],
        },
        {
          type: 'p',
          text: 'What drains send shows on the Usage page as the project’s outgoing data. While a drain takes build logs, one router reads them every 2 seconds and keeps its place in your install’s storage: about $0.45 a month in storage requests.',
        },
      ],
    },
  ],
}
