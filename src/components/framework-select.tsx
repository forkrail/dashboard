import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '#/components/ui/select'
import { frameworkOf } from '#/lib/frameworks'
import { AUTO, PRESETS, PRESET_GROUPS } from '#/lib/presets'
import { cn } from '#/lib/utils'
import { FrameworkMark, hasMark } from './logos'

/**
 * A project's framework preset: found from its files (`AUTO`), or one of forkrail's presets by
 * group, each with its mark. `auto` names the AUTO choice; null leaves it out (a project whose
 * production shows what was found picks that preset instead). `found` is the slug the files were
 * found to be, shown as the AUTO choice.
 */
export function FrameworkSelect({
  value,
  onChange,
  id,
  className,
  auto = 'Detect automatically',
  found,
}: {
  value: string
  onChange: (v: string) => void
  id?: string
  className?: string
  auto?: string | null
  found?: string
}) {
  const detected = PRESETS.find((p) => p.slug === found)
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className={cn('w-full sm:w-72', className)} aria-label="Framework preset">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {auto !== null && (
          <SelectItem value={AUTO}>
            {detected ? (
              <>
                {hasMark(frameworkOf(detected.name)) && <FrameworkMark framework={frameworkOf(detected.name)!} className="size-4" />}
                {detected.name}
                <span className="text-muted-foreground">detected</span>
              </>
            ) : (
              auto
            )}
          </SelectItem>
        )}
        {PRESET_GROUPS.map((group, i) => (
          <SelectGroup key={group}>
            {(auto !== null || i > 0) && <SelectSeparator />}
            <SelectLabel>{group}</SelectLabel>
            {PRESETS.filter((p) => p.group === group).map((p) => (
              <SelectItem key={p.slug} value={p.slug}>
                {/* Every item keeps the same indent: a mark, or room for one. */}
                {hasMark(frameworkOf(p.name)) ? <FrameworkMark framework={frameworkOf(p.name)!} className="size-4" /> : <span aria-hidden className="size-4" />}
                {p.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
