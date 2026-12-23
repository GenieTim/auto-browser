import replaceVariables from './replaceVariables.js'
import sandman from './sandman.js'

/**
 * Turn the "success" entry of a configuration into a rule object
 *
 * @param {string|object|undefined} success a text, or {text, selector}
 * @returns {object|null} the rule, or null if none is configured
 */
export function parseSuccessRule(success) {
  if (success === undefined) {
    return null
  }

  const rule = typeof success === 'string' ? {text: success} : success
  const entries = Object.entries(rule ?? {})
  const isValid =
    entries.length > 0 &&
    entries.every(([key, value]) => ['text', 'selector'].includes(key) && typeof value === 'string' && value.trim())
  if (!isValid) {
    throw new Error('Invalid "success" rule: expected a text, or an object with "text" and/or "selector"')
  }

  return Object.fromEntries(entries.map(([key, value]) => [key, replaceVariables(value)]))
}

/**
 * Check whether one frame fulfills all parts of the rule
 *
 * @param {module.puppeteer.Frame} frame the frame to inspect
 * @param {object} rule the rule, as returned by parseSuccessRule()
 * @returns {Promise<boolean>} true if the visible content matches
 */
async function frameMatches(frame, {text, selector}) {
  if (selector) {
    const element = await frame.$(selector)
    if (!element || !(await element.isVisible())) {
      return false
    }
  }

  if (text) {
    return frame.evaluate(expected => {
      const normalize = value => value.replace(/\s+/g, ' ').trim().toLowerCase()
      // innerText skips text hidden by display/visibility
      // eslint-disable-next-line no-undef
      return normalize(document.body?.innerText ?? '').includes(normalize(expected))
    }, text)
  }

  return true
}

/**
 * Poll the pages until the rule matches in any of their frames
 *
 * @param {Function} getPages returns the pages to inspect
 * @param {object} rule the rule, as returned by parseSuccessRule()
 * @param {AbortSignal} signal stops the polling when aborted
 * @returns {Promise<boolean>} true on a match, false if aborted
 */
export async function waitForSuccess(getPages, rule, signal) {
  while (!signal.aborted) {
    const pages = await getPages().catch(() => [])
    for (const frame of pages.flatMap(page => page.frames())) {
      // frames may navigate or detach while being inspected: just try again later
      if (await frameMatches(frame, rule).catch(() => false)) {
        return !signal.aborted
      }
    }

    await sandman.sleep(500)
  }

  return false
}
