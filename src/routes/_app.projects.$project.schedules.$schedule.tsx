import { createFileRoute } from '@tanstack/react-router'

import { Page } from '#/components/common'
import { projectTitle } from '#/components/project-name'
import { ScheduleDetail, ScheduleDetailSkeleton } from '#/components/schedule-detail'
import { q } from '#/lib/api'

export const Route = createFileRoute('/_app/projects/$project/schedules/$schedule')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.schedules(params.project))
    void context.queryClient.prefetchQuery(q.scheduleDetail(params.project, params.schedule))
    void context.queryClient.prefetchQuery(q.scheduleLast(params.project))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `${params.schedule} – Schedules – ${projectTitle(matches, params.project)} – forkrail` }] }),
  pendingComponent: SchedulePending,
  component: ProjectSchedule,
})

function ProjectSchedule() {
  const { project, schedule } = Route.useParams()
  return (
    <Page>
      <ScheduleDetail key={schedule} project={project} schedule={schedule} />
    </Page>
  )
}

function SchedulePending() {
  return (
    <Page>
      <ScheduleDetailSkeleton />
    </Page>
  )
}
