import { Outlet, createFileRoute, useRouterState } from '@tanstack/react-router'

import { Page, PageHeader } from '#/components/common'
import { SettingsNav } from '#/components/settings'

/** Your own account: who you are, where you're signed in, and what you're told about. */
export const Route = createFileRoute('/_app/account')({
  head: () => ({ meta: [{ title: 'Account – forkrail' }] }),
  component: AccountLayout,
})

function AccountLayout() {
  const pathname = useRouterState({ select: (r) => r.location.pathname.replace(/\/$/, '') })
  return (
    <Page>
      <PageHeader title="Account" />
      <div className="grid gap-6 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
        <SettingsNav
          items={[
            { label: 'General', to: '/account', active: pathname === '/account' },
            // Its verification link's page too.
            { label: 'Notifications', to: '/account/notifications', active: pathname.startsWith('/account/notifications') },
            { label: 'Demo and recording', to: '/account/demo', active: pathname === '/account/demo' },
          ]}
        />
        <div className="min-w-0 max-w-3xl">
          <Outlet />
        </div>
      </div>
    </Page>
  )
}
