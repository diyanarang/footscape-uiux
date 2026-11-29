import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '..', '.env') });
const configured = process.env.DATABASE_FILE || './data/footscape.sqlite';
const file = path.isAbsolute(configured) ? configured : path.resolve(here, '..', configured.replace(/^\.\//, ''));
fs.mkdirSync(path.dirname(file), { recursive: true });
export const db = new Database(file);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

export function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT 'Any position',
      skill TEXT NOT NULL DEFAULT 'Just for fun',
      is_platform_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_platform_admin IN (0,1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS communities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 100),
      description TEXT NOT NULL DEFAULT '',
      slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
      visibility TEXT NOT NULL CHECK(visibility IN ('public','private')),
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      invite_code TEXT UNIQUE,
      location TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL DEFAULT 'Any format',
      skill TEXT NOT NULL DEFAULT 'All levels',
      rules_json TEXT NOT NULL DEFAULT '[]',
      image TEXT NOT NULL DEFAULT '',
      cover TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS community_memberships (
      community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (community_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_membership_user ON community_memberships(user_id);
    CREATE TABLE IF NOT EXISTS community_gallery_posts (
      id TEXT PRIMARY KEY,
      community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      image_data TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_gallery_community ON community_gallery_posts(community_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS community_board_posts (
      id TEXT PRIMARY KEY,
      community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_board_community ON community_board_posts(community_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS sessions (
      token_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
      organizer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      title TEXT NOT NULL CHECK(length(title) BETWEEN 2 AND 120),
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      venue TEXT NOT NULL,
      format TEXT NOT NULL,
      skill TEXT NOT NULL,
      max_players INTEGER NOT NULL CHECK(max_players BETWEEN 2 AND 100),
      fee_inr INTEGER NOT NULL DEFAULT 0 CHECK(fee_inr >= 0),
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'upcoming' CHECK(status IN ('upcoming','cancelled','completed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_matches_community ON matches(community_id, date, time);
    CREATE TABLE IF NOT EXISTS match_join_requests (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('pending','accepted','rejected','cancelled')),
      team TEXT CHECK(team IN ('A','B') OR team IS NULL),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_match_requests_status ON match_join_requests(match_id, status, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_match_one_active_request ON match_join_requests(match_id, user_id) WHERE status IN ('pending','accepted');
    CREATE TABLE IF NOT EXISTS match_events (
      id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      type TEXT NOT NULL, minute INTEGER NOT NULL DEFAULT 0, second INTEGER NOT NULL DEFAULT 0, elapsed_seconds INTEGER NOT NULL DEFAULT 0, phase TEXT NOT NULL DEFAULT 'regulation',
      team TEXT NOT NULL DEFAULT '', player_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      assist_id TEXT REFERENCES users(id) ON DELETE SET NULL, related_player_id TEXT REFERENCES users(id) ON DELETE SET NULL, description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_match_events_timeline ON match_events(match_id,minute,created_at);
    CREATE TABLE IF NOT EXISTS match_shootout_attempts (
      id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      team TEXT NOT NULL CHECK(team IN ('A','B')), attempt INTEGER NOT NULL CHECK(attempt>0),
      scored INTEGER NOT NULL CHECK(scored IN (0,1)), player_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      minute INTEGER NOT NULL DEFAULT 0, second INTEGER NOT NULL DEFAULT 0, elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(match_id,team,attempt)
    );
  `);
  const columns=new Set(db.prepare('PRAGMA table_info(communities)').all().map(row=>row.name));
  const userColumns=new Set(db.prepare('PRAGMA table_info(users)').all().map(row=>row.name));
  if(!userColumns.has('is_platform_admin'))db.exec('ALTER TABLE users ADD COLUMN is_platform_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_platform_admin IN (0,1))');
  const additions={invite_active:'INTEGER NOT NULL DEFAULT 1',invite_expiry:'TEXT NOT NULL DEFAULT \'\'',invite_limit:'INTEGER',invite_uses:'INTEGER NOT NULL DEFAULT 0',allow_member_invites:'INTEGER NOT NULL DEFAULT 1'};
  for(const [name,definition] of Object.entries(additions))if(!columns.has(name))db.exec(`ALTER TABLE communities ADD COLUMN ${name} ${definition}`);
  db.prepare("DELETE FROM sessions WHERE expires_at<=datetime('now')").run();
  const matchColumns=new Set(db.prepare('PRAGMA table_info(matches)').all().map(row=>row.name));
  const matchAdditions={lifecycle:'TEXT NOT NULL DEFAULT \'upcoming\'',kickoff_at:'TEXT NOT NULL DEFAULT \'\'',duration_minutes:'INTEGER NOT NULL DEFAULT 60',late_joining:'INTEGER NOT NULL DEFAULT 0',extra_time_enabled:'INTEGER NOT NULL DEFAULT 0',penalties_enabled:'INTEGER NOT NULL DEFAULT 0',started_at:'TEXT',completed_at:'TEXT',clock_started_at:'TEXT',paused_at:'TEXT',elapsed_seconds:'INTEGER NOT NULL DEFAULT 0'};
  for(const [name,definition] of Object.entries(matchAdditions))if(!matchColumns.has(name))db.exec(`ALTER TABLE matches ADD COLUMN ${name} ${definition}`);
  const shootoutColumns=new Set(db.prepare('PRAGMA table_info(match_shootout_attempts)').all().map(row=>row.name));
  if(!shootoutColumns.has('player_id'))db.exec('ALTER TABLE match_shootout_attempts ADD COLUMN player_id TEXT REFERENCES users(id) ON DELETE SET NULL');
  for(const [name,definition] of Object.entries({minute:'INTEGER NOT NULL DEFAULT 0',second:'INTEGER NOT NULL DEFAULT 0',elapsed_seconds:'INTEGER NOT NULL DEFAULT 0'}))if(!shootoutColumns.has(name))db.exec(`ALTER TABLE match_shootout_attempts ADD COLUMN ${name} ${definition}`);
  const eventColumns=new Set(db.prepare('PRAGMA table_info(match_events)').all().map(row=>row.name));
  for(const [name,definition] of Object.entries({second:'INTEGER NOT NULL DEFAULT 0',elapsed_seconds:'INTEGER NOT NULL DEFAULT 0',related_player_id:'TEXT REFERENCES users(id) ON DELETE SET NULL'}))if(!eventColumns.has(name))db.exec(`ALTER TABLE match_events ADD COLUMN ${name} ${definition}`);
  db.exec("UPDATE match_events SET elapsed_seconds=minute*60 WHERE elapsed_seconds=0 AND minute>0; CREATE INDEX IF NOT EXISTS idx_match_events_elapsed ON match_events(match_id,elapsed_seconds,created_at)");
  const requestColumns=new Set(db.prepare('PRAGMA table_info(match_join_requests)').all().map(row=>row.name));
  if(!requestColumns.has('team'))db.exec("ALTER TABLE match_join_requests ADD COLUMN team TEXT CHECK(team IN ('A','B') OR team IS NULL)");
  db.exec("UPDATE matches SET lifecycle=status WHERE status IN ('cancelled','completed'); UPDATE matches SET kickoff_at=date||'T'||time||':00+05:30' WHERE kickoff_at=''; UPDATE matches SET clock_started_at=started_at WHERE lifecycle IN ('live','extra-time') AND clock_started_at IS NULL AND started_at IS NOT NULL");
}

initializeDatabase();
