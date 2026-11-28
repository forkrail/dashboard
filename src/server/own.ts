/** This dashboard's own project: `forkrail-app-<project>` on Lambda, else FORKRAIL_PROJECT, else forkrail-web. */
export const OWN_PROJECT = process.env.AWS_LAMBDA_FUNCTION_NAME?.replace(/^forkrail-app-/, '') ?? process.env.FORKRAIL_PROJECT ?? 'forkrail-web'
