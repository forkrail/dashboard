/*
 * The dashboard's own tables, as numbered steps (`db.ts` applies the ones a
 * database lacks, in order, the first time a server touches it).
 *
 * Steps only add: a new table, a new column with a default, a new index.
 * Previews and production share one database, and a dashboard rolled back to an
 * older deployment must keep working against the newer tables, so a step never
 * renames or drops what an older deployment reads. Never edit a step that has
 * shipped; add the next one.
 */

export const MIGRATIONS: { name: string; sql: string }[] = [
  {
    name: 'accounts',
    sql: `
      -- People, by their GitHub account. The id GitHub gives an account never changes; its
      -- username can, and a freed username can be taken by someone else, so github_id is who
      -- someone is and login is only what to show.
      CREATE TABLE users (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        github_id bigint NOT NULL UNIQUE,
        login text NOT NULL,
        name text,
        avatar_url text,
        created_at timestamptz NOT NULL DEFAULT now(),
        -- Null until their first sign-in: an owner added them and they haven't come yet.
        last_seen_at timestamptz
      );

      -- An install has one team for now; every project is its.
      CREATE TABLE teams (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        slug text NOT NULL UNIQUE,
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE members (
        team_id bigint NOT NULL REFERENCES teams ON DELETE CASCADE,
        user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('owner', 'member', 'viewer')),
        added_by bigint REFERENCES users ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (team_id, user_id)
      );
      CREATE INDEX members_user ON members (user_id);

      -- A signed-in browser. The cookie holds a random token; only its SHA-256 is kept here, so
      -- a copy of this table (a backup) signs nobody in.
      CREATE TABLE sessions (
        id bytea PRIMARY KEY,
        user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        ip text,
        user_agent text
      );
      CREATE INDEX sessions_user ON sessions (user_id);
      CREATE INDEX sessions_expires ON sessions (expires_at);

      -- Who did what to accounts: sign-ins, refusals, member and team changes. What people do to
      -- deployments is in the control function's own log.
      CREATE TABLE audit (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        at timestamptz NOT NULL DEFAULT now(),
        actor_id bigint REFERENCES users ON DELETE SET NULL,
        actor text NOT NULL,
        action text NOT NULL,
        subject text,
        detail jsonb,
        ip text
      );
      CREATE INDEX audit_at ON audit (at DESC);
    `,
  },
  {
    name: 'cli',
    sql: `
      -- A terminal signed in with forkrail login. It holds a random token; only its SHA-256 is
      -- kept here, as for sessions. It acts as its person, with their role as it is now.
      CREATE TABLE cli_tokens (
        id bytea PRIMARY KEY,
        user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
        -- What the terminal called itself: its machine's name.
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz,
        expires_at timestamptz NOT NULL,
        ip text
      );
      CREATE INDEX cli_tokens_user ON cli_tokens (user_id);

      -- A forkrail login under way: the terminal holds a secret (its SHA-256 is the id) and
      -- shows a short code; someone signed in to the dashboard types or opens that code and says
      -- yes or no; the terminal then exchanges its secret for a token, once.
      CREATE TABLE cli_logins (
        id bytea PRIMARY KEY,
        user_code text NOT NULL UNIQUE,
        name text NOT NULL,
        ip text,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        -- Who said yes; null while nobody has.
        user_id bigint REFERENCES users ON DELETE CASCADE,
        denied boolean NOT NULL DEFAULT false
      );
      CREATE INDEX cli_logins_expires ON cli_logins (expires_at);
    `,
  },
  {
    name: 'developer',
    sql: `
      -- A developer deploys previews and reaches production only by merging to the production
      -- branch: more than a viewer, less than a member. It's a flag on a viewer's row and not a
      -- fourth value of role, because older deployments of the dashboard read this table too
      -- (previews, a rollback) and must take a developer for something they know: the least.
      -- The flag counts only while role is 'viewer'.
      ALTER TABLE members ADD COLUMN developer boolean NOT NULL DEFAULT false;
    `,
  },
]
