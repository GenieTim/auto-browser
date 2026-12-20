import asyncForEach from '../utils/async-foreach.js'
import sandman from '../utils/sandman.js'
import {getCheckedState} from '../utils/checkbox.js'

/**
 * Submit a form
 */
class SubmitInstruction {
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
    return this.submitForm(instruction, driver)
  }

  /**
   * Create this instruction by requesting data from the user via CI
   */
  async createInteractively() {
    return {}
  }

  /**
   * (Try to) submit the form, if all its required fields are filled.
   * Missing required checkboxes are ticked, any other missing field blocks the submit.
   *
   * @param {object} instruction {optional} to only warn if the form is incomplete
   * @param {module.puppeteer.Browser} driver the browser page to execute upon
   */
  async submitForm(instruction, driver) {
    // Find the form with the most fields to avoid submitting search forms
    const formWithMostFields = await driver.evaluate(() => {
      const forms = Array.from(document.querySelectorAll('form'))
      if (forms.length === 0) return null

      // Count input fields in each form
      const formsWithCounts = forms.map((form, index) => {
        const fieldCount = form.querySelectorAll('input, textarea, select').length
        return {index, fieldCount, form}
      })

      // Sort by field count and return the index of the form with most fields
      formsWithCounts.sort((a, b) => b.fieldCount - a.fieldCount)
      return formsWithCounts[0].index
    })

    if (formWithMostFields === null) {
      this.logger.warn('No forms found on page')
      return
    }

    const targetForm = (await driver.$$('form'))[formWithMostFields]

    try {
      await this.completeForm(targetForm)
    } catch (error) {
      if (!instruction?.optional) {
        throw error
      }

      this.logger.warn(`Optional submit skipped: ${error.message}`)
      return
    }

    let possibleSelectors = ['input[type="submit"]', 'button[type="submit"]', 'button.nex-submit']

    let res = await asyncForEach(possibleSelectors, async (selector) => {
      // click selector if it exists within the target form
      try {
        const button = await targetForm.$(selector)
        if (!button) return

        try {
          await button.click()
        } catch {
          await button.evaluate((element) => element.click())
        }

        return {break: true}
      } catch (error) {
        // this.logger.warn(error)
      }
    })

    if (res === true) {
      return
    }

    // if we did not return yet, we have to query the form and invoke submit
    await driver.evaluate((formIndex) => {
      const forms = Array.from(document.querySelectorAll('form'))
      if (forms[formIndex]) {
        forms[formIndex].submit()
      }
    }, formWithMostFields)
  }

  /**
   * Tick missing required checkboxes, throw if anything else required is missing
   *
   * @param {module.puppeteer.ElementHandle} form the form about to be submitted
   */
  async completeForm(form) {
    const checkboxes = []
    const missing = []
    for (const field of await form.$$('[required], [aria-required="true"]')) {
      const info = await field.evaluate(describeMissingField)
      if (!info) continue

      if (!info.isCheckbox) {
        missing.push(info.name)
      } else if ((await field.evaluate(getCheckedState)) !== true) {
        checkboxes.push({field, name: info.name})
      }
    }

    if (missing.length > 0) {
      throw new Error(`Not submitting, required fields are empty: ${missing.join(', ')}`)
    }

    for (const {field, name} of checkboxes) {
      // the page may have synced it while another one was ticked
      if ((await field.evaluate(getCheckedState)) === true) continue

      this.logger.log(`☑️  Ticking required checkbox ${name}`)
      // a DOM click also works for visually hidden checkboxes
      await field.evaluate(element => element.click())
      await sandman.sleep(300)
      if ((await field.evaluate(getCheckedState)) !== true) {
        throw new Error(`Not submitting, could not tick required checkbox ${name}`)
      }
    }
  }
}

/**
 * Check a required field. Runs inside the page, so it must stay self-contained.
 *
 * @param {Element} element the field marked as required
 * @returns {{name: string, isCheckbox: boolean}|null} null if there is nothing to do
 */
function describeMissingField(element) {
  const role = element.getAttribute('role')
  const isCheckbox = element.type === 'checkbox' || role === 'checkbox'
  const isFormField = element.matches('input, textarea, select')
  if ((!isFormField && !isCheckbox && role !== 'radiogroup') || element.disabled || element.type === 'hidden') {
    return null
  }

  // hidden fields (later steps, conditional parts) are not expected to be filled,
  // custom checkboxes hide the input but show a label or replacement
  const isVisible = node => Boolean(node?.checkVisibility({visibilityProperty: true}))
  const replacements = [element, ...(element.labels ?? [])]
  if (isCheckbox || element.type === 'radio') {
    replacements.push(element.parentElement?.querySelector('[role="checkbox"], [role="radio"]'))
  }

  if (!replacements.some(node => isVisible(node))) return null

  if (!isCheckbox) {
    let filled
    if (element.type === 'radio') {
      const group = [...(element.form ?? document).querySelectorAll('input[type="radio"]')]
      filled = group.some(radio => radio.name === element.name && radio.checked)
    } else if (role === 'radiogroup') {
      filled = Boolean(element.querySelector('input:checked, [aria-checked="true"]'))
    } else {
      filled = element.value.trim() !== ''
    }

    if (filled) return null
  }

  return {name: element.name || element.id || element.getAttribute('aria-label') || element.tagName, isCheckbox}
}

SubmitInstruction.identifier = 'submit'
SubmitInstruction.description = 'Submit a form'

// module.exports = SubmitInstruction
export default SubmitInstruction
