import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import GenerateCommand from '../src/commands/generate.js'
import FillCleverlyInstruction from '../src/instructions/fillCleverly.js'
import {getGlobalFieldsFile, getWebpagesDir} from '../src/utils/config-paths.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cliPath = path.join(repoRoot, 'bin', 'run.js')
const logger = {log() {}, warn() {}, error() {}}

function makeTempDir(t, prefix = 'auto-browser-config-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  return dir
}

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

test('config paths are resolved below the supplied config directory', () => {
  const configDir = path.join('some', 'user-config')
  assert.equal(getWebpagesDir(configDir), path.join(configDir, 'webpages'))
  assert.equal(getGlobalFieldsFile(configDir), path.join(configDir, 'global-fields.json'))
})

test('list reads webpages from configDir and handles a missing directory', t => {
  const emptyConfigDir = path.join(makeTempDir(t), 'not-created')
  const emptyResult = runCli(emptyConfigDir, ['list', '--json'])
  assertSucceeded(emptyResult)
  assert.deepEqual(JSON.parse(emptyResult.stdout), [])
  assert.equal(fs.existsSync(emptyConfigDir), false)

  // Brackets are legal in user paths and must not be interpreted as a glob.
  const configDir = makeTempDir(t, 'auto-browser-[config]-')
  writeWebpage(configDir, 'alpha.example.json', {
    name: 'Alpha Config',
    instructions: [{goto: 'https://example.invalid'}],
  })
  writeWebpage(configDir, 'beta.example.json', {
    name: 'Beta Config',
    instructions: [{goto: 'https://example.invalid'}, {sleep: 1}],
  })
  fs.writeFileSync(path.join(configDir, 'notes.txt'), 'not a webpage', 'utf8')
  fs.mkdirSync(path.join(getWebpagesDir(configDir), 'folder.json'))

  const result = runCli(configDir, ['list', '--json'])
  assertSucceeded(result)
  const pages = JSON.parse(result.stdout)
  assert.deepEqual(pages.map(page => page.file).sort(), ['alpha.example.json', 'beta.example.json'])
  assert.deepEqual(pages.find(page => page.file === 'beta.example.json'), {
    file: 'beta.example.json',
    name: 'Beta Config',
    page: 'https://example.invalid',
    instructionCount: 2,
  })
})

test('browse --dryRun validates configurations from configDir', t => {
  const configDir = makeTempDir(t)
  writeWebpage(configDir, 'alpha.example.json', {
    name: 'Alpha Config',
    instructions: [{goto: 'https://example.invalid'}],
  })
  writeWebpage(configDir, 'beta.example.json', {
    name: 'Beta Config',
    instructions: [{goto: 'https://example.invalid'}, {sleep: 1}],
  })

  const allResult = runCli(configDir, ['browse', '--dryRun'])
  assertSucceeded(allResult)
  assert.match(allResult.stdout, /alpha\.example\.json: Alpha Config/)
  assert.match(allResult.stdout, /beta\.example\.json: Beta Config/)
  assert.match(allResult.stdout, /2 valid, 0 invalid/)

  const namedResult = runCli(configDir, ['browse', 'beta.example.json', '--dryRun'])
  assertSucceeded(namedResult)
  assert.doesNotMatch(namedResult.stdout, /Alpha Config/)
  assert.match(namedResult.stdout, /beta\.example\.json: Beta Config/)
  assert.match(namedResult.stdout, /1 valid, 0 invalid/)

  const emptyResult = runCli(path.join(configDir, 'missing'), ['browse', '--dryRun'])
  assertSucceeded(emptyResult)
  assert.match(emptyResult.stdout, /0 valid, 0 invalid/)
})

test('generate creates the user webpages directory and saves there', t => {
  const configDir = makeTempDir(t)
  const command = new GenerateCommand([], {bin: 'auto-browser', configDir})
  const site = {
    name: 'Generated Config',
    instructions: [{goto: 'https://example.test/start'}, {click: '#start'}],
  }

  const target = command.saveConfiguration(site)

  assert.equal(target, path.join(getWebpagesDir(configDir), 'example.test.json'))
  assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), site)
  assert.equal(fs.existsSync(path.join(repoRoot, 'webpages', 'example.test.json')), false)
})

test('cleverfill reads and writes global fields in configDir', t => {
  const fields = [{selectors: ['firstname', 'vorname'], text: 'Ada'}]
  const existingConfigDir = makeTempDir(t)
  fs.writeFileSync(getGlobalFieldsFile(existingConfigDir), JSON.stringify(fields), 'utf8')

  const loaded = new FillCleverlyInstruction(logger, existingConfigDir)
  assert.equal(loaded.globalFieldsFile, getGlobalFieldsFile(existingConfigDir))
  assert.deepEqual(loaded.globalFields, fields)

  const newConfigDir = path.join(makeTempDir(t), 'new-config-dir')
  const created = new FillCleverlyInstruction(logger, newConfigDir)
  assert.deepEqual(created.globalFields, [])
  created.globalFields.push(fields[0])
  created.saveGlobalFields()

  assert.equal(created.globalFieldsFile, getGlobalFieldsFile(newConfigDir))
  assert.deepEqual(JSON.parse(fs.readFileSync(created.globalFieldsFile, 'utf8')), fields)
})
