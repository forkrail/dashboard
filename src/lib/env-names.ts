/** Names the platform keeps for itself (crates/cli/src/deploy.rs, `RESERVED_ENV` and `RESERVED_ENV_PREFIXES`). */
const RESERVED = new Set(['_HANDLER', '_X_AMZN_TRACE_ID', 'AWS_ACCESS_KEY', 'AWS_SECRET_KEY', 'AWS_EXECUTION_ENV', 'HOME', 'LAMBDA_RUNTIME_DIR', 'LAMBDA_TASK_ROOT', 'NOW_REGION', 'PATH', 'PYTHONPATH', 'TEMP', 'TZ'])
const RESERVED_PREFIX = /^(AWS_LAMBDA_|FORKRAIL_|_X_AMZN_)/
/** The `FORKRAIL_*` names a project does set, the switches the docs name (deploy.rs, `SWITCH_ENV`). */
const SWITCHES = new Set(['FORKRAIL_CODE_CACHE', 'FORKRAIL_MODULE_PACK', 'FORKRAIL_NEXT_IMAGE_LIBRARY', 'FORKRAIL_PRIME', 'FORKRAIL_PRIME_PATHS', 'FORKRAIL_WHOLE_PACKAGES'])

/** Whether a project can't set `key`: the platform sets it. */
export function reservedEnv(key: string): boolean {
  return !SWITCHES.has(key) && (RESERVED.has(key) || RESERVED_PREFIX.test(key))
}
