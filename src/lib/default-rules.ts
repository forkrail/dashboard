/*
 * The default firewall rules, as the dashboard's Firewall → Rule Settings and
 * the docs (/docs/firewall#default-rules) name them. The routers run the list
 * in forkrail's crates/common/src/default_rules.rs; `default-rules.json` beside
 * this file is a copy of its `default-rules.json`, and this list must equal it
 * (test/default-rules.test.ts). After the routers' list changes: copy the JSON
 * over, then make this list say the same.
 *
 * Each rule is a path pattern (a regular expression, case ignored, on the
 * request's path percent-decoded with empty segments dropped) that the routers
 * deny with a 403, after the project's own IP blocks and custom rules. A new
 * project has them on from its first deployment; a project from before them
 * has them off until a member turns them on. A member turns any of them off,
 * or an opt-in one on, and that applies at once.
 */

import type { FwRule } from './firewall.ts'

export type DefaultRule = {
  id: string
  /** What a request's log line and the firewall's traffic name it by. */
  log_id: string
  name: string
  about: string
  examples: string[]
  /** On for a project that didn't change it. */
  on: boolean
  pattern: string
}

/** A project's default rules, as the control function shows them (`mitigations`'s `default_rules`): `on` whether they run at all. */
export type DefaultRulesView = {
  on: boolean
  rules: (Omit<DefaultRule, 'on'> & { default: boolean; on: boolean })[]
  changed_by: string | null
  changed_at: string | null
}

/** Where the docs list them. */
export const DEFAULT_RULES_PATH = '/docs/firewall#default-rules'

export const DEFAULT_RULES: DefaultRule[] = [
  {
    id: "version_control",
    log_id: "default_version_control",
    name: "Version control folders",
    about: "Git, Subversion, Mercurial and Bazaar folders, which hold your source code and its history.",
    examples: ["/.git/config", "/.git/HEAD", "/app/.git/index", "/.svn/entries", "/.hg/store/00manifest.i"],
    on: true,
    pattern: String.raw`(^|/)\.(git|svn|hg|bzr)(/|$)`,
  },
  {
    id: "env_files",
    log_id: "default_env_files",
    name: "Environment files",
    about: ".env files and their copies, which hold API keys and database passwords.",
    examples: ["/.env", "/.env.local", "/.env.production", "/api/.env", "/.env.bak", "/.env.example", "/.envrc"],
    on: true,
    pattern: String.raw`(^|/)\.env([._-][^/]*)?$|(^|/)\.envrc$`,
  },
  {
    id: "credentials",
    log_id: "default_credentials",
    name: "Keys and credentials",
    about: "Private keys, credential folders and the files that tools keep passwords and tokens in.",
    examples: ["/.ssh/id_rsa", "/id_ed25519", "/.git-credentials", "/.npmrc", "/privkey.pem", "/.docker/config.json", "/.vscode/sftp.json", "/credentials.json", "/serviceAccountKey.json", "/secrets.yml", "/terraform.tfstate", "/.aws/credentials"],
    on: true,
    pattern: String.raw`(^|/)\.(aws|ssh|gnupg|kube|docker|azure)(/|$)|(^|/)\.config/gcloud(/|$)|(^|/)\.(npmrc|yarnrc|yarnrc\.yml|pypirc|netrc|pgpass|my\.cnf|git-credentials|htpasswd|boto|s3cfg|dockercfg|ftpconfig)$|(^|/)\.vscode/sftp\.json$|(^|/)sftp-config\.json$|(^|/)id_(rsa|dsa|ecdsa|ed25519)$|\.ppk$|(^|/)(privkey|private[-_]?key|private|server)\.key$|(^|/)(privkey|private[-_]?key|private)\.pem$|(^|/)(credentials|secrets?|service[-_]?account[^/]*|serviceaccountkey|firebase-adminsdk[^/]*|application_default_credentials|client_secrets?[^/]*|gcp-credentials|google-credentials)\.json$|(^|/)secrets?\.ya?ml$|\.tfstate(\.backup)?$|(^|/)terraform\.tfvars(\.json)?$`,
  },
  {
    id: "server_config",
    log_id: "default_server_config",
    name: "Server config files",
    about: "WordPress's wp-config.php and its copies, web server config files, and the files that list a folder's contents.",
    examples: ["/wp-config.php", "/wp-config.php.bak", "/blog/wp-config.txt", "/web.config", "/.htaccess", "/.DS_Store", "/.idea/workspace.xml"],
    on: true,
    pattern: String.raw`(^|/)wp-config\.[^/]*$|(^|/)(web\.config|\.htaccess|\.ds_store)$|(^|/)\.idea/(workspace|datasources|datasources\.local|webservers|deployment)\.xml$`,
  },
  {
    id: "backup_copies",
    log_id: "default_backup_copies",
    name: "Backup copies of code",
    about: "Copies that editors and people leave next to code and config files, which a server sends as plain text.",
    examples: ["/index.php.bak", "/config.php.old", "/settings.py.orig", "/.index.php.swp", "/app.js~", "/config.bak"],
    on: true,
    pattern: String.raw`\.(php\d?|phtml|inc|asp|aspx|jsp|cgi|pl|py|rb|js|cjs|mjs|ts|json|ya?ml|toml|xml|ini|conf|cfg|config|env|sql|sh|properties)(\.(bak|old|orig|save|swp|swo|backup|bkp|tmp|copy)|~)$|(^|/)(config|configuration|settings|database|db|web|app|application|local)\.(bak|old|orig|backup|bkp)$`,
  },
  {
    id: "backup_archives",
    log_id: "default_backup_archives",
    name: "Site and database backups",
    about: "Archives and database dumps under the names that backup tools and hosting panels give them.",
    examples: ["/backup.zip", "/backup.tar.gz", "/wwwroot.rar", "/public_html.zip", "/dump.sql", "/db.sql.gz"],
    on: true,
    pattern: String.raw`(^|/)(backups?|site[-_]?backup|full[-_]?backup|db[-_]?backup|database[-_]?backup|wwwroot|htdocs|httpdocs|public_html)\.(zip|rar|7z|tar|tgz|gz|bz2|xz|tar\.gz|tar\.bz2|tar\.xz|sql|sql\.gz|sql\.zip|bak)$|(^|/)(dump|db|database|mysql)\.sql(\.gz|\.zip|\.bz2|\.xz)?$`,
  },
  {
    id: "debug_pages",
    log_id: "default_debug_pages",
    name: "Debug pages and logs",
    about: "Pages and logs that print a server's settings, environment or errors, and the endpoints that known exploits call.",
    examples: ["/phpinfo.php", "/_profiler/phpinfo", "/_ignition/execute-solution", "/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php", "/actuator/env", "/actuator/heapdump", "/debug.log", "/storage/logs/laravel.log"],
    on: true,
    pattern: String.raw`(^|/)(phpinfo|php[-_]info)(\.php)?$|(^|/)_profiler/phpinfo|(^|/)_ignition/|(^|/)_debugbar/|eval-stdin\.php$|(^|/)actuator/(env|heapdump|threaddump|configprops|jolokia|logfile|shutdown|httptrace|httpexchanges|trace|beans|mappings|gateway)(/|$)|(^|/)(error_log|error\.log|debug\.log|laravel\.log|php_errors\.log|npm-debug\.log|yarn-error\.log|access\.log|access_log)$`,
  },
  {
    id: "path_traversal",
    log_id: "default_path_traversal",
    name: "Path traversal",
    about: "Paths that climb out of the site's folder with ../, sent plain or encoded, to reach files such as /etc/passwd.",
    examples: ["/../../etc/passwd", "/static/..%2f..%2fetc/passwd", "/%252e%252e/etc/passwd", "/..;/admin", "/images/..\\..\\windows/win.ini"],
    on: true,
    pattern: String.raw`(^|/|\\)\.\.(/|\\|;|$)|%2e(%2e|\.)|\.%2e`,
  },
  {
    id: "metadata_probes",
    log_id: "default_metadata_probes",
    name: "Server metadata paths",
    about: "Paths of the metadata service that cloud servers answer inside, which bots try in case an app passes requests on to it.",
    examples: ["/latest/meta-data/", "/latest/user-data", "/latest/api/token", "/computeMetadata/v1/", "/metadata/instance"],
    on: true,
    pattern: String.raw`^/latest/(meta-data|user-data|api/token)(/|$)|^/computemetadata/v1(/|$)|^/metadata/(instance|identity/oauth2)(/|$)`,
  },
  {
    id: "script_files",
    log_id: "default_script_files",
    name: "PHP, ASP, JSP and CGI scripts",
    about: "Any .php, .asp, .aspx, .jsp or .cgi path, and /cgi-bin. Turn it on when your app answers none of these, old links included.",
    examples: ["/index.php", "/admin/login.php", "/default.aspx", "/login.jsp", "/cgi-bin/test.cgi"],
    on: false,
    pattern: String.raw`\.(php\d?|phtml|phar|asp|aspx|ashx|asmx|axd|jsp|jspx|cgi)$|\.php\d?/|^/cgi-bin(/|$)`,
  },
  {
    id: "wordpress_paths",
    log_id: "default_wordpress_paths",
    name: "WordPress and database admin paths",
    about: "WordPress's folders and login, and database admin tools. Turn it on when your app isn't WordPress and keeps no WordPress links.",
    examples: ["/wp-admin/", "/wp-login.php", "/wp-content/plugins/x/readme.txt", "/xmlrpc.php", "/phpmyadmin/", "/adminer.php"],
    on: false,
    pattern: String.raw`(^|/)(wp-admin|wp-content|wp-includes|wp-json|wordpress)(/|$)|(^|/)(wp-login|xmlrpc|wp-cron|wp-signup|wp-trackback)\.php$|(^|/)(phpmyadmin|pma|myadmin|mysqladmin|adminer|dbadmin)(/|\.php|$)`,
  },
  {
    id: "framework_consoles",
    log_id: "default_framework_consoles",
    name: "Framework consoles",
    about: "Spring Boot's /actuator, Laravel's Telescope and Horizon, Symfony's profiler, Tomcat's manager and Jolokia.",
    examples: ["/actuator", "/actuator/health", "/telescope/requests", "/horizon/api/stats", "/_profiler/latest", "/manager/html", "/jolokia/list"],
    on: false,
    pattern: String.raw`(^|/)(actuator|telescope|horizon|_profiler|jolokia)(/|$)|(^|/)manager/html(/|$)`,
  },
  {
    id: "app_files",
    log_id: "default_app_files",
    name: "App config and lock files",
    about: "Server frameworks' config files and package managers' lock files. Turn it on for an API that serves no files.",
    examples: ["/application.yml", "/config/database.yml", "/settings.py", "/appsettings.json", "/composer.lock", "/package-lock.json"],
    on: false,
    pattern: String.raw`(^|/)(application|bootstrap)(-[a-z0-9]+)?\.(ya?ml|properties)$|(^|/)(parameters|database)\.ya?ml$|(^|/)(local_)?settings\.py$|(^|/)appsettings[^/]*\.json$|(^|/)(composer\.(json|lock)|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|gemfile(\.lock)?|pipfile(\.lock)?|poetry\.lock|requirements\.txt|go\.sum|cargo\.lock)$`,
  },
]

/** A default rule by the id a log line carries (`default_env_files`). */
export function defaultRuleByLogId(id: string): DefaultRule | undefined {
  return id.startsWith('default_') ? DEFAULT_RULES.find((r) => r.log_id === id) : undefined
}

/** A default rule as the custom rule it's written as: one `path` condition with `re`, and a deny. */
export function asFwRule(rule: DefaultRule): FwRule {
  return {
    id: rule.log_id,
    name: rule.name,
    description: rule.about,
    active: true,
    conditionGroup: [{ conditions: [{ type: 'path', op: 're', value: rule.pattern }] }],
    action: { mitigate: { action: 'deny' } },
  }
}
