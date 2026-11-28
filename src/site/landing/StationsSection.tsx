import type { ReactNode } from 'react'
import { Check, GitPullRequest } from 'lucide-react'
import { ForkrailLogo } from '#/site/brand'
import { SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'

/** Small, plain pictures of what each step looks like when it is done. */
function AccountMock() {
  return (
    <div className="rounded-md border border-border bg-background/70 p-4 font-mono text-[12px]">
      <div className="flex items-center justify-between text-muted-foreground">
        <span>Your AWS account</span>
        <span className="text-subtle">your regions</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {['us-east-1', 'us-west-1'].map((r) => (
          <div key={r} className="rounded-[4px] border border-border px-3 py-2">
            <div className="text-foreground">{r}</div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-success">
              <span className="size-1.5 rounded-full bg-success" /> router
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-subtle">
        <span>builder</span>
        <span>dashboard</span>
        <span>logs</span>
        <span>your apps</span>
      </div>
    </div>
  )
}

function PullRequestMock() {
  return (
    <div className="rounded-md border border-border bg-background/70 p-4 text-[12.5px]">
      <div className="flex items-center gap-2 text-muted-foreground">
        <GitPullRequest className="size-3.5 text-success" />
        <span className="truncate">fix: cache agent details · #42</span>
      </div>
      <div className="mt-3 rounded-[4px] border border-border px-3 py-2.5">
        <div className="flex items-center gap-2 text-foreground">
          <ForkrailLogo className="size-3.5 text-foreground" />
          <span className="font-medium">forkrail</span>
          <span className="text-subtle">bot</span>
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-muted-foreground">
          <Check className="size-3.5 text-success" /> Preview ready
        </div>
        <div className="mt-1 truncate font-mono text-[11.5px] text-signal-ink">storefront-git-fix-cache.acme.dev</div>
      </div>
    </div>
  )
}

function DomainMock() {
  return (
    <div className="rounded-md border border-border bg-background/70 p-4 font-mono text-[12px]">
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
        <span className="text-subtle">type</span>
        <span className="text-foreground">CNAME</span>
        <span className="text-subtle">name</span>
        <span className="text-foreground">shop.example.com</span>
        <span className="text-subtle">value</span>
        <span className="truncate text-foreground">storefront.acme.dev</span>
      </div>
      <div className="mt-3 flex items-center gap-1.5 border-t border-border pt-3 font-sans text-[12.5px] text-muted-foreground">
        <Check className="size-3.5 text-success" /> Certificate issued, production live
      </div>
    </div>
  )
}

const STEPS: { step: string; title: string; body: string; mock: ReactNode }[] = [
  {
    step: '01',
    title: 'Install it in your AWS account',
    body: 'The router, builder and dashboard run in your account, in the AWS regions you choose. One command or the Mac app sets it all up in about 15 minutes.',
    mock: <AccountMock />,
  },
  {
    step: '02',
    title: 'Connect your GitHub repo',
    body: 'Nothing to rewrite. Every push builds, and every pull request gets a comment with its preview link.',
    mock: <PullRequestMock />,
  },
  {
    step: '03',
    title: 'Point your domain at it',
    body: 'Add one DNS record. The certificate is issued for you and production is live. Roll back any time.',
    mock: <DomainMock />,
  },
]

export function StationsSection() {
  return (
    <>
      <FrameSection>
        <SectionIntro
          eyebrow="Moving over"
          title="Live on your own AWS in three steps."
          lead="No servers to look after and no code to change. Bring the repository you already deploy."
        />
      </FrameSection>
      <FrameSection inner="p-0">
        <ol className="grid grid-cols-1 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li
              key={s.step}
              className={[
                'group flex flex-col px-5 py-10 transition-colors hover:bg-canvas sm:px-8',
                i < STEPS.length - 1 ? 'border-b border-border md:border-r md:border-b-0' : '',
              ].join(' ')}
            >
              <div className="font-mono text-[11.5px] font-medium tracking-[0.08em] text-signal-ink">STEP {s.step}</div>
              <h3 className="font-heading mt-3 text-xl leading-snug text-foreground">{s.title}</h3>
              <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{s.body}</p>
              <div className="mt-8 flex-1" />
              <div className="transition-transform duration-300 group-hover:-translate-y-1">{s.mock}</div>
            </li>
          ))}
        </ol>
      </FrameSection>
    </>
  )
}
