import {input} from '@inquirer/prompts'
import replaceVariables from '../utils/replaceVariables.js'
import {chooseOption} from '../utils/gemini-decision.js'

// inline data is limited to 100 MB per request, base64 adds a third
const MAX_MEDIA_BYTES = 70 * 1024 * 1024

/**
 * Answer a single-choice quiz with the help of Gemini
 */
class QuizInstruction {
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
   * @param {object} instruction {question, answers, context, contextSelector, media, minConfidence, timeout, optional}
   * @param {module.puppeteer.Page|module.puppeteer.Frame} driver the current page or frame
   * @param {object} _ an object to populate/read from to exchange data between instructions
   */
  async follow(instruction, driver, _) {
    try {
      await this.solve(instruction, driver)
    } catch (error) {
      if (!instruction.optional) {
        throw error
      }

      this.logger.warn(`Optional quiz skipped, answer it yourself: ${error.message}`)
    }
  }

  /**
   * Create this instruction by requesting data from the user via CI
   */
  async createInteractively() {
    const question = await input({message: 'What is the selector of the question?'})
    const answers = await input({message: 'What is the selector matching all answers (e.g. their labels)?'})
    const media = await input({message: 'Selector of a video/audio/image needed to answer (empty for none)?'})

    return {question, answers, ...(media && {media}), optional: true}
  }

  /**
   * Read the quiz from the page, ask Gemini and click the chosen answer
   *
   * @param {object} instruction see follow()
   * @param {module.puppeteer.Page|module.puppeteer.Frame} driver the current page or frame
   */
  async solve(instruction, driver) {
    const {timeout = 30_000, minConfidence = 0} = instruction
    const questionSelector = replaceVariables(instruction.question)
    const answerSelector = replaceVariables(instruction.answers)

    await driver.waitForSelector(questionSelector, {timeout})
    const question = await driver.$eval(questionSelector, element => element.innerText.trim())

    await driver.waitForSelector(answerSelector, {timeout})
    const answers = await driver.$$(answerSelector)
    const options = await Promise.all(
      answers.map(answer =>
        answer.evaluate(element =>
          (element.innerText || element.labels?.[0]?.innerText || element.getAttribute('aria-label') || element.value || '')
            .replace(/\s+/g, ' ')
            .trim(),
        ),
      ),
    )
    if (!question || options.length < 2 || options.some(option => !option)) {
      throw new Error(`Could not read the quiz. Question: "${question}", answers: ${JSON.stringify(options)}`)
    }

    this.logger.log(`❓ ${question}`)
    const {index, confidence, probabilities} = await chooseOption({
      question,
      options,
      input: await this.buildInput(instruction, driver, question),
    })
    options.forEach((option, i) => this.logger.log(`   ${i === index ? '👉' : '  '} ${option} (${percent(probabilities[i])})`))

    if (confidence < minConfidence) {
      throw new Error(`Confidence ${percent(confidence)} is below the required ${percent(minConfidence)}`)
    }

    // a DOM click also works for visually hidden radio buttons and below overlays
    await answers[index].evaluate(element => element.click())
    this.logger.log(`✅ Selected "${options[index]}"`)
  }

  /**
   * Collect everything Gemini should base its decision on
   *
   * @param {object} instruction see follow()
   * @param {module.puppeteer.Page|module.puppeteer.Frame} driver the current page or frame
   * @param {string} question the question of the quiz
   * @returns {Promise<object[]>} content blocks
   */
  async buildInput({context, contextSelector, media}, driver, question) {
    const texts = [`Quiz question: ${question}`]
    if (context) {
      texts.push(replaceVariables(context))
    }

    if (contextSelector) {
      texts.push(await driver.$eval(replaceVariables(contextSelector), element => element.innerText.trim()))
    }

    const blocks = [{type: 'text', text: texts.join('\n\n')}]
    if (media) {
      blocks.push(await this.loadMedia(replaceVariables(media), driver))
    }

    return blocks
  }

  /**
   * Download a video, audio file, image or PDF from within the page, to have its cookies
   *
   * @param {string} selector element with a src, or containing <source> elements
   * @param {module.puppeteer.Page|module.puppeteer.Frame} driver the current page or frame
   * @returns {Promise<object>} the content block
   */
  async loadMedia(selector, driver) {
    await driver.waitForSelector(selector)
    this.logger.log(`📥 Loading media ${selector}...`)
    const {mimeType, data} = await driver.$eval(
      selector,
      async (element, maxBytes) => {
        const url = element.currentSrc || element.src || element.querySelector('source')?.src
        if (!url) {
          throw new Error('Media element has no source')
        }

        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Could not load ${url}: ${response.status}`)
        }

        const blob = await response.blob()
        if (blob.size > maxBytes) {
          throw new Error(`${url} is too large (${blob.size} bytes)`)
        }

        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.addEventListener('load', () => resolve(reader.result))
          reader.addEventListener('error', () => reject(reader.error))
          reader.readAsDataURL(blob)
        })
        return {mimeType: blob.type, data: dataUrl.slice(dataUrl.indexOf(',') + 1)}
      },
      MAX_MEDIA_BYTES,
    )

    const type = mimeType === 'application/pdf' ? 'document' : mimeType.split('/')[0]
    if (!['video', 'audio', 'image', 'document'].includes(type)) {
      throw new Error(`Unsupported media type "${mimeType}" of ${selector}`)
    }

    // low resolution keeps videos well within the token limit of the free tier
    return {type, data, mime_type: mimeType, ...(type === 'video' && {resolution: 'low'})}
  }
}

function percent(value) {
  return `${Math.round(value * 100)}%`
}

QuizInstruction.identifier = 'quiz'
QuizInstruction.description = 'Answer a single-choice quiz using Gemini'

export default QuizInstruction
