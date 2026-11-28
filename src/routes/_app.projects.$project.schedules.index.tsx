import { createFileRoute } from '@tanstack/react-router'

import { Page, Panel } from '#/components/common'
import { projectTitle } from '#/components/project-name'
import { SCHEDULES_DESCRIPTION, SchedulesView } from '#/components/schedules-view'
import { q } from '#/lib/api'
import { PageSkeleton, PanelSkeleton, StatsSkeleton } from '#/components/skeletons'

export const Route = createFileRoute('/_app/projects/$project/schedules/')({
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(q.schedules(params.project))
    void context.queryClient.prefetchQuery(q.scheduleLast(params.project))
    void context.queryClient.prefetchQuery(q.env(params.project))
  },
  head: ({ params, matches }) => ({ meta: [{ title: `Schedules – ${projectTitle(matches, params.project)} – forkrail` }] }),
  pendingComponent: SchedulesPending,
  component: ProjectSchedules,
})

function ProjectSchedules() {
  const { project } = Route.useParams()
  return (
    <Page>
      <SchedulesView project={project} />
    </Page>
  )
}

function SchedulesPending() {
  return (
    <PageSkeleton title="Schedules" description={SCHEDULES_DESCRIPTION}>
      <Panel className="mb-4 p-5">
        <StatsSkeleton />
      </Panel>
      <PanelSkeleton rows={3} />
    </PageSkeleton>
  )
}
