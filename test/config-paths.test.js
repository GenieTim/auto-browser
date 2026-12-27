import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {describe, it, beforeEach, afterEach} from 'node:test'
import {fileURLToPath} from 'node:url'
import GenerateCommand from '../src/commands/generate.js'
import FillCleverlyInstruction from '../src/instructions/fillCleverly.js'
import {
  getConfigDir,
  getGlobalFieldsFile,
  getWebpagesDir,
  listWebpageFiles,
  migrateLegacyConfigs,
} from '../src/utils/config-paths.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const cliPath = path.join(repoRoot, 'bin', 'run.js')
const logger = {log() {}, warn() {}, error() {}}

function writeWebpage(configDir, filename, config) {
  const webpagesDir = getWebpagesDir(configDir)
  fs.mkdirSync(webpagesDir, {recursive: true})
  fs.writeFileSync(path.join(webpagesDir, filename), JSON.stringify(config), 'utf8')
}

function runCli(configDir, args) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {...process.env, AUTO_BROWSER_CONFIG_DIR: configDir, NO_COLOR: '1'},
    timeout: 30_000,
  })
}

function assertSucceeded(result) {
  assert.equal(
    result.status,
    0,
    `CLI exited with ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}\nerror: ${result.error}`,
  )
}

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

  it('resolves user paths without creating directories on read', () => {
    assert.equal(getConfigDir(config), configDir)
    assert.equal(getConfigDir(configDir), configDir)
    assert.equal(getWebpagesDir(config), path.join(configDir, 'webpages'))
    assert.equal(getGlobalFieldsFile(config), path.join(configDir, 'global-fields.json'))
    assert.equal(fs.existsSync(configDir), false)
  })

  it('requires a valid oclif config or directory path', () => {
    assert.throws(() => getConfigDir({}), /configDir/)
    assert.throws(() => getConfigDir(undefined), /configDir/)
    assert.throws(() => getConfigDir(''), /configDir/)
  })

  it('lists only json files, sorted, ignoring directories and missing dirs', () => {
    const dir = getWebpagesDir(config)
    assert.deepEqual(listWebpageFiles(dir), [])

    // Also verify special glob characters like brackets in paths work safely
    const bracketDir = path.join(tmp, 'dir-[with]-brackets', 'webpages')
    fs.mkdirSync(bracketDir, {recursive: true})
    fs.writeFileSync(path.join(bracketDir, 'b.json'), '{}')
    fs.writeFileSync(path.join(bracketDir, 'a.json'), '{}')
    fs.writeFileSync(path.join(bracketDir, 'notes.txt'), 'ignored')
    fs.writeFileSync(path.join(bracketDir, '.disabled.json'), '{}')
    fs.mkdirSync(path.join(bracketDir, 'nested.json'))
    assert.deepEqual(listWebpageFiles(bracketDir), ['a.json', 'b.json'])
  })

  it('migrates legacy configs non-destructively, idempotently, and lazily', () => {
    // Nothing to migrate -> does not create configDir
    const emptyLog = []
    assert.deepEqual(migrateLegacyConfigs(config, m => emptyLog.push(m)), {
      webpages: 0,
      globalFields: false,
    })
    assert.equal(fs.existsSync(configDir), false)
    assert.equal(emptyLog.length, 0)

    // Populate legacy files in package root
    fs.mkdirSync(path.join(root, 'webpages'))
    fs.writeFileSync(path.join(root, 'webpages', 'a.json'), '{"name":"old-a"}')
    fs.writeFileSync(path.join(root, 'webpages', 'b.json'), '{"name":"old-b"}')
    fs.writeFileSync(path.join(root, 'global-fields.json'), '[{"selectors":["email"],"text":"old"}]')

    // Pre-existing user config for a.json must not be overwritten
    fs.mkdirSync(getWebpagesDir(config), {recursive: true})
    fs.writeFileSync(path.join(getWebpagesDir(config), 'a.json'), '{"name":"user-a"}')

    const messages = []
    const first = migrateLegacyConfigs(config, m => messages.push(m))
    assert.deepEqual(first, {webpages: 1, globalFields: true})
    assert.equal(fs.readFileSync(path.join(getWebpagesDir(config), 'a.json'), 'utf8'), '{"name":"user-a"}')
    assert.equal(fs.readFileSync(path.join(getWebpagesDir(config), 'b.json'), 'utf8'), '{"name":"old-b"}')
    assert.equal(fs.readFileSync(getGlobalFieldsFile(config), 'utf8'), '[{"selectors":["email"],"text":"old"}]')
    assert.ok(fs.existsSync(path.join(root, 'webpages', 'b.json')))
    assert.ok(fs.existsSync(path.join(root, 'global-fields.json')))
    assert.equal(messages.length, 1)

    // Second run is a no-op
    assert.deepEqual(migrateLegacyConfigs(config, m => messages.push(m)), {
      webpages: 0,
      globalFields: false,
    })
    assert.equal(messages.length, 1)
  })

  it('does not bring back migrated files that the user deleted', () => {
    fs.mkdirSync(path.join(root, 'webpages'))
    fs.writeFileSync(path.join(root, 'webpages', 'a.json'), '{}')
    fs.writeFileSync(path.join(root, 'global-fields.json'), '[]')
    assert.deepEqual(migrateLegacyConfigs(config), {webpages: 1, globalFields: true})

    fs.rmSync(path.join(getWebpagesDir(config), 'a.json'))
    fs.rmSync(getGlobalFieldsFile(config))
    assert.deepEqual(migrateLegacyConfigs(config), {webpages: 0, globalFields: false})
    assert.deepEqual(listWebpageFiles(getWebpagesDir(config)), [])

    // another installation is still migrated
    const otherRoot = path.join(tmp, 'other-package')
    fs.cpSync(root, otherRoot, {recursive: true})
    assert.deepEqual(migrateLegacyConfigs({configDir, root: otherRoot}), {webpages: 1, globalFields: true})
  })

  it('logs failed migrations instead of throwing, and retries them', () => {
    fs.mkdirSync(path.join(root, 'webpages'))
    fs.writeFileSync(path.join(root, 'webpages', 'a.json'), '{}')
    // a file in place of the webpages directory makes copying fail
    fs.mkdirSync(configDir)
    fs.writeFileSync(getWebpagesDir(config), '')

    const messages = []
    assert.deepEqual(migrateLegacyConfigs(config, m => messages.push(m)), {webpages: 0, globalFields: false})
    assert.equal(messages.length, 1)
    assert.match(messages[0], /Could not migrate .*a\.json/)

    fs.rmSync(getWebpagesDir(config))
    assert.deepEqual(migrateLegacyConfigs(config), {webpages: 1, globalFields: false})
  })

  it('skips migration when the config directory is overridden', () => {
    fs.mkdirSync(path.join(root, 'webpages'))
    fs.writeFileSync(path.join(root, 'webpages', 'a.json'), '{}')
    const scopedEnvVar = key => (key === 'CONFIG_DIR' ? configDir : undefined)
    assert.deepEqual(migrateLegacyConfigs({...config, scopedEnvVar}), {webpages: 0, globalFields: false})
    assert.equal(fs.existsSync(configDir), false)
  })

  it('lists symlinked configs and ignores dangling links', {skip: process.platform === 'win32'}, () => {
    const dir = getWebpagesDir(config)
    fs.mkdirSync(dir, {recursive: true})
    fs.writeFileSync(path.join(tmp, 'real.json'), '{}')
    fs.symlinkSync(path.join(tmp, 'real.json'), path.join(dir, 'link.json'))
    fs.symlinkSync(path.join(tmp, 'missing.json'), path.join(dir, 'dangling.json'))
    fs.symlinkSync(tmp, path.join(dir, 'directory.json'))
    assert.deepEqual(listWebpageFiles(dir), ['link.json'])
  })

  it('skips migration when configDir is the same as root (dev mode)', () => {
    fs.mkdirSync(path.join(root, 'webpages'))
    fs.writeFileSync(path.join(root, 'webpages', 'a.json'), '{}')
    assert.deepEqual(migrateLegacyConfigs({configDir: root, root}), {
      webpages: 0,
      globalFields: false,
    })
  })

  it('generate creates webpagesDir and saves configs outside the package', () => {
    const command = new GenerateCommand([], {bin: 'auto-browser', configDir, root})
    const site = {
      name: 'Generated Config',
      instructions: [{goto: 'https://example.test/start'}, {click: '#start'}],
    }

    const target = command.saveConfiguration(site)
    assert.equal(target, path.join(getWebpagesDir(configDir), 'example.test.json'))
    assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), site)
  })

  it('cleverfill loads and saves global-fields.json in configDir', async () => {
    const fields = [{selectors: ['firstname', 'vorname'], text: 'Ada'}]
    fs.mkdirSync(configDir, {recursive: true})
    fs.writeFileSync(getGlobalFieldsFile(configDir), JSON.stringify(fields))

    const fromCommand = new FillCleverlyInstruction({config})
    assert.equal(fromCommand.globalFieldsFile, getGlobalFieldsFile(configDir))
    assert.deepEqual(fromCommand.globalFields, fields)

    const freshDir = path.join(tmp, 'fresh-config')
    const created = new FillCleverlyInstruction(logger, freshDir)
    assert.deepEqual(created.globalFields, [])
    created.globalFields.push(fields[0])
    created.saveGlobalFields()
    assert.deepEqual(JSON.parse(fs.readFileSync(getGlobalFieldsFile(freshDir), 'utf8')), fields)

    const withoutConfig = new FillCleverlyInstruction(logger)
    assert.equal(withoutConfig.globalFieldsFile, null)
    await assert.rejects(() => withoutConfig.createInteractively(), /oclif config directory/)
  })

  it('CLI list --json and browse --dryRun read from AUTO_BROWSER_CONFIG_DIR with clean stdout', () => {
    const cliConfigDir = path.join(tmp, 'cli-[config]')
    writeWebpage(cliConfigDir, 'alpha.example.json', {
      name: 'Alpha Config',
      instructions: [{goto: 'https://example.invalid'}],
    })
    writeWebpage(cliConfigDir, 'beta.example.json', {
      name: 'Beta Config',
      instructions: [{goto: 'https://example.invalid'}, {sleep: 1}],
    })

    // list --json must print valid JSON only
    const listResult = runCli(cliConfigDir, ['list', '--json'])
    assertSucceeded(listResult)
    const pages = JSON.parse(listResult.stdout)
    // nothing from the checkout may leak into an overridden config directory
    assert.equal(pages.length, 2)
    assert.ok(pages.some(page => page.file === 'alpha.example.json' && page.name === 'Alpha Config'))
    assert.ok(
      pages.some(
        page =>
          page.file === 'beta.example.json' &&
          page.name === 'Beta Config' &&
          page.instructionCount === 2,
      ),
    )

    // browse --dryRun on a specific config validates only that file
    const dryRunResult = runCli(cliConfigDir, ['browse', 'beta.example.json', '--dryRun'])
    assertSucceeded(dryRunResult)
    assert.match(dryRunResult.stdout, /beta\.example\.json: Beta Config/)
    assert.match(dryRunResult.stdout, /1 valid, 0 invalid/)

    // browse with an unknown config fails cleanly without launching a browser
    const unknownResult = runCli(cliConfigDir, ['browse', 'does-not-exist.json', '--dryRun'])
    assert.notEqual(unknownResult.status, 0)
    assert.match(unknownResult.stderr, /Unknown webpage config "does-not-exist\.json"/)
  })
})
