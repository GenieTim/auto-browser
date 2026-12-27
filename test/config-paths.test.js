import {describe, it, beforeEach, afterEach} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {
  getUserConfigDir,
  getWebpagesDir,
  getGlobalFieldsFile,
  listWebpageFiles,
  migrateLegacyConfigs,
} from '../src/utils/config-paths.js'
import FillCleverlyInstruction from '../src/instructions/fillCleverly.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

describe('config-paths', () => {
  let tmp
  let configDir
  let root
  let config

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-browser-config-'))
    configDir = path.join(tmp, 'user-config')
    root = path.join(tmp, 'package')
    fs.mkdirSync(root, {recursive: true})
    config = {configDir, root}
  })

  afterEach(() => {
    fs.rmSync(tmp, {recursive: true, force: true})
  })

  it('resolves user paths inside configDir, not the installed package', () => {
    assert.equal(getUserConfigDir(config), configDir)
    assert.ok(fs.existsSync(configDir))
    assert.equal(getWebpagesDir(config), path.join(configDir, 'webpages'))
    assert.equal(getGlobalFieldsFile(config), path.join(configDir, 'global-fields.json'))
  })

  it('requires an oclif config with configDir', () => {
    assert.throws(() => getUserConfigDir({}), /configDir/)
    assert.throws(() => getUserConfigDir(undefined), /configDir/)
  })

  it('lists only json files, sorted, ignoring directories', () => {
    const dir = getWebpagesDir(config)
    assert.deepEqual(listWebpageFiles(dir), [])
    fs.mkdirSync(dir, {recursive: true})
    fs.writeFileSync(path.join(dir, 'b.json'), '{}')
    fs.writeFileSync(path.join(dir, 'a.json'), '{}')
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'hello')
    fs.mkdirSync(path.join(dir, 'c.json'))
    assert.deepEqual(listWebpageFiles(dir), ['a.json', 'b.json'])
  })

  it('migrates legacy configs without overwriting user files or deleting sources', () => {
    fs.mkdirSync(path.join(root, 'webpages'))
    fs.writeFileSync(path.join(root, 'webpages', 'a.json'), '{"name":"old-a"}')
    fs.writeFileSync(path.join(root, 'webpages', 'b.json'), '{"name":"old-b"}')
    fs.writeFileSync(path.join(root, 'global-fields.json'), '[{"selectors":["email"],"text":"old"}]')

    fs.mkdirSync(getWebpagesDir(config), {recursive: true})
    fs.writeFileSync(path.join(getWebpagesDir(config), 'a.json'), '{"name":"user-a"}')

    const messages = []
    const result = migrateLegacyConfigs(config, {log: m => messages.push(m)})
    assert.deepEqual(result, {webpages: 1, globalFields: true})
    assert.equal(fs.readFileSync(path.join(getWebpagesDir(config), 'a.json'), 'utf8'), '{"name":"user-a"}')
    assert.equal(fs.readFileSync(path.join(getWebpagesDir(config), 'b.json'), 'utf8'), '{"name":"old-b"}')
    assert.equal(fs.readFileSync(getGlobalFieldsFile(config), 'utf8'), '[{"selectors":["email"],"text":"old"}]')
    assert.ok(fs.existsSync(path.join(root, 'webpages', 'b.json')))
    assert.ok(fs.existsSync(path.join(root, 'global-fields.json')))
    assert.equal(messages.length, 3)

    // Second run is a no-op
    assert.deepEqual(migrateLegacyConfigs(config, {log: m => messages.push(m)}), {webpages: 0, globalFields: false})
    assert.equal(messages.length, 3)
  })

  it('keeps CLI commands writing to XDG_CONFIG_HOME instead of the package directory', () => {
    const xdg = path.join(tmp, 'xdg')
    const userWebpages = path.join(xdg, 'auto-browser', 'webpages')
    const result = spawnSync(process.execPath, [path.join(repoRoot, 'bin', 'dev.js'), 'browse', '--dryRun'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {...process.env, XDG_CONFIG_HOME: xdg},
    })
    assert.equal(result.status, 0, result.stderr)
    assert.ok(fs.existsSync(userWebpages), 'webpages directory should be created in the user config dir')
    assert.match(result.stdout, /DRY RUN MODE/)
  })

  it('loads global fields from the user config dir in cleverfill', () => {
    const fields = [{selectors: ['email'], text: 'user@example.com'}]
    fs.writeFileSync(getGlobalFieldsFile(config), JSON.stringify(fields))
    const instruction = new FillCleverlyInstruction({config})
    assert.equal(instruction.globalFieldsFile, getGlobalFieldsFile(config))
    assert.deepEqual(instruction.globalFields, fields)
  })

  it('refuses to write global fields when no oclif config is available', async () => {
    const instruction = new FillCleverlyInstruction()
    assert.equal(instruction.globalFieldsFile, null)
    await assert.rejects(() => instruction.createInteractively(), /oclif config directory/)
  })
})
