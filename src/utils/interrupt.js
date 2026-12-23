import {confirm} from '@inquirer/prompts'

// a second Ctrl+C within this window quits instead of skipping again
const QUIT_WINDOW_MS = 2000

/**
 * Thrown when the user skipped the page that is currently running
 */
export class PageSkipped extends Error {
  constructor() {
    super('Page skipped by user')
    this.name = 'PageSkipped'
  }
}

/**
 * Ctrl+C handling: the first press skips the running page,
 * a second one shortly after quits everything.
 */
class Interrupt {
  constructor() {
    this.controller = null
    this.lastPress = 0
    this.quitting = false
    this.options = null
    this.listener = () => this.trigger()
  }

  /**
   * Start listening for Ctrl+C
   *
   * @param {object} options {log: function(string), onQuit: async function}
   */
  install(options) {
    this.options = options
    this.lastPress = 0
    this.quitting = false
    process.on('SIGINT', this.listener)
  }

  uninstall() {
    process.off('SIGINT', this.listener)
    this.options = null
  }

  /**
   * Begin a skippable unit of work (a page)
   *
   * @returns {AbortSignal} aborts with a PageSkipped when the user skips it
   */
  startPage() {
    this.controller = new AbortController()
    return this.controller.signal
  }

  endPage() {
    this.controller = null
  }

  /**
   * Handle one Ctrl+C
   */
  trigger() {
    if (this.quitting) {
      // third press: no more waiting for a clean shutdown
      this.options?.onForceQuit?.()
      return
    }

    const now = Date.now()
    if (now - this.lastPress < QUIT_WINDOW_MS) {
      this.quitting = true
      this.controller?.abort(new PageSkipped())
      this.options?.log('🛑 Quitting...')
      Promise.resolve(this.options?.onQuit?.()).catch(() => {})
      return
    }

    this.lastPress = now
    if (this.controller && !this.controller.signal.aborted) {
      this.options?.log('⏭  Skipping the current page (press Ctrl+C again to quit)')
      this.controller.abort(new PageSkipped())
    } else {
      this.options?.log('Press Ctrl+C again to quit')
    }
  }

  /**
   * Stop waiting for a promise as soon as the page is skipped.
   * The promise itself keeps running, so it has to check the signal on its own.
   *
   * @param {AbortSignal} signal the signal returned by startPage()
   * @param {Promise} promise the work to wait for
   */
  race(signal, promise) {
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        if (signal.aborted) {
          reject(signal.reason)
        } else {
          signal.addEventListener('abort', () => reject(signal.reason), {once: true})
        }
      }),
    ])
  }

  /**
   * Ask a yes/no question that Ctrl+C and skipping the page can interrupt.
   * Inquirer swallows Ctrl+C while asking, so it is routed to trigger() here.
   *
   * @param {object} config options of inquirer's confirm()
   * @param {AbortSignal} [extraSignal] additional signal to close the prompt
   * @returns {Promise<boolean>} the answer
   * @throws {PageSkipped} when the user skipped the page
   */
  async confirm(config, extraSignal) {
    const signals = [this.controller?.signal, extraSignal].filter(Boolean)
    try {
      return await confirm(config, signals.length > 0 ? {signal: AbortSignal.any(signals)} : undefined)
    } catch (error) {
      if (error?.name === 'ExitPromptError') {
        this.trigger()
      }

      if (this.controller?.signal.aborted) {
        throw new PageSkipped()
      }

      throw error
    }
  }
}

export default new Interrupt()
