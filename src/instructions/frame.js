import {input} from '@inquirer/prompts'
import replaceVariables from '../utils/replaceVariables.js'

/**
 * Switch execution context into an iframe or back to the main page
 */
class FrameInstruction {
  /**
   * Instantiate this class
   *
   * @param {Object} logger an instance of a class with methods: log, warn, error
   */
  constructor(logger) {
    this.logger = logger
  }

  /**
   * Run/Execute/Follow this instruction
   *
   * @param {string|object|null} instruction the iframe selector, {selector, timeout, optional}, or null/'main'/'top' to reset
   * @param {module.puppeteer.Page|module.puppeteer.Frame} driver the current page or frame
   * @param {object} context shared instruction context across instructions
   */
  async follow(instruction, driver, context) {
    if (instruction === null || instruction === 'main' || instruction === 'top' || instruction === '') {
      context.frame = null
      this.logger.log('Switched back to main page frame')
      return
    }

    const isObject = instruction instanceof Object
    const rawSelector = isObject ? instruction.selector : instruction
    const timeout = isObject && instruction.timeout ? instruction.timeout : 30_000
    const optional = isObject ? Boolean(instruction.optional) : false
    const selector = replaceVariables(rawSelector)

    try {
      await driver.waitForSelector(selector, {timeout})
      const iframeElement = await driver.$(selector)
      if (!iframeElement) {
        throw new Error(`Iframe element not found: ${selector}`)
      }

      const frame = await iframeElement.contentFrame()
      if (!frame) {
        throw new Error(`Could not resolve contentFrame for: ${selector}`)
      }

      context.frame = frame
      this.logger.log(`Switched to iframe: ${selector}`)
    } catch (error) {
      if (optional) {
        this.logger.warn(`Optional frame switch skipped (${selector}): ${error.message}`)
        return
      }

      throw error
    }
  }

  /**
   * Create this instruction by requesting data from the user via CI
   */
  async createInteractively() {
    const selector = await input({message: 'What is the iframe selector (or "main" to exit)?'})
    return selector === 'main' ? null : selector
  }
}

FrameInstruction.identifier = 'frame'
FrameInstruction.description = 'Switch execution context into an iframe or back to the main page'

export default FrameInstruction
