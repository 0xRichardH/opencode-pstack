import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

test('sync imports only the official Claude harness, tracks its changes and keeps the accepted revision on failure', t => {
  const temporary = mkdtempSync(join(tmpdir(), 'pstack-sync-test-'))
  t.after(() => rmSync(temporary, { recursive: true, force: true }))
  const source = join(temporary, 'source')
  const plugin = join(temporary, 'plugin')
  const path = 'harness/pstack/claude-code'
  const harness = join(source, path)
  cpSync('vendor/pstack', harness, { recursive: true })
  mkdirSync(plugin)
  for (const file of ['package.json', 'package-lock.json']) cpSync(file, join(plugin, file))
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim()
  function commit() {
    git('add', '--force', '--all', '--', '.')
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'test: snapshot')
    return git('rev-parse', 'HEAD')
  }
  const sync = () => execFileSync(process.execPath, [resolve('scripts/sync.mjs'), '--checkout', source], { cwd: plugin, stdio: 'pipe' })
  const readJson = file => JSON.parse(readFileSync(join(plugin, file), 'utf8'))
  const lock = () => readJson('pstack.lock.json')
  function checkPackageVersion(version) {
    assert.equal(readJson('package.json').version, version)
    const npmLock = readJson('package-lock.json')
    assert.equal(npmLock.version, version)
    assert.equal(npmLock.packages[''].version, version)
  }
  git('init', '-q')
  const removed = 'skills/poteto-mode/playbooks/fixture.md'
  writeFileSync(join(harness, removed), 'Temporary playbook\n')
  const initial = commit()
  sync()
  assert.equal(lock().commit, initial)
  assert.equal(lock().repository, 'https://github.com/cursor/plugins')
  assert.equal(lock().path, path)
  const oldVersion = lock().version
  mkdirSync(join(source, 'pstack'))
  writeFileSync(join(source, 'pstack/plugin.json'), '{"version":"999.0.0"}\n')
  commit()
  sync()
  assert.equal(lock().commit, initial)

  const extraSkill = 'skills/fixture/SKILL.md'
  mkdirSync(join(harness, 'skills/fixture'))
  writeFileSync(join(harness, extraSkill), '---\nname: fixture\ndescription: Fixture\n---\nHello.\n')
  const prompt = 'agents/comment-sicko.md'
  writeFileSync(join(harness, prompt), 'Changed fixture prompt\n', { flag: 'a' })
  rmSync(join(harness, removed))
  const changed = commit()
  sync()
  assert.equal(lock().commit, changed)
  assert.equal(lock().version, oldVersion)
  const shipped = join(plugin, 'vendor/pstack')
  assert.deepEqual(readFileSync(join(shipped, prompt)), readFileSync(join(harness, prompt)))
  assert.ok(!existsSync(join(shipped, 'pstack/plugin.json')))
  assert.ok(existsSync(join(shipped, extraSkill)))
  assert.ok(!existsSync(join(shipped, removed)))
  sync()
  assert.equal(lock().commit, changed)
  const nextVersion = '999.0.1'
  for (const file of ['plugin.json', '.claude-plugin/plugin.json']) {
    const manifest = JSON.parse(readFileSync(join(harness, file), 'utf8'))
    writeFileSync(join(harness, file), JSON.stringify({ ...manifest, version: nextVersion }))
  }
  const bumped = commit()
  sync()
  assert.equal(lock().commit, bumped)
  assert.equal(lock().version, nextVersion)
  checkPackageVersion(nextVersion)
  writeFileSync(join(harness, extraSkill), '[Missing](./missing.md)\n', { flag: 'a' })
  commit()
  assert.throws(sync, /Broken reference.*missing\.md/)
  assert.equal(lock().commit, bumped)
  assert.doesNotMatch(readFileSync(join(shipped, extraSkill), 'utf8'), /Missing/)
  git('restore', '--source', bumped, '--', path)
  writeFileSync(join(harness, '.claude-plugin/plugin.json'), '{"name":"pstack","version":"different"}\n')
  commit()
  assert.throws(sync, /Claude manifest/)
  assert.equal(lock().commit, bumped)
  checkPackageVersion(nextVersion)
})
