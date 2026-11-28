import { Link } from '#/site/router'
import { ArrowRight } from 'lucide-react'
import { SectionIntro } from '#/site/landing/Ambient'
import { FrameSection } from '#/site/landing/Frame'
import { cn } from '#/lib/utils'

const TEN = Array.from({ length: 10 })

/**
 * The same ten requests, sent two ways. Drawn on the frame's own lines, no boxes;
 * hovering a side brings its picture forward.
 */
function Side({ shared }: { shared: boolean }) {
  const y = (i: number) => 24 + i * 22
  return (
    <div className={cn('group/side relative px-5 py-10 sm:px-10 sm:py-12', !shared && 'border-b border-border lg:border-r lg:border-b-0')}>
      <div className="flex items-baseline justify-between gap-4">
        <div className={cn('font-mono text-[11.5px] font-medium tracking-[0.08em] uppercase', shared ? 'text-signal-ink' : 'text-subtle')}>
          {shared ? 'On forkrail' : 'Typical serverless'}
        </div>
        <div className="font-mono text-[11.5px] text-subtle">10 requests, same moment</div>
      </div>

      <svg viewBox="0 0 460 250" className="mt-8 w-full transition-opacity duration-300 group-hover/side:opacity-100 lg:opacity-85" aria-hidden="true">
        {/* time axis */}
        <line x1="0" y1="248" x2="460" y2="248" className="bd-stroke" strokeWidth="1" />
        {TEN.map((_, i) => (
          <rect key={i} x="8" y={y(i) - 4} width="8" height="8" rx="1.5" fill={shared ? 'var(--signal-mark)' : 'var(--subtle)'} />
        ))}

        {shared ? (
          <g>
            {TEN.map((_, i) => (
              <path key={i} d={`M 20 ${y(i)} C 190 ${y(i)}, 230 123, 318 123`} fill="none" stroke="var(--signal-line)" strokeWidth="1.2" />
            ))}
            <g className="transition-transform duration-500 ease-out [transform-box:fill-box] [transform-origin:center] group-hover/side:scale-[1.06]">
              <rect x="318" y="63" width="122" height="120" rx="6" fill="var(--signal-soft)" stroke="var(--signal-mark)" strokeWidth="1.6" />
              {TEN.map((_, i) => (
                <rect key={i} x={336 + (i % 5) * 19} y={i < 5 ? 103 : 125} width="9" height="9" rx="1.5" fill="var(--signal-mark)" />
              ))}
              <text x="379" y="165" textAnchor="middle" className="fill-signal-ink font-mono text-[10px]">
                1 function
              </text>
            </g>
          </g>
        ) : (
          <g>
            {TEN.map((_, i) => (
              <g key={i} className="transition-transform duration-500 ease-out group-hover/side:translate-x-1">
                <line x1="20" y1={y(i)} x2="330" y2={y(i)} className="bd-stroke" strokeWidth="1" strokeDasharray="3 4" />
                <rect x="330" y={y(i) - 8} width="16" height="16" rx="2" fill="none" stroke="var(--subtle)" strokeWidth="1.3" />
                <rect x="335" y={y(i) - 3} width="6" height="6" rx="1" fill="var(--subtle)" />
              </g>
            ))}
            <text x="380" y={y(4) + 14} className="fill-subtle font-mono text-[10px]">
              10 functions
            </text>
          </g>
        )}
      </svg>

      <dl className="mt-8 grid grid-cols-3 border-t border-border">
        {[
          [shared ? '1' : '10', 'functions running'],
          [shared ? '1' : '10', 'functions billed'],
          [shared ? '1' : '≤ 10', 'cold starts'],
        ].map(([n, label], i) => (
          <div key={label} className={cn('pt-5', i > 0 && 'border-l border-border pl-4 sm:pl-6')}>
            <dd className={cn('display-num text-[2.1rem] leading-none', shared ? 'text-foreground' : 'text-subtle')}>{n}</dd>
            <dt className="mt-2 text-[12.5px] text-muted-foreground">{label}</dt>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function ConcurrencySection() {
  return (
    <>
      <FrameSection>
        <SectionIntro
          eyebrow="Concurrent compute"
          title="Ten requests at once. One function billed."
          lead="On most serverless platforms, each request that arrives at the same time starts a function of its own, and every one is billed while it waits. forkrail sends up to ten requests to the same warm function, so an API that mostly waits on a database or another API pays for one."
        />
      </FrameSection>
      <FrameSection inner="p-0">
        <div className="grid grid-cols-1 lg:grid-cols-2">
          <Side shared={false} />
          <Side shared />
        </div>
        <div className="border-t border-border px-5 py-5 sm:px-10">
          <Link
            to="/docs/concurrent-compute"
            className="group inline-flex items-center gap-1.5 text-sm font-medium text-signal-ink transition-opacity hover:opacity-80"
          >
            How concurrent compute works
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </FrameSection>
    </>
  )
}
