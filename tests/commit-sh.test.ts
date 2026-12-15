// scripts/commit.sh refuses a commit that holds a secret, in a throwaway repository.
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, test } from 'vitest'

let repo = ''
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
const commit = () => spawnSync(join(repo, 'scripts/commit.sh'), ['a run'], { cwd: repo, encoding: 'utf8' })

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'commit-sh-'))
  mkdirSync(join(repo, 'scripts'))
  copyFileSync(new URL('../scripts/commit.sh', import.meta.url), join(repo, 'scripts/commit.sh'))
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  writeFileSync(join(repo, '.gitignore'), '.env\n')
  writeFileSync(join(repo, '.env'), 'ANTHROPIC_API_KEY=not-a-real-key-0123456789\nKEYCLOAK_TEST_PASSWORD=pw-0123456789\n')
})

// Each fake secret is put together at run time, so this file holds none of them whole.
const refused = [
  ['an Anthropic key', 'runs/x.txt', 'key: ' + ['sk', 'ant', 'api03', 'fake'].join('-')],
  ['an Authorization header', 'runs/wire.jsonl', '{"authorization":"' + 'Bearer' + ' abcdefghijklmnop"}'],
  ['a JWT', 'runs/token.txt', ['eyJ' + 'hbGciOiJSUzI1NiJ9', 'eyJ' + 'zdWIiOiIxMjM0NTY3ODkwIn0', 'c2lnbmF0dXJlLXNpZ25hdHVyZQ'].join('.')],
  ['a Keycloak client secret', 'keycloak/realm.json', '"' + 'secret": "Zx81kq0PwT3mVb7nLc2rYs9d"'],
  ['the key from .env', 'runs/env.txt', 'not-a-real-key-0123456789'],
  ['a password from .env', 'runs/pw.txt', 'signed in with pw-0123456789'],
]

test.each(refused)('refuses %s', (_, file, text) => {
  mkdirSync(join(repo, file, '..'), { recursive: true })
  writeFileSync(join(repo, file), text + '\n')
  const r = commit()
  expect(r.status).toBe(1)
  expect(r.stderr).toContain('not committing')
  expect(r.stderr).toContain(file)
  expect(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo }).status).not.toBe(0)
})

test('commits a redacted header and text without secrets', () => {
  writeFileSync(join(repo, 'wire.jsonl'), '{"authorization":"Bearer [redacted]"}\nAsk about refunds.\n')
  const r = commit()
  expect(r.status).toBe(0)
  expect(git('log', '--format=%s')).toBe('a run\n')
})
