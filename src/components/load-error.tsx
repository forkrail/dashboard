import { useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { CircleAlert, RotateCw } from 'lucide-react'

import { Button } from '#/components/ui/button'

/** What a page shows when its data can't be read: the reason, and how to fix the usual ones. */
export function LoadError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const message = error instanceof Error ? error.message : String(error)
  const hint =
    /token|credential|expired|login|ExpiredToken|Could not load credentials/i.test(message)
      ? 'The AWS session has probably expired. Run `aws login --profile forkrail`, then try again.'
      : /analytics box|ECONNREFUSED|ETIMEDOUT/i.test(message)
        ? "This machine can't reach the analytics box. `deploy/aws/analytics.sh allow-me` lets its address in."
        : null
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-6 py-24 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-error-soft text-error">
        <CircleAlert className="size-5" />
      </span>
      <h1 className="mt-4 text-lg font-semibold">Couldn't load this page</h1>
      <p className="mt-2 font-mono text-xs break-words text-muted-foreground">{message}</p>
      {hint && <p className="mt-3 text-sm">{hint}</p>}
      <Button
        className="mt-6"
        variant="outline"
        onClick={() => {
          reset()
          router.invalidate()
        }}
      >
        <RotateCw />
        Try again
      </Button>
    </div>
  )
}
