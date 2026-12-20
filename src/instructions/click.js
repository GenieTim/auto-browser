import asyncForEach from '../utils/async-foreach.js'
import {input} from '@inquirer/prompts'
import replaceVariables from '../utils/replaceVariables.js'
import {getCheckedState} from '../utils/checkbox.js'

/**
 * The click selector in browser
 */
class ClickInstruction {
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
   * @param {object} instruction the instructions, as created by createInteractively()
   * @param {module.puppeteer.Browser} driver the browser to execute upon
   * @param {object} _ an object to populate/read from to exchange data between instructions
   */
  async follow(instruction, driver, _) {
    if (instruction instanceof Object) {
      const execute = () =>
        instruction.multiple
          ? this.clickMultiple(instruction, driver)
          : this.clickOne(instruction.selector, driver, instruction)

      if (instruction.optional) {
        try {
          return await execute()
        } catch (error) {
          this.logger.warn(`Optional click skipped (${instruction.selector}): ${error.message}`)
          return
        }
      }

      return execute()
    }

    return this.clickOne(instruction, driver)
  }

  /**
   * Create this instruction by requesting data from the user via CI
   */
  async createInteractively() {
    return input({message: 'What is the selector of what to click?'})
  }

  /**
   * Click elements in case of a
   *
   * @param {object} instruction more detailed instruction
   * @param {module.puppeteer.Browser} driver the page to click in
   */
  async clickMultiple(instruction, driver) {
    const selector = replaceVariables(instruction.selector)
    let elements = await driver.$$(selector)
    switch (instruction.multiple) {
      case 'last':
        await this.clickElement(elements[elements.length - 1], instruction)
        break
      case 'first':
        await this.clickElement(elements[0], instruction)
        break
      case 'all':
        await asyncForEach(elements, async (element) => {
          await this.clickElement(element, instruction)
        })
    }
  }

  /**
   * Click an element, unless this would untick a checkbox
   *
   * @param {module.puppeteer.ElementHandle} element the element to click
   * @param {object} options {toggle} to also click checkboxes which are ticked already
   */
  async clickElement(element, options) {
    if (!(await this.isAlreadyTicked(element, options))) {
      await element.click()
    }
  }

  /**
   * @param {module.puppeteer.ElementHandle} element the element about to be clicked
   * @param {object} options the click options
   * @returns {Promise<boolean>} true if clicking would untick a checkbox
   */
  async isAlreadyTicked(element, {toggle}) {
    return !toggle && (await element.evaluate(getCheckedState).catch(() => null)) === true
  }

  /**
   * Click only one element
   *
   * @param {string} selector the DOM selector
   * @param {module.puppeteer.Browser} driver the browser page to execute upon
   * @param {object} [options] {toggle} to also click checkboxes which are ticked already
   */
  async clickOne(selector, driver, options = {}) {
    selector = replaceVariables(selector)
    const element = await driver.$(selector).catch(() => null)
    if (element && (await this.isAlreadyTicked(element, options))) {
      this.logger.log(`Checkbox already ticked, not clicking ${selector}`)
      return
    }

    try {
      if (!selector.includes('>>>')) {
        try {
          // prevent all possible tab juggling until there are appropriate instructions
          await driver.evaluate((sel) => {
            return new Promise((resolve) => {
              // eslint-disable-next-line no-undef
              const target = document.querySelector(sel)
              if (target) {
                target.target = '_self'
                target.setAttribute('target', '_self')
              }

              resolve()
            })
          }, selector)
        } catch (error) {
          this.logger.warn(error)
        }
      }

      await driver.click(selector)
    } catch (error) {
      this.logger.warn('Click failed on ' + selector + ', using fall-back js click. Error: ' + error)
      // throws:
      await driver.evaluate((sel) => {
        // eslint-disable-next-line no-undef
        return document.querySelector(sel).click()
      }, selector)
    }
  }
}

ClickInstruction.identifier = 'click'
ClickInstruction.description = 'Click on something'

// module.exports = ClickInstruction
export default ClickInstruction
