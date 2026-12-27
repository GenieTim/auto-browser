import fs from 'fs'
import path from 'path'

const WEBPAGES_DIR = 'webpages'
const GLOBAL_FIELDS_FILE = 'global-fields.json'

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
 * List the JSON configuration files in a webpages directory, sorted by name.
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
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => entry.name)
    .sort()
}

/**
 * Copy existing configurations from the old package-local locations into the user's
 * configuration directory. Non-destructive and idempotent: existing files in configDir
 * are never overwritten, original files are kept, and no directories are created unless
 * there are files to migrate.
 *
 * @param {object} config an oclif Config instance with configDir and root
 * @param {function} [log] optional logging callback (e.g. msg => this.logToStderr(msg))
 * @returns {{webpages: number, globalFields: boolean}} summary of migrated files
 */
export function migrateLegacyConfigs(config, log = () => {}) {
  const configDir = getConfigDir(config)
  const legacyRoot = config?.root
  if (!legacyRoot || path.resolve(legacyRoot) === path.resolve(configDir)) {
    return {webpages: 0, globalFields: false}
  }

  const webpagesDir = getWebpagesDir(configDir)
  const globalFieldsFile = getGlobalFieldsFile(configDir)
  let migratedWebpages = 0
  let migratedGlobalFields = false

  const legacyWebpagesDir = path.join(legacyRoot, WEBPAGES_DIR)
  const legacyFiles = listWebpageFiles(legacyWebpagesDir)
  for (const file of legacyFiles) {
    const from = path.join(legacyWebpagesDir, file)
    const to = path.join(webpagesDir, file)
    if (!fs.existsSync(to)) {
      fs.mkdirSync(webpagesDir, {recursive: true})
      fs.copyFileSync(from, to)
      migratedWebpages += 1
    }
  }

  const legacyGlobalFieldsFile = path.join(legacyRoot, GLOBAL_FIELDS_FILE)
  if (
    fs.existsSync(legacyGlobalFieldsFile) &&
    fs.statSync(legacyGlobalFieldsFile).isFile() &&
    !fs.existsSync(globalFieldsFile)
  ) {
    fs.mkdirSync(path.dirname(globalFieldsFile), {recursive: true})
    fs.copyFileSync(legacyGlobalFieldsFile, globalFieldsFile)
    migratedGlobalFields = true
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
