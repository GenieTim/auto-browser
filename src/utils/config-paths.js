import path from 'path'

/**
 * Get the directory containing the user's webpage configurations.
 *
 * @param {string} configDir the per-user configuration directory provided by oclif
 * @returns {string} path to the webpages directory
 */
export function getWebpagesDir(configDir) {
  return path.join(configDir, 'webpages')
}

/**
 * Get the path to the user's global form-filling fields.
 *
 * @param {string} configDir the per-user configuration directory provided by oclif
 * @returns {string} path to the global fields file
 */
export function getGlobalFieldsFile(configDir) {
  return path.join(configDir, 'global-fields.json')
}
