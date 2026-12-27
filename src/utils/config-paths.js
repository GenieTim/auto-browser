import fs from 'fs'
import path from 'path'

const WEBPAGES_DIR = 'webpages'
const GLOBAL_FIELDS_FILE = 'global-fields.json'
// lists the legacy roots that were already migrated, one per line
const MIGRATION_MARKER_FILE = '.migrated-legacy-roots'

/**
 * Resolve the per-user configuration directory from an oclif Config object
 * or an explicit directory path. Pure / read-only: does not create directories.
 *
 * @param {object|string} configOrDir oclif Config instance (this.config) or directory path
 * @returns {string} path to the user's configuration directory
 */
export function getConfigDir(configOrDir) {
  const dir = typeof configOrDir === 'string' ? configOrDir : configOrDir?.configDir
  if (!dir || typeof dir !== 'string') {
    throw new Error('An oclif Config with a configDir is required to resolve user configuration')
  }

  return dir
}

/**
 * Get the directory containing the user's webpage JSON configurations.
 *
 * @param {object|string} configOrDir oclif Config instance or directory path
 * @returns {string} path to the webpages directory
 */
export function getWebpagesDir(configOrDir) {
  return path.join(getConfigDir(configOrDir), WEBPAGES_DIR)
}

/**
 * Get the path to the user's global form-filling fields file.
 *
 * @param {object|string} configOrDir oclif Config instance or directory path
 * @returns {string} path to global-fields.json
 */
export function getGlobalFieldsFile(configOrDir) {
  return path.join(getConfigDir(configOrDir), GLOBAL_FIELDS_FILE)
}

/**
 * Check whether a directory entry is a file, following symlinks.
 *
 * @param {string} dir directory containing the entry
 * @param {fs.Dirent} entry the entry to check
 * @returns {boolean} true for files and for symlinks pointing to files
 */
function isFileEntry(dir, entry) {
  if (entry.isSymbolicLink()) {
    // undefined for dangling links
    return fs.statSync(path.join(dir, entry.name), {throwIfNoEntry: false})?.isFile() ?? false
  }

  return entry.isFile()
}

/**
 * List the JSON configuration files in a webpages directory, sorted by name.
 * Hidden files (starting with a dot) are ignored.
 * Returns an empty array if the directory does not exist.
 *
 * @param {string} webpagesDir directory to scan
 * @returns {string[]} sorted file basenames
 */
export function listWebpageFiles(webpagesDir) {
  let entries = []
  try {
    entries = fs.readdirSync(webpagesDir, {withFileTypes: true})
  } catch (error) {
    if (error.code === 'ENOENT') {
      return []
    }

    throw error
  }

  return entries
    .filter(
      entry =>
        !entry.name.startsWith('.') && entry.name.endsWith('.json') && isFileEntry(webpagesDir, entry),
    )
    .map(entry => entry.name)
    .sort()
}

/**
 * Copy existing configurations from the old package-local locations into the user's
 * configuration directory. Non-destructive: existing files in configDir are never
 * overwritten, original files are kept, and no directories are created unless there are
 * files to migrate. Each legacy root is migrated only once, so files the user deletes
 * from configDir afterwards stay deleted. Skipped if the user overrides the
 * configuration directory (AUTO_BROWSER_CONFIG_DIR). Failures are logged, not thrown,
 * and retried on the next run.
 *
 * @param {object} config an oclif Config instance with configDir and root
 * @param {function} [log] optional logging callback (e.g. msg => this.logToStderr(msg))
 * @returns {{webpages: number, globalFields: boolean}} summary of migrated files
 */
export function migrateLegacyConfigs(config, log = () => {}) {
  const configDir = getConfigDir(config)
  const legacyRoot = config?.root
  if (
    !legacyRoot ||
    config.scopedEnvVar?.('CONFIG_DIR') ||
    path.resolve(legacyRoot) === path.resolve(configDir)
  ) {
    return {webpages: 0, globalFields: false}
  }

  const markerFile = path.join(configDir, MIGRATION_MARKER_FILE)
  const migratedRoots = fs.existsSync(markerFile) ? fs.readFileSync(markerFile, 'utf8').split('\n') : []
  if (migratedRoots.includes(path.resolve(legacyRoot))) {
    return {webpages: 0, globalFields: false}
  }

  const webpagesDir = getWebpagesDir(configDir)
  const globalFieldsFile = getGlobalFieldsFile(configDir)
  let migratedWebpages = 0
  let migratedGlobalFields = false
  let failed = false
  const attempt = (description, action) => {
    try {
      action()
      return true
    } catch (error) {
      failed = true
      log(`Could not ${description}: ${error.message}`)
      return false
    }
  }

  const legacyWebpagesDir = path.join(legacyRoot, WEBPAGES_DIR)
  const legacyFiles = listWebpageFiles(legacyWebpagesDir)
  for (const file of legacyFiles) {
    const from = path.join(legacyWebpagesDir, file)
    const to = path.join(webpagesDir, file)
    if (
      !fs.existsSync(to) &&
      attempt(`migrate ${from}`, () => {
        fs.mkdirSync(webpagesDir, {recursive: true})
        fs.copyFileSync(from, to)
      })
    ) {
      migratedWebpages += 1
    }
  }

  const legacyGlobalFieldsFile = path.join(legacyRoot, GLOBAL_FIELDS_FILE)
  const hasLegacyGlobalFields =
    fs.existsSync(legacyGlobalFieldsFile) && fs.statSync(legacyGlobalFieldsFile).isFile()
  if (hasLegacyGlobalFields && !fs.existsSync(globalFieldsFile)) {
    migratedGlobalFields = attempt(`migrate ${legacyGlobalFieldsFile}`, () => {
      fs.mkdirSync(path.dirname(globalFieldsFile), {recursive: true})
      fs.copyFileSync(legacyGlobalFieldsFile, globalFieldsFile)
    })
  }

  if (!failed && (legacyFiles.length > 0 || hasLegacyGlobalFields)) {
    // only written after a complete migration, so that a failed one is retried
    attempt(`write ${markerFile}`, () => {
      fs.mkdirSync(configDir, {recursive: true})
      fs.appendFileSync(markerFile, path.resolve(legacyRoot) + '\n', 'utf8')
    })
  }

  if (migratedWebpages > 0 || migratedGlobalFields) {
    const parts = []
    if (migratedWebpages > 0) {
      parts.push(`${migratedWebpages} webpage config(s)`)
    }

    if (migratedGlobalFields) {
      parts.push('global-fields.json')
    }

    log(
      `Migrated ${parts.join(' and ')} from ${legacyRoot} to ${configDir}. Original files were kept.`,
    )
  }

  return {webpages: migratedWebpages, globalFields: migratedGlobalFields}
}
