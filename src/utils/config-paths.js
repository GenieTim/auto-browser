import fs from 'fs'
import path from 'path'

const WEBPAGES_DIR = 'webpages'
const GLOBAL_FIELDS_FILE = 'global-fields.json'

/**
 * Resolve the user's configuration directory (provided by oclif, e.g. ~/.config/auto-browser)
 * and make sure it exists. Installing or upgrading the npm package must never write into
 * the package directory.
 *
 * @param {object} config an oclif Config instance (available as this.config in commands)
 * @returns {string} absolute path to the user's configuration directory
 */
export function getUserConfigDir(config) {
  if (!config?.configDir || typeof config.configDir !== 'string') {
    throw new Error('An oclif Config with a configDir is required to resolve user configuration')
  }

  fs.mkdirSync(config.configDir, {recursive: true})
  return config.configDir
}

/**
 * Directory containing the webpage JSON configurations.
 *
 * @param {object} config an oclif Config instance
 * @returns {string} absolute path to the user's webpages directory
 */
export function getWebpagesDir(config) {
  return path.join(getUserConfigDir(config), WEBPAGES_DIR)
}

/**
 * Path to the global fields file used by the cleverfill instruction.
 *
 * @param {object} config an oclif Config instance
 * @returns {string} absolute path to the user's global-fields.json
 */
export function getGlobalFieldsFile(config) {
  return path.join(getUserConfigDir(config), GLOBAL_FIELDS_FILE)
}

/**
 * List the JSON configuration files in a webpages directory, sorted by name.
 *
 * @param {string} webpagesDir directory to scan
 * @returns {string[]} file names (not full paths)
 */
export function listWebpageFiles(webpagesDir) {
  if (!fs.existsSync(webpagesDir)) {
    return []
  }

  return fs.readdirSync(webpagesDir)
    .filter(file => file.endsWith('.json') && fs.statSync(path.join(webpagesDir, file)).isFile())
    .sort()
}

/**
 * Copy existing configurations from the old package-local locations into the user's
 * configuration directory. Sources are left untouched so nothing is lost if anything
 * goes wrong; files that already exist in the user config directory are never overwritten.
 *
 * @param {object} config an oclif Config instance
 * @param {object} [logger] optional object with log/warn methods
 * @returns {{webpages: number, globalFields: boolean}} what was migrated
 */
export function migrateLegacyConfigs(config, logger = {}) {
  const {log = () => {}} = logger
  const webpagesDir = getWebpagesDir(config)
  const globalFieldsFile = getGlobalFieldsFile(config)
  const legacyRoot = config?.root
  let migratedWebpages = 0
  let migratedGlobalFields = false

  if (!legacyRoot || path.resolve(legacyRoot) === path.resolve(config.configDir)) {
    return {webpages: 0, globalFields: false}
  }

  const legacyWebpagesDir = path.join(legacyRoot, WEBPAGES_DIR)
  if (fs.existsSync(legacyWebpagesDir) && fs.statSync(legacyWebpagesDir).isDirectory()) {
    fs.mkdirSync(webpagesDir, {recursive: true})
    for (const file of listWebpageFiles(legacyWebpagesDir)) {
      const from = path.join(legacyWebpagesDir, file)
      const to = path.join(webpagesDir, file)
      if (!fs.existsSync(to)) {
        fs.copyFileSync(from, to)
        migratedWebpages += 1
        log(`Migrated webpage config ${file} to ${to}`)
      }
    }
  }

  const legacyGlobalFieldsFile = path.join(legacyRoot, GLOBAL_FIELDS_FILE)
  if (fs.existsSync(legacyGlobalFieldsFile) && fs.statSync(legacyGlobalFieldsFile).isFile() && !fs.existsSync(globalFieldsFile)) {
    fs.mkdirSync(path.dirname(globalFieldsFile), {recursive: true})
    fs.copyFileSync(legacyGlobalFieldsFile, globalFieldsFile)
    migratedGlobalFields = true
    log(`Migrated global fields to ${globalFieldsFile}`)
  }

  if (migratedWebpages > 0 || migratedGlobalFields) {
    log(
      `Migrated ${migratedWebpages} webpage config(s)${migratedGlobalFields ? ' and global-fields.json' : ''} ` +
      `from ${legacyRoot} to ${config.configDir}. Original files were kept.`,
    )
  }

  return {webpages: migratedWebpages, globalFields: migratedGlobalFields}
}
