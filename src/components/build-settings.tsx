/*
 * A project's Build and Output Settings, as Vercel's import and project
 * settings show them: the build command, the output folder and the install
 * command, each showing the framework preset's own until "Override" is turned
 * on. On import they're folded away under their heading (`BuildSettingsSection`);
 * a project's settings show the fields themselves (`BuildSettingsFields`).
 */

import { useId, useRef, useState } from 'react'
import { ChevronRight, Pencil } from 'lucide-react'

import { InfoTip } from '#/components/firewall-section'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Label } from '#/components/ui/label'
import { Switch } from '#/components/ui/switch'
import { BUILD_FIELDS, buildDefaults, buildSettingProblem, hasBuildSettings, type BuildKey, type BuildSettings } from '#/lib/build-settings'
import { cn } from '#/lib/utils'

/** The three fields: each the preset's own (a placeholder) until it's overridden. */
export function BuildSettingsFields({
  value,
  onChange,
  preset,
  disabled,
  idPrefix,
}: {
  value: BuildSettings
  onChange: (next: BuildSettings) => void
  /** The framework preset chosen (lib/presets.ts), or AUTO: what the placeholders say. */
  preset: string
  disabled?: boolean
  idPrefix?: string
}) {
  const own = useId()
  const prefix = idPrefix ?? own
  const defaults = buildDefaults(preset)
  const inputs = useRef<Partial<Record<BuildKey, HTMLInputElement | null>>>({})
  const placeholder: Record<BuildKey, string> = { buildCommand: defaults.build, outputDirectory: defaults.output, installCommand: defaults.install }
  // What an override starts from: the preset's own command or folder, ready to edit.
  const start: Record<BuildKey, string> = { buildCommand: defaults.own.build, outputDirectory: defaults.own.output, installCommand: '' }

  const set = (key: BuildKey, v: string | null) => onChange({ ...value, [key]: v })
  return (
    <div className="grid gap-4">
      {BUILD_FIELDS.map((f) => {
        const on = value[f.key] !== null
        const id = `${prefix}-${f.key}`
        const problem = buildSettingProblem(f.key, value[f.key])
        const emptyNote = on && !value[f.key]?.trim() ? EMPTY[f.key] : null
        return (
          <div key={f.key} className="grid gap-1.5">
            <div className="flex items-center gap-1">
              <Label htmlFor={id}>{f.label}</Label>
              <InfoTip label={`About ${f.label}`}>
                {f.about} vercel.json&rsquo;s <code className="font-mono">{f.file}</code> wins over this.
              </InfoTip>
            </div>
            <InputGroup data-disabled={disabled ? true : undefined} className={cn(!on && 'bg-muted/60')}>
              <InputGroupInput
                id={id}
                ref={(el) => {
                  inputs.current[f.key] = el
                }}
                value={on ? value[f.key]! : ''}
                onChange={(e) => set(f.key, e.target.value)}
                placeholder={on ? (f.key === 'installCommand' ? 'npm install' : start[f.key] || placeholder[f.key]) : placeholder[f.key]}
                disabled={!on || disabled}
                aria-invalid={!!problem}
                aria-describedby={problem || emptyNote ? `${id}-hint` : undefined}
                className="font-mono text-xs md:text-xs disabled:opacity-100 disabled:placeholder:text-muted-foreground"
                autoComplete="off"
                spellCheck={false}
              />
              <InputGroupAddon align="inline-end" className="gap-1.5">
                <Pencil className={cn('size-3.5', on ? 'text-foreground' : 'text-subtle')} aria-hidden />
                <Switch
                  size="sm"
                  checked={on}
                  disabled={disabled}
                  aria-label={`Override ${f.label}`}
                  onCheckedChange={(checked) => {
                    set(f.key, checked ? start[f.key] : null)
                    if (checked) requestAnimationFrame(() => inputs.current[f.key]?.focus())
                  }}
                />
              </InputGroupAddon>
            </InputGroup>
            {(problem || emptyNote) && (
              <p id={`${id}-hint`} className={cn('text-xs', problem ? 'text-error' : 'text-muted-foreground')}>
                {problem ?? emptyNote}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** What an override left empty does. */
const EMPTY: Record<BuildKey, string> = {
  buildCommand: 'Empty: no build command runs.',
  outputDirectory: 'Empty: the project folder itself is served.',
  installCommand: 'Empty: no dependencies are installed.',
}

/** The fields folded under their heading, as on Vercel's import: open by itself when something is overridden. */
export function BuildSettingsSection(props: Parameters<typeof BuildSettingsFields>[0] & { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(props.defaultOpen ?? hasBuildSettings(props.value))
  const changed = BUILD_FIELDS.filter((f) => props.value[f.key] !== null).length
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-xl border">
      <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-xl px-4 py-3 text-left text-sm font-medium transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden />
        Build and Output Settings
        {!open && changed > 0 && <span className="ml-auto text-xs font-normal text-muted-foreground">{changed === 1 ? '1 overridden' : `${changed} overridden`}</span>}
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t px-4 pt-3 pb-4">
        <BuildSettingsFields {...props} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Whether every field can be sent as it is. */
export function buildSettingsReady(s: BuildSettings): boolean {
  return BUILD_FIELDS.every((f) => !buildSettingProblem(f.key, s[f.key]))
}
