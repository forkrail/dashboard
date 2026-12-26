import type { DocPage } from './types'

export const FUNCTION_PAGES: DocPage[] = [
  {
    slug: 'functions',
    category: 'Functions',
    title: 'Function settings',
    seoTitle: 'Function memory, timeouts, keep warm and limits',
    summary:
      'Memory, maximum duration, keep warm, worker caps and IAM roles: what each setting does, where to set it, and what it costs.',
    description:
      'Configure forkrail functions on AWS Lambda: memory and CPU, maxDuration, keep warm, worker caps, IAM roles for AWS access, and request size limits.',
    sections: [
      {
        id: 'settings',
        title: 'The settings',
        blocks: [
          {
            type: 'table',
            headers: ['Setting', 'Default', 'Range', 'Applies'],
            rows: [
              ['Memory', '640 MB', '128 to 10,240 MB', 'Next deploy or redeploy'],
              ['Max duration', '300 seconds', '1 to 900 seconds', 'Next deploy or redeploy'],
              ['Concurrent compute', 'On', 'On or off', 'Next deploy or redeploy'],
              ['Max requests per instance', '10', '2 to 50 on each worker', 'Within seconds'],
              ['Keep warm', 'Off', '0 to 20 environments per region, or automatic', 'Within seconds'],
              ['Max workers', 'No cap', '1 to 1,000 per deployment', 'Within seconds'],
              ['Regions', 'Your install’s region', 'Any of 20 AWS regions', 'Next deploy or redeploy'],
            ],
          },
          {
            type: 'p',
            text: 'Change them under the project’s **Settings → Functions**, or from the CLI:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail project my-api                                   # show the settings
forkrail project my-api --memory 1024 --max-duration 60    # 'default' clears one
forkrail project my-api --concurrent false                 # one request per worker
forkrail project my-api --keep-warm 2                      # or auto, or 0`,
          },
        ],
      },
      {
        id: 'precedence',
        title: 'Which value wins',
        blocks: [
          {
            type: 'p',
            text: 'For memory, max duration and concurrent compute, the first of these that sets a value wins:',
          },
          {
            type: 'list',
            ordered: true,
            items: [
              'The deploy’s own flag: `forkrail deploy --memory 1024` (that deployment only; a redeploy doesn’t keep it).',
              'The deployment’s `vercel.json`: `functions` patterns and `fluid`.',
              'The project’s settings.',
              'forkrail’s defaults: 640 MB, 300 seconds, concurrent compute on.',
            ],
          },
          {
            type: 'code',
            title: 'vercel.json',
            language: 'json',
            code: `{
  "functions": {
    "api/**/*.py": { "memory": 1024, "maxDuration": 60 },
    "api/report.ts": { "maxDuration": 300 }
  }
}`,
          },
          {
            type: 'p',
            text: 'All of a deployment’s functions run in one Lambda function, which gets the largest memory any of them asks for. Each still keeps its own `maxDuration`, which the router enforces per request.',
          },
        ],
      },
      {
        id: 'memory',
        title: 'Memory and CPU',
        blocks: [
          {
            type: 'p',
            text: 'Memory also buys CPU: Lambda gives a full core at 1,769 MB and a proportional share below that. Lambda bills by memory × time, so the right size depends on what your function spends its time doing.',
          },
          {
            type: 'list',
            items: [
              '**Mostly waiting** on a database or other APIs: small is fine. Such an API runs about as fast at 256 MB as at 640 MB, for 40% of the price.',
              '**CPU-heavy**, like server-side rendering or image work: more memory finishes sooner. 1,024 MB buys 0.58 of a core where 640 MB buys 0.36.',
              'Cold starts don’t get slower at small sizes.',
            ],
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'New AWS accounts',
            body: 'Some new accounts can give a function only 512 MB at first. forkrail sizes every function to fit, the deployment’s log says so, and the dashboard shows the limit under Infrastructure and in Settings → Functions. AWS raises it as the account is used, or sooner through a free support case.',
          },
        ],
      },
      {
        id: 'max-duration',
        title: 'Max duration',
        blocks: [
          {
            type: 'p',
            text: 'A request that runs longer than its function’s `maxDuration` gets `504 FUNCTION_INVOCATION_TIMEOUT` and its stream is cut. The ceiling is 900 seconds (15 minutes), Lambda’s own. Responses stream as they’re written, so a long response starts reaching the visitor right away.',
          },
          {
            type: 'p',
            text: 'Need to keep working after the response? `waitUntil()` from `@vercel/functions` keeps the worker open until the promise settles, as on Vercel.',
          },
        ],
      },
      {
        id: 'keep-warm',
        title: 'Keep warm',
        blocks: [
          {
            type: 'p',
            text: 'Lambda drops an environment after a few idle minutes, and the next request waits for a new one to start (a second or more for a framework’s server). Keep warm has the routers keep a number of environments ready for the project’s production deployment, in every region it runs in, so a request after a quiet spell doesn’t wait.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail project my-app --keep-warm 2       # two environments per region
forkrail project my-app --keep-warm auto    # as many as were busy at once at the last day's peak
forkrail project my-app --keep-warm 0       # off (the default)`,
          },
          {
            type: 'list',
            items: [
              'The router sends a keep-alive every 2 minutes, which never reaches your app. Real traffic counts in its place.',
              'It costs about **$0.011 a month per environment at 1 GB**, shown in the dashboard as you choose.',
              'A deployment with no visitors for 7 days is paused until its next request.',
              'Separately from keep warm, every new production deployment is [warmed before it goes live](/docs/deployments-and-rollbacks#warm-up).',
            ],
          },
        ],
      },
      {
        id: 'max-workers',
        title: 'Workers and AWS concurrency',
        blocks: [
          {
            type: 'p',
            text: 'A deployment may run as many workers as your AWS account’s Lambda concurrency allows, shared with everything else in the account. What counts is requests in flight: 100 requests a second at 1 to 2 seconds each is 100 to 200 at once (fewer workers with concurrent compute). Past the account’s limit, requests wait up to 15 seconds for a worker, then get `503`.',
          },
          {
            type: 'p',
            text: 'Cap one project so it can’t take the whole account:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail limits my-api --max-workers 300   # applies within seconds, no redeploy
forkrail limits my-api                     # show it
forkrail limits my-api --max-workers default`,
          },
          {
            type: 'p',
            text: 'The dashboard’s **Infrastructure** page shows how many functions can run at once in each region. Raise the account’s limit in AWS Service Quotas (Lambda → Concurrent executions).',
          },
        ],
      },
      {
        id: 'iam-role',
        title: 'Calling AWS from your app',
        blocks: [
          {
            type: 'p',
            text: 'On Vercel you’d put access keys in environment variables. Your forkrail app already runs in your AWS account, so give its project an IAM role instead, and the AWS SDK picks it up with no keys at all:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail project my-app --role my-app-role    # by name or ARN; needs the install's AWS credentials
forkrail project my-app --role default        # back to the shared forkrail-worker role`,
          },
          {
            type: 'p',
            text: 'The role applies from the next deploy. It’s the way to reach S3, DynamoDB, SQS, Bedrock or RDS from your app, and replaces Vercel’s OIDC federation.',
          },
        ],
      },
      {
        id: 'requests',
        title: 'Request limits',
        blocks: [
          {
            type: 'list',
            items: [
              '**Request bodies** up to about 4.5 MB, as on Vercel. Larger ones get `413 FUNCTION_PAYLOAD_TOO_LARGE` before any function runs. Responses have no size limit: they stream.',
              '**Headers:** one header over 32 KB gets `494`; more than 500 headers, or about 127.5 KB in all, gets `431`.',
              '**Loops:** when calls between your own deployments nest more than 5 deep, or one chain makes more than 1,000 such calls, the next gets `508 INFINITE_LOOP_DETECTED`. A page calling its own API is never affected.',
            ],
          },
          {
            type: 'p',
            text: 'See [Limits](/docs/limits) and [Error codes](/docs/errors) for the full lists.',
          },
        ],
      },
    ],
  },
  {
    slug: 'function-regions',
    category: 'Functions',
    title: 'Function regions',
    seoTitle: 'Run functions in 20 AWS regions, near your data',
    summary:
      'Run a project’s functions next to its database. Pick one region or several, by Vercel’s names or AWS’s, with no router needed in that region.',
    description:
      'Choose where forkrail functions run: 20 AWS regions with Vercel region codes, several regions per project, how requests reach them, and cross-region cost.',
    sections: [
      {
        id: 'pick',
        title: 'Pick regions',
        blocks: [
          {
            type: 'p',
            text: 'A new project’s functions run in your install’s home region. Pick others where the function’s database or the APIs it calls are, so each call stays short:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail project my-api --regions iad1               # Vercel's names or AWS's (us-east-1)
forkrail project my-api --regions us-east-1,fra1     # several: each visitor gets the nearest
forkrail project my-api --regions default            # no setting: where production runs now`,
          },
          {
            type: 'p',
            text: 'Or in `vercel.json`, which wins over the project’s setting, as on Vercel: `"regions": ["fra1"]`. The dashboard has it under **Settings → Functions → Regions**. It applies from the next deploy or redeploy.',
          },
          {
            type: 'p',
            text: 'The first time a project picks a region, forkrail sets it up: a code bucket and an encryption key there (about $1 a month). `forkrail regions setup eu-central-1` does it ahead of time, and `forkrail regions ls` lists the regions in use.',
          },
        ],
      },
      {
        id: 'available',
        title: 'Available regions',
        blocks: [
          {
            type: 'table',
            headers: ['Vercel code', 'AWS region', 'Location'],
            rows: [
              ['`iad1`', '`us-east-1`', 'Washington, D.C., USA'],
              ['`cle1`', '`us-east-2`', 'Cleveland, USA'],
              ['`sfo1`', '`us-west-1`', 'San Francisco, USA'],
              ['`pdx1`', '`us-west-2`', 'Portland, USA'],
              ['`yul1`', '`ca-central-1`', 'Montréal, Canada'],
              ['`gru1`', '`sa-east-1`', 'São Paulo, Brazil'],
              ['`fra1`', '`eu-central-1`', 'Frankfurt, Germany'],
              ['`dub1`', '`eu-west-1`', 'Dublin, Ireland'],
              ['`lhr1`', '`eu-west-2`', 'London, UK'],
              ['`cdg1`', '`eu-west-3`', 'Paris, France'],
              ['`arn1`', '`eu-north-1`', 'Stockholm, Sweden'],
              ['`bom1`', '`ap-south-1`', 'Mumbai, India'],
              ['`sin1`', '`ap-southeast-1`', 'Singapore'],
              ['`syd1`', '`ap-southeast-2`', 'Sydney, Australia'],
              ['`hnd1`', '`ap-northeast-1`', 'Tokyo, Japan'],
              ['`icn1`', '`ap-northeast-2`', 'Seoul, South Korea'],
              ['`kix1`', '`ap-northeast-3`', 'Osaka, Japan'],
              ['`hkg1`', '`ap-east-1`', 'Hong Kong (opt-in region)'],
              ['`cpt1`', '`af-south-1`', 'Cape Town, South Africa (opt-in region)'],
              ['`dxb1`', '`me-central-1`', 'Dubai, UAE (opt-in region)'],
            ],
          },
          {
            type: 'p',
            text: 'Opt-in regions must be turned on for your AWS account first (AWS console → Account → AWS Regions).',
          },
        ],
      },
      {
        id: 'how-requests-reach-them',
        title: 'How requests reach them',
        blocks: [
          {
            type: 'p',
            text: 'Visitors reach the router. The router runs the function in its own region if the project has one there; otherwise in the nearest region the project picked. In a region with no router, the router invokes the function there directly and the worker dials back to it.',
          },
          {
            type: 'p',
            text: 'Firewall, rate limits, the cache and the access log stay with the router the visitor reached, so a function region changes only where your code runs. Pick one region when the function’s data is in one place (a request’s calls to the database outweigh one hop between regions), and a region near each group of visitors when it isn’t.',
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Cost of crossing regions',
            body: 'Traffic between the router and a function in another region costs from $0.02 per GB, by region, instead of $0.01, and stays on AWS’s own network. Vercel bills the same trip as Fast Origin Transfer. [Spend limits](/docs/spend-budgets) count it.',
          },
        ],
      },
    ],
  },
  {
    slug: 'concurrent-compute',
    category: 'Functions',
    title: 'Concurrent compute',
    seoTitle: 'Concurrent compute: many requests per worker',
    summary:
      'The router sends several requests at once to one warm worker, so an API that spends its time waiting on a database pays for one environment instead of ten.',
    description:
      'How forkrail concurrent compute runs many requests on one Lambda worker, how to set max requests per instance, when to turn it off, and what it saves.',
    sections: [
      {
        id: 'how-it-works',
        title: 'How it works',
        blocks: [
          {
            type: 'p',
            text: 'Classic serverless runs one request per environment. Ten requests in flight means ten environments billed, even when nine of them are waiting on a Postgres query. With concurrent compute (on by default), a running worker takes up to **10 requests at once** over its connection to the router. When every worker is full, the router starts another, as many as traffic needs.',
          },
          {
            type: 'list',
            items: [
              'The router learns how much memory each route’s requests use and adds a request to a busy worker only when it fits.',
              'If a new worker hasn’t connected within about 100 ms, the router starts a second one in parallel, so one slow cold start doesn’t hold a request.',
              'Idle workers retire as soon as keeping them costs more than starting a new one, and every worker is replaced after 13 minutes.',
            ],
          },
          {
            type: 'p',
            text: 'It’s forkrail’s version of what Vercel calls fluid compute, and it reads Vercel’s `fluid` key in `vercel.json`.',
          },
        ],
      },
      {
        id: 'max-requests',
        title: 'Max requests per instance',
        blocks: [
          {
            type: 'p',
            text: 'Ten is the default. Set anywhere from 2 to 50 under **Settings → Functions → Concurrent compute**, where the dashboard offers about one per 50 MB of memory (15 at 768 MB, 50 from 2,560 MB). It applies within seconds, without a redeploy.',
          },
          {
            type: 'code',
            language: 'bash',
            code: `forkrail project my-api --max-inflight 3        # 2 to 50
forkrail project my-api --max-inflight default  # back to 10`,
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'A limit per worker, not per project',
            body: 'This number caps how many requests share **one** worker. It doesn’t limit the project: there’s no cap on requests per second, and when every worker is full the router starts another. How many workers run at once is bounded only by your AWS account’s Lambda concurrency quota (1,000 per region by default, lower on some new accounts; AWS raises it on request), by a cap you choose with [`forkrail limits --max-workers`](/docs/functions#max-workers) (none by default), and by a [spend limit](/docs/spend-budgets) pause. A worker can also take fewer requests than the setting while its CPU is busy.',
          },
          {
            type: 'p',
            text: 'Fewer means fewer requests share each environment and its outbound IP address, and more workers start under load. A Python WSGI app (Flask, Django) runs at most 10 requests at once per worker whatever the setting. An ASGI app (FastAPI) runs `async` routes on one event loop, so a blocking call in one route holds up the others.',
          },
        ],
      },
      {
        id: 'turn-off',
        title: 'One request per worker',
        blocks: [
          {
            type: 'p',
            text: 'Some APIs need each request in its own environment, for strict isolation or so that concurrent requests leave from different IP addresses. Turn concurrent compute off, in order of precedence:',
          },
          {
            type: 'code',
            language: 'bash',
            code: `# For one deploy
forkrail deploy --concurrent false

# In vercel.json (Vercel reads the same key)
#   { "fluid": false }

# As the project's setting
forkrail project my-api --concurrent false`,
          },
          {
            type: 'p',
            text: 'Prefer `vercel.json` or the project setting: a later deploy without the flag would turn concurrent compute back on. The CLI warns when a deploy or promote would replace a one-request-per-worker production deployment with a concurrent one. Off, it bills about what classic Lambda does.',
          },
        ],
      },
      {
        id: 'cost',
        title: 'What it saves',
        blocks: [
          {
            type: 'p',
            text: 'Lambda bills each worker from start to finish. Requests that overlap on one worker share that time:',
          },
          {
            type: 'table',
            headers: ['', 'One request per worker', 'Concurrent compute'],
            rows: [
              ['10 requests, 1 s each, all at once, 640 MB', '10 workers × 1 s = 6.25 GB-s', '1 worker × ~1 s = 0.625 GB-s'],
              ['Invocations', '10', '1'],
              ['Outbound IPs', '10', '1'],
            ],
          },
          {
            type: 'p',
            text: 'The saving is largest for I/O-bound work (APIs calling databases, other APIs or LLMs). CPU-bound requests gain less, because they compete for the same CPU.',
          },
        ],
      },
    ],
  },
  {
    slug: 'websockets',
    category: 'Functions',
    title: 'WebSockets',
    seoTitle: 'WebSockets: real-time connections from your functions',
    summary:
      'Your functions accept WebSocket connections, as they do on Vercel. Apps that use ws, Socket.IO, Hono or upgradeWebSocket() from @vercel/functions run unchanged.',
    description:
      'How WebSockets work on forkrail: Node.js, Next.js and Python examples, reconnects, shared state, how long a socket stays open, limits and what they cost on AWS.',
    sections: [
      {
        id: 'how-it-works',
        title: 'How it works',
        blocks: [
          {
            type: 'p',
            text: 'A browser opens a socket with a `GET` request that asks to upgrade. Before the socket opens, that request goes through everything any request goes through: the firewall and its rate limits, deployment protection, middleware and your routes. Then your function answers it, as your own server would.',
          },
          {
            type: 'list',
            items: [
              'Each socket stays on the function instance that accepted it. One instance holds up to 500 sockets, beside the requests it answers.',
              'The headers and cookies your app sends with its answer reach the visitor, as on any response.',
              'A socket closes at its time limit, so clients reconnect. See [Limits](#limits) and [Reconnects](#reconnects).',
              'Each socket shows in your logs as one request with status `101`, with how long it was open and the bytes it carried.',
            ],
          },
          {
            type: 'callout',
            tone: 'note',
            title: 'Redeploy once',
            body: 'Deployments made before your install had WebSockets answer an upgrade as a plain request. Deploy again to accept sockets.',
          },
        ],
      },
      {
        id: 'node',
        title: 'Node.js',
        blocks: [
          {
            type: 'p',
            text: 'Export your server from a file in `api/`, or run an app that listens on a port. The `ws` package, Socket.IO and the frameworks below work as they are.',
          },
          {
            type: 'code',
            tabs: [
              {
                label: 'ws',
                language: 'ts',
                code: "// api/ws.ts\nimport http from 'node:http'\nimport { WebSocketServer } from 'ws'\n\nconst server = http.createServer()\nconst wss = new WebSocketServer({ server })\n\nwss.on('connection', (ws) => {\n  ws.on('message', (data) => ws.send(data))\n})\n\nexport default server",
              },
              {
                label: 'Express',
                language: 'ts',
                code: "// api/server.ts\nimport { createServer } from 'node:http'\nimport express from 'express'\nimport { WebSocketServer } from 'ws'\n\nconst app = express()\nconst server = createServer(app)\nconst wss = new WebSocketServer({ server })\n\nwss.on('connection', (ws) => {\n  ws.on('message', (data) => ws.send(data))\n})\n\nexport default server",
              },
              {
                label: 'Hono',
                language: 'ts',
                code: "// api/server.ts\nimport { serve, upgradeWebSocket } from '@hono/node-server'\nimport { Hono } from 'hono'\nimport { WebSocketServer } from 'ws'\n\nconst app = new Hono()\n\napp.get(\n  '/api/server',\n  upgradeWebSocket(() => ({\n    onMessage(event, ws) {\n      ws.send(event.data)\n    },\n  })),\n)\n\nconst wss = new WebSocketServer({ noServer: true })\n\nexport default serve({ fetch: app.fetch, websocket: { server: wss } })",
              },
              {
                label: 'Socket.IO',
                language: 'ts',
                code: "// api/socket-io.ts\nimport http from 'node:http'\nimport { Server } from 'socket.io'\n\nconst server = http.createServer()\n// The function's own path: Socket.IO's default, /socket.io, doesn't reach it\nconst io = new Server(server, { path: '/api/socket-io', addTrailingSlash: false })\n\nio.on('connection', (socket) => {\n  socket.on('message', (data) => socket.send(data))\n})\n\nexport default server",
              },
            ],
          },
          {
            type: 'p',
            text: 'Give Socket.IO the function’s own path, on the server and in the client: a path below a function’s file, such as Socket.IO’s default `/socket.io` after it, doesn’t reach the function. An app that listens on its own port keeps the default. Socket.IO clients must use the `websocket` transport, as on Vercel. Socket.IO starts with long polling unless told otherwise, and polling sends each request to whichever instance is free, while an instance knows only its own clients.',
          },
          {
            type: 'code',
            language: 'ts',
            code: "import { io } from 'socket.io-client'\n\nconst socket = io('https://your-domain.com', {\n  // The same path as the server's\n  path: '/api/socket-io',\n  addTrailingSlash: false,\n  transports: ['websocket'],\n})",
          },
        ],
      },
      {
        id: 'nextjs',
        title: 'Next.js',
        blocks: [
          {
            type: 'p',
            text: 'Next.js has no API of its own for upgrades. In a route handler, use `upgradeWebSocket()` from `@vercel/functions` 3.10 or newer, as you would on Vercel.',
          },
          {
            type: 'code',
            language: 'ts',
            code: "// app/api/ws/route.ts\nimport { upgradeWebSocket, type WebSocketData } from '@vercel/functions'\n\nexport async function GET() {\n  return upgradeWebSocket((ws) => {\n    ws.on('message', (data: WebSocketData) => ws.send(data))\n  })\n}",
          },
        ],
      },
      {
        id: 'python',
        title: 'Python',
        blocks: [
          {
            type: 'p',
            text: 'ASGI apps, such as FastAPI and Starlette, accept sockets with no changes. An app that runs its own server, such as uvicorn, needs a WebSocket package for it: `uvicorn[standard]` includes one.',
          },
          {
            type: 'code',
            language: 'python',
            code: 'import fastapi\n\napp = fastapi.FastAPI()\n\n@app.websocket("/api/ws")\nasync def websocket_endpoint(websocket: fastapi.WebSocket):\n    await websocket.accept()\n    try:\n        while True:\n            data = await websocket.receive_text()\n            await websocket.send_text(data)\n    except fastapi.WebSocketDisconnect:\n        pass',
          },
          {
            type: 'p',
            text: 'WSGI apps, such as Flask with `flask-sock`, can’t accept sockets yet. See [Not supported yet](#not-yet).',
          },
        ],
      },
      {
        id: 'reconnects',
        title: 'Reconnects',
        blocks: [
          {
            type: 'p',
            text: 'forkrail closes a socket with code `1012` (service restart), to the visitor and to your app, when:',
          },
          {
            type: 'list',
            items: [
              'it reaches its time limit (see [Limits](#limits));',
              'its instance comes to the end of its life;',
              'a [spend limit](/docs/spend-budgets) pauses the project;',
              'a router restarts for an update. Sockets then close over 20 seconds, so your visitors don’t all come back at once.',
            ],
          },
          {
            type: 'p',
            text: 'Reconnect when a socket closes, and wait a little longer after each failed try:',
          },
          {
            type: 'code',
            language: 'ts',
            code: "let socket: WebSocket\nlet delay = 1000\n\nfunction connect() {\n  socket = new WebSocket('wss://your-domain.com/api/ws')\n  socket.addEventListener('open', () => {\n    delay = 1000\n  })\n  socket.addEventListener('message', (event) => console.log(event.data))\n  socket.addEventListener('close', () => {\n    setTimeout(connect, delay)\n    delay = Math.min(delay * 2, 30000)\n  })\n}\n\nconnect()",
          },
          {
            type: 'p',
            text: 'After a reconnect, subscribe again to what the client follows and load what it missed.',
          },
          {
            type: 'p',
            text: 'When a router already holds all the sockets it can, a new socket gets a `503` with a `Retry-After` header. Sockets already open stay open, and pages are never turned away. In a browser this shows up as a socket that closes before it opens, and the backoff above covers it.',
          },
        ],
      },
      {
        id: 'state',
        title: 'Shared state',
        blocks: [
          {
            type: 'p',
            text: 'Visitors in the same room can be on different instances, and a reconnect can reach another one. Keep rooms, presence and history in a store all instances share, such as Redis:',
          },
          {
            type: 'list',
            items: [
              '**Chat with history:** append messages to a Redis stream, and on reconnect read from the last one the client saw.',
              '**Broadcasts:** publish to a Redis channel that every instance follows, and send each message to that instance’s own sockets. Socket.IO does this with its Redis adapter.',
              '**Presence:** keep each user’s last heartbeat in a sorted set, and drop the ones that stopped.',
            ],
          },
          {
            type: 'p',
            text: 'After a new deployment, open sockets stay on the deployment that accepted them until they close.',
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
              ['How long a socket stays open', 'Your function’s `maxDuration`: 300 seconds unless you set one, up to 900'],
              ['Sockets per instance', '500'],
              ['Sockets per router', 'About 4,800 on the installer’s router (half its memory and open files)'],
              ['Sockets from one visitor address', '256 open connections in all, which an install’s owner can raise'],
              ['Quiet sockets', 'Kept open: a ping after 5 quiet minutes'],
            ],
          },
          {
            type: 'p',
            text: 'Set `maxDuration` as for any function: in `vercel.json`, or in the project’s Settings, Functions. When one instance has 500 sockets, the next socket starts another instance. Each instance with a socket open counts toward your AWS account’s Lambda concurrency in its region, as a request does. A new AWS account may allow only 10 at once, about 5,000 sockets: ask for more in the Service Quotas console (AWS Lambda, Concurrent executions). The dashboard’s Infrastructure page shows your limit and the most you used in the last day.',
          },
          {
            type: 'p',
            text: 'One visitor address holds at most 256 connections open, and each socket is one. When more people than that use sockets behind one address, such as a large office, an owner of the install raises it: `forkrail firewall limits --connections 1024`. Once a router is three quarters full, an address that already holds a sixteenth of its sockets (about 300) gets `429` for more, so one visitor can’t take everyone’s. To keep one address from holding many of your sockets sooner, add a [rate limit](/docs/firewall#rate-limits) on your socket’s path: one address can hold at most what it may open in the time a socket stays open. For example, 60 a minute on `/api/ws` keeps one address under 300 open sockets at the default 300 seconds. Opening a socket is a request, so the firewall’s per-address request limit counts it too.',
          },
          {
            type: 'p',
            text: 'When a visitor reads slower than your app sends, the router holds up to 16 MB for that visitor. Past that, your app’s sends wait (with `ws`, `bufferedAmount` grows). A project’s slow visitors share 64 MB: once it’s full, the next one that needs more is disconnected. So is a visitor that takes nothing for a minute. Other projects’ sockets never wait on them.',
          },
        ],
      },
      {
        id: 'cost',
        title: 'What it costs',
        blocks: [
          {
            type: 'p',
            text: 'WebSockets cost what any function costs, at AWS’s prices in your account. There’s no fee per connection or per message.',
          },
          {
            type: 'list',
            items: [
              'Opening a socket is one request.',
              'While any socket is open, its instance keeps running, and Lambda bills that time (GB-seconds), as a request’s. Sockets on one instance share it. A 640 MB instance with a socket open all day is 15 GB-hours, about $0.72 on arm64.',
              'Messages count as data transfer.',
              '[Spend limits](/docs/spend-budgets) count all three while a socket is open, not only when it ends, and a project paused by its limit closes its sockets.',
            ],
          },
          {
            type: 'callout',
            tone: 'tip',
            title: 'Close what you don’t need',
            body: 'An open socket keeps its instance running, even when it’s quiet. Close sockets a page no longer uses, and give a socket function the memory it needs, not more.',
          },
        ],
      },
      {
        id: 'not-yet',
        title: 'Not supported yet',
        blocks: [
          {
            type: 'list',
            items: [
              '**WSGI apps**, such as Flask with `flask-sock` or Flask-SocketIO. Use an ASGI framework, such as FastAPI or Starlette, for the socket routes.',
              '**Not checked yet:** Bun’s own server, Nitro (and Nuxt) and h3.',
            ],
          },
        ],
      },
    ],
  },
]
