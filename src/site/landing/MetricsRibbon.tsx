import { FrameSection } from '#/site/landing/Frame'

const FIGURES = [
  { value: '$0', label: 'forkrail is free and open source' },
  { value: '0%', label: 'markup on your AWS bill' },
  { value: 'No limit', label: 'on projects, deploys or teammates' },
  { value: '~5 s', label: 'to roll production back' },
]

export function MetricsRibbon() {
  return (
    <FrameSection inner="p-0">
      <div className="grid grid-cols-2 lg:grid-cols-4">
        {FIGURES.map((fig, i) => (
          <div
            key={fig.label}
            className={[
              'group px-5 py-8 sm:px-8 sm:py-10',
              i % 2 === 0 ? 'border-r border-border' : '',
              i < 2 ? 'border-b border-border lg:border-b-0' : '',
              i === 1 ? 'lg:border-r' : '',
            ].join(' ')}
          >
            <div className="display-num text-[clamp(1.9rem,3.4vw,2.6rem)] leading-none text-foreground transition-colors group-hover:text-signal-ink">
              {fig.value}
            </div>
            <div className="mt-3 text-[13.5px] leading-snug text-muted-foreground">{fig.label}</div>
          </div>
        ))}
      </div>
    </FrameSection>
  )
}
