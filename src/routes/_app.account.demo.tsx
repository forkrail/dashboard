import { createFileRoute } from '@tanstack/react-router'

import { DemoAndRecording } from '#/components/demo'

/** Account → Demo and recording: demo values, blur, and what holds while either is on (components/demo.tsx). */
export const Route = createFileRoute('/_app/account/demo')({
  head: () => ({ meta: [{ title: 'Demo and recording – forkrail' }] }),
  component: DemoAndRecording,
})
