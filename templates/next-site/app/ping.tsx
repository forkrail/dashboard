'use client'

import { useEffect, useState } from 'react'

type Answer = { message: string; time: string; region: string; node: string }

/** Calls the server function in app/api/hello once the page is open, and shows how long it took. */
export function Ping() {
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [ms, setMs] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  const ping = async () => {
    setFailed(false)
    const start = performance.now()
    try {
      const res = await fetch('/api/hello', { cache: 'no-store' })
      setAnswer(await res.json())
      setMs(Math.round(performance.now() - start))
    } catch {
      setFailed(true)
    }
  }

  useEffect(() => {
    void ping()
  }, [])

  return (
    <div className="ping">
      <div className="ping-head">
        <span className={`dot ${answer ? 'on' : ''}`} />
        <span>GET /api/hello</span>
        <button type="button" onClick={() => void ping()}>
          Run again
        </button>
      </div>
      <pre>
        {failed
          ? 'The function didn’t answer.'
          : answer
            ? `{
  "message": "${answer.message}",
  "region": "${answer.region}",
  "node": "${answer.node}",
  "time": "${answer.time}"
}`
            : 'Calling…'}
      </pre>
      <p className="ping-foot">{ms === null ? ' ' : `Answered in ${ms} ms, round trip from your browser.`}</p>
    </div>
  )
}
