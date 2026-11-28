/*
 * The sender function, `forkrail-notify` (deploy/notify in forkrail/forkrail):
 * it sends the install's email and webhook deliveries, and answers what SES
 * says of a domain. The dashboard asks it a few things and waits for each
 * answer; everything else it does on its own (it writes the notifications and
 * deliveries the pages read from the table).
 *
 * It holds what this server may not: the right to decrypt the SMTP password
 * and the webhooks' secrets, and to send.
 */

import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'

import { client } from './aws.ts'

const FUNCTION = process.env.FORKRAIL_NOTIFY_FUNCTION ?? 'forkrail-notify'

/** What it's asked, as it reads it. */
export type NotifierRequest =
  | { kind: 'test_email'; to: string }
  | { kind: 'verify_email'; to: string; link: string; name: string }
  | { kind: 'test_webhook'; webhook: string }
  | { kind: 'ses_status'; domain: string }
  | { kind: 'ses_setup'; domain: string }

export const NOT_INSTALLED = "The notifier isn't installed yet: an administrator deploys forkrail-notify (deploy/notify) in the install's home region."

/** Ask the sender something and wait for its answer. Its own refusals come back in its answer (`ok: false`). */
export async function askNotifier<T>(request: NotifierRequest): Promise<T> {
  let out
  try {
    out = await client(LambdaClient).send(new InvokeCommand({ FunctionName: FUNCTION, InvocationType: 'RequestResponse', Payload: new TextEncoder().encode(JSON.stringify(request)) }))
  } catch (e) {
    if ((e as { name?: string }).name === 'ResourceNotFoundException') throw new Error(NOT_INSTALLED)
    throw e
  }
  const text = out.Payload ? new TextDecoder().decode(out.Payload) : ''
  if (out.FunctionError) {
    let message = text
    try {
      message = (JSON.parse(text) as { errorMessage?: string }).errorMessage ?? text
    } catch {
      /* not JSON: show it as it came */
    }
    throw new Error(`The notifier failed: ${message.slice(0, 500)}`)
  }
  return JSON.parse(text) as T
}
