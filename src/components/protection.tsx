import { useState } from 'react'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Check, Copy, KeyRound, Link2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { SaveButton, SettingCard } from '#/components/settings'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Switch } from '#/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/components/ui/select'
import { Textarea } from '#/components/ui/textarea'
import { addBypassSecret, changeProtection, fetchShareLink, q, removeBypassSecret, revokeShareLink, setProtectionPassword } from '#/lib/api'

type Scope = 'standard' | 'all' | 'off'
type OnScope = Exclude<Scope, 'off'>
type TrustedScope = 'standard' | 'all' | 'production'

const SCOPES: [OnScope, string, string][] = [
  ['standard', 'Standard Protection', 'Everything but the production domains: previews, branch URLs and past production deployments.'],
  ['all', 'All Deployments', 'Every URL of the project, production domains included.'],
]
const TRUSTED_SCOPES: [TrustedScope, string, string][] = [
  ['standard', 'Standard Protection', 'Everything but the production domains.'],
  ['all', 'All Deployments', 'Every URL, production domains included.'],
  ['production', 'Production only', 'Only the production domains.'],
]

/** A scope picker: the chosen one's name in the trigger, each one's reach in the list. */
function ScopeSelect<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string, string][]; label: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger className="w-full max-w-64" aria-label={label}>
        <SelectValue>{options.find(([v]) => v === value)?.[1]}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-w-sm">
        {options.map(([v, name, what]) => (
          <SelectItem key={v} value={v} className="items-start py-2">
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{name}</span>
              <span className="text-xs whitespace-normal text-muted-foreground">{what}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const lines = (text: string) =>
  text
    .split(/[\n,]/)
    .map((l) => l.trim())
    .filter(Boolean)

const when = (ms: number) => (ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '')

/**
 * Settings → Deployment Protection: who may open the project's deployments.
 * The routers apply a change within seconds, with no redeploy (except the
 * bypass secret's env var, which the next deploy gets).
 */
export function ProtectionCards({ project }: { project: string }) {
  const client = useQueryClient()
  const { data } = useSuspenseQuery(q.protection(project))
  const p = data.protection
  // Sign-in is on when the project is protected and members may sign in; the
  // password alone (sign-in off) keeps the scope with members: false.
  const signInNow = p.scope !== 'off' && p.members !== false
  const [signIn, setSignIn] = useState(signInNow)
  const [scope, setScope] = useState<OnScope>(p.scope === 'off' ? 'standard' : p.scope)
  const [password, setPassword] = useState('')
  const [trusted, setTrusted] = useState((p.trusted_ips?.addresses ?? []).join('\n'))
  const [trustedScope, setTrustedScope] = useState<TrustedScope>(p.trusted_ips?.scope ?? 'standard')
  const [options, setOptions] = useState((p.options_paths ?? []).join('\n'))
  const [exceptions, setExceptions] = useState((p.exceptions ?? []).join('\n'))
  const [secretName, setSecretName] = useState('')
  const [secretEnv, setSecretEnv] = useState(data.bypassRows.length === 0)
  const [shown, setShown] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)

  const run = async (what: string, change: () => Promise<unknown>, done?: string) => {
    setBusy(what)
    try {
      await change()
      await client.invalidateQueries({ queryKey: ['protection', project] })
      toast.success(done ?? `${what} saved`, { description: 'The routers apply it within seconds.' })
      return true
    } catch (e) {
      toast.error(`${what}: not saved`, { description: (e as Error).message, duration: 15_000 })
      return false
    } finally {
      setBusy(null)
    }
  }
  const patch = (what: string, change: Record<string, unknown>, done?: string) => run(what, () => changeProtection({ data: { project, patch: change } }), done)

  const trustedNow = (p.trusted_ips?.addresses ?? []).join('\n')
  return (
    <>
      <SettingCard
        title="forkrail Authentication"
        description="Visitors must be signed in to forkrail and be a member of this team to open the deployments it covers."
        hint={
          !data.ready
            ? 'Not set up on this install yet: an owner runs `forkrail --aws protection setup --login <dashboard URL>`.'
            : !data.own
              ? `Following the install's default (${data.default === 'off' ? 'off' : SCOPES.find(([v]) => v === data.default)?.[1]}) until saved here.`
              : signIn
                ? 'Browsers without access are sent to a sign-in page; other clients get 401.'
                : undefined
        }
        action={
          <SaveButton
            busy={busy === 'Authentication'}
            dirty={signIn !== signInNow || (signIn && scope !== p.scope) || !data.own}
            onClick={() =>
              patch(
                'Authentication',
                signIn
                  ? { scope, members: true }
                  : // Off: the password, if set, keeps guarding the same deployments on its own.
                    data.password && p.scope !== 'off'
                    ? { scope: p.scope, members: false }
                    : { scope: 'off', members: true },
              )
            }
          />
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <label className="flex items-center gap-2.5 text-sm font-medium">
            <Switch checked={signIn} onCheckedChange={setSignIn} aria-label="Require sign-in" />
            Require sign-in
          </label>
          {signIn && <ScopeSelect value={scope} onChange={setScope} options={SCOPES} label="Deployments covered" />}
        </div>
      </SettingCard>

      <SettingCard
        title="Password Protection"
        description="Visitors without a forkrail account open the deployments it covers by entering this password."
        hint={
          signInNow
            ? `Covers the same deployments as forkrail Authentication (${SCOPES.find(([v]) => v === scope)?.[1]}).${data.password ? ' Changing the password or turning it off ends the access the old one gave.' : ''}`
            : data.password
              ? 'Changing the password or turning it off ends the access the old one gave.'
              : undefined
        }
      >
        {!signInNow && (data.password || password) && (
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <ScopeSelect
              value={scope}
              onChange={(v) => {
                setScope(v)
                if (data.password) void patch('Password scope', { scope: v, members: false })
              }}
              options={SCOPES}
              label="Deployments the password covers"
            />
          </div>
        )}
        {data.password && !changing ? (
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="outline" className="h-7 px-2.5 text-sm font-normal">
              On
            </Badge>
            <span className="text-sm text-muted-foreground">A password is set. Only its hash is kept, so it can't be shown.</span>
            <span className="ml-auto flex gap-2">
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setChanging(true)}>
                Change password
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={() =>
                  run(
                    'Password',
                    async () => {
                      await setProtectionPassword({ data: { project, password: null } })
                      // The password was the only way in: nothing is left to guard.
                      if (!signInNow) await changeProtection({ data: { project, patch: { scope: 'off', members: true } } })
                    },
                    'Password protection turned off',
                  )
                }
              >
                Turn off
              </Button>
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={data.password ? 'The new password' : 'A password, at least 8 characters'}
              autoComplete="new-password"
              className="max-w-sm"
              aria-label="Password"
            />
            <Button
              size="sm"
              disabled={password.length < 8 || !!busy}
              onClick={async () => {
                const turnOn = async () => {
                  await setProtectionPassword({ data: { project, password } })
                  // With sign-in off, the password is the only way in: protect its scope now.
                  if (!signInNow && !data.password) await changeProtection({ data: { project, patch: { scope, members: false } } })
                }
                if (await run('Password', turnOn, data.password ? 'Password changed' : 'Password protection turned on')) {
                  setPassword('')
                  setChanging(false)
                }
              }}
            >
              {busy === 'Password' ? 'Saving…' : data.password ? 'Save new password' : 'Turn on'}
            </Button>
            {changing && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setChanging(false)
                  setPassword('')
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        )}
      </SettingCard>

      <SettingCard
        title="Trusted IPs"
        description="Only these addresses may open the deployments it covers, signed in or not; anyone else gets 404. A bypass secret or a share link still works from anywhere."
        hint="One address or CIDR range a line, IPv4 or IPv6."
        action={
          <span className="flex items-center gap-2">
            {p.trusted_ips && (
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => patch('Trusted IPs', { trusted_ips: null }, 'Trusted IPs removed')}>
                Remove
              </Button>
            )}
            <SaveButton
              busy={busy === 'Trusted IPs'}
              dirty={lines(trusted).length > 0 && (trusted.trim() !== trustedNow || trustedScope !== (p.trusted_ips?.scope ?? 'standard'))}
              onClick={() => patch('Trusted IPs', { trusted_ips: { scope: trustedScope, addresses: lines(trusted) } })}
            />
          </span>
        }
      >
        <div className="flex flex-col gap-3">
          <Textarea value={trusted} onChange={(e) => setTrusted(e.target.value)} placeholder={'203.0.113.0/24\n2001:db8::/32'} rows={3} className="max-w-lg font-mono text-xs" aria-label="Trusted IPs" />
          {lines(trusted).length > 0 && <ScopeSelect value={trustedScope} onChange={setTrustedScope} options={TRUSTED_SCOPES} label="Deployments the trusted IPs cover" />}
        </div>
      </SettingCard>

      <SettingCard
        title="OPTIONS Allowlist"
        description="OPTIONS requests to paths starting with these pass without access, for browsers' CORS preflights."
        hint="One path a line, starting with /."
        action={<SaveButton busy={busy === 'OPTIONS Allowlist'} dirty={options.trim() !== (p.options_paths ?? []).join('\n')} onClick={() => patch('OPTIONS Allowlist', { options_paths: lines(options) })} />}
      >
        <Textarea value={options} onChange={(e) => setOptions(e.target.value)} placeholder="/api/" rows={2} className="max-w-lg font-mono text-xs" aria-label="OPTIONS paths" />
      </SettingCard>

      <SettingCard
        title="Deployment Protection Exceptions"
        description="Hosts of this project that stay public whatever the protection, such as a branch URL shared with a client."
        hint="One host a line."
        action={<SaveButton busy={busy === 'Exceptions'} dirty={exceptions.trim() !== (p.exceptions ?? []).join('\n')} onClick={() => patch('Exceptions', { exceptions: lines(exceptions) })} />}
      >
        <Textarea value={exceptions} onChange={(e) => setExceptions(e.target.value)} placeholder={`${project}-git-staging.example.com`} rows={2} className="max-w-lg font-mono text-xs" aria-label="Exceptions" />
      </SettingCard>

      <SettingCard
        title="Protection Bypass for Automation"
        description={
          <>
            Tests and webhooks send a secret as the <code className="font-mono text-xs">x-forkrail-protection-bypass</code> header or query parameter;{' '}
            <code className="font-mono text-xs">x-forkrail-set-bypass-cookie: true</code> keeps it as a cookie. One of them reaches deployments as FORKRAIL_AUTOMATION_BYPASS_SECRET from the next deploy.
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {data.bypassRows.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {data.bypassRows.map((r) => (
                <li key={r.hash} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                  <KeyRound className="size-4 text-muted-foreground" />
                  <span className="font-medium">{r.name || 'Unnamed'}</span>
                  <span className="font-mono text-xs text-muted-foreground">{r.hash.slice(0, 12)}…</span>
                  {r.env && <Badge variant="outline">FORKRAIL_AUTOMATION_BYPASS_SECRET</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">{[r.createdBy, when(r.createdAt)].filter(Boolean).join(' · ')}</span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Remove secret"
                    disabled={!!busy}
                    onClick={() => run('Bypass secret', () => removeBypassSecret({ data: { project, hash: r.hash } }), 'Secret removed')}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Input value={secretName} onChange={(e) => setSecretName(e.target.value)} placeholder="Name, e.g. Playwright" className="max-w-56" aria-label="Secret name" />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={secretEnv} onCheckedChange={(v) => setSecretEnv(v === true)} />
              Use as FORKRAIL_AUTOMATION_BYPASS_SECRET
            </label>
            <Button
              size="sm"
              disabled={!!busy}
              onClick={async () => {
                setBusy('Bypass secret')
                try {
                  const r = await addBypassSecret({ data: { project, name: secretName, env: secretEnv } })
                  setShown(r.secret)
                  setSecretName('')
                  await client.invalidateQueries({ queryKey: ['protection', project] })
                } catch (e) {
                  toast.error('No secret made', { description: (e as Error).message, duration: 15_000 })
                } finally {
                  setBusy(null)
                }
              }}
            >
              Add secret
            </Button>
          </div>
        </div>
      </SettingCard>

      <SettingCard title="Shareable Links" description="Links made from a deployment's page open it for anyone holding them, until they're taken back here." hint={data.shares.length ? undefined : 'None yet: use Share on a deployment.'}>
        {data.shares.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {data.shares.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <Link2 className="size-4 text-muted-foreground" />
                <span className="min-w-0 truncate font-mono text-xs">{s.host}</span>
                <span className="ml-auto text-xs text-muted-foreground">{[s.createdBy, when(s.createdAt)].filter(Boolean).join(' · ')}</span>
                <CopyLink load={async () => (await fetchShareLink({ data: { project, id: s.id } })).url} />
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run('Share link', () => revokeShareLink({ data: { project, id: s.id } }), 'Link taken back')}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SettingCard>

      <SettingCard
        danger
        title="Sign everyone out"
        description="Ends every access given so far: team sign-ins, the password's and share links' cookies. Bypass secrets keep working."
        action={
          <Button size="sm" variant="destructive" disabled={!!busy} onClick={() => patch('Sign out', { sign_out: true }, 'Everyone was signed out')}>
            Sign everyone out
          </Button>
        }
      />

      <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your bypass secret</DialogTitle>
            <DialogDescription>Copy it now: it isn't shown again. Only its hash is kept.</DialogDescription>
          </DialogHeader>
          <code className="block rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-sm break-all">{shown}</code>
          <DialogFooter>
            <CopyLink load={async () => shown ?? ''} label="Copy secret" />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** A button that copies what `load` gives. */
export function CopyLink({ load, label = 'Copy link' }: { load: () => Promise<string>; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(await load())
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch (e) {
          toast.error('Not copied', { description: (e as Error).message })
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? 'Copied' : label}
    </Button>
  )
}
