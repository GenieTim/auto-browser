import {Args, Command, Flags} from '@oclif/core'
import fs from 'fs'
import path from 'path'
import asyncForEach from '../utils/async-foreach.js'
import puppeteer from 'puppeteer'
import sandman from '../utils/sandman.js'
import executeFunctionByName from '../utils/execute-function-by-name.js'
import instructions from '../instructions/index.js'
import {parseSuccessRule, waitForSuccess} from '../utils/success-rule.js'
import interrupts, {PageSkipped} from '../utils/interrupt.js'
import {getWebpagesDir, listWebpageFiles, migrateLegacyConfigs} from '../utils/config-paths.js'

class BrowseCommand extends Command {
  async run() {
    const {argv, flags} = await this.parse(BrowseCommand)
    this.debug = flags.debug
    this.dryRun = flags.dryRun
    this.webpagesDir = getWebpagesDir(this.config)
    migrateLegacyConfigs(this.config, message => this.logToStderr(message))
    const availablePages = listWebpageFiles(this.webpagesDir)

    let files = argv
    for (const file of files) {
      if (!availablePages.includes(file)) {
        this.error(
          `Unknown webpage config "${file}" in ${this.webpagesDir}. Run "auto-browser list" to see available configurations.`,
        )
      }
    }

    if (files.length === 0) {
      files = availablePages
    }

    if (this.dryRun) {
      this.log('🔍 DRY RUN MODE - Validating configurations without executing...')
      return this.validateConfigurations(files)
    }

    if (files.length === 0) {
      this.log(`No webpage configurations found in ${this.webpagesDir}. Run "auto-browser generate" to create one.`)
      return
    }

    this.instructionContext = {}
    await this.initializeBrowser()
    await sandman.sleep(5000)
    this.errorCount = 0
    this.skippedPages = []
    this.pendingPages = [...files]
    // Ctrl+C: skip the running page, twice in a row: quit
    interrupts.install({
      log: message => this.log(message),
      onQuit: () => this.quit(),
      onForceQuit: () => {
        this.browser?.process()?.kill()
        process.exit(130)
      },
    })
    await asyncForEach(files, async page => {
      const signal = interrupts.startPage()
      try {
        await interrupts.race(signal, this.runPage(page, signal))
      } catch (error) {
        if (error instanceof PageSkipped) {
          this.skippedPages.push(page)
          await this.recoverAfterSkip()
        } else {
          this.errorCount++
          // catch errors top-level to cancel pages on error
          this.warn('Failed to process page: ' + page + '. Error: ' + error)
        }
      } finally {
        interrupts.endPage()
        this.pendingPages.shift()
      }

      await sandman.randomSleep(1000)
      // additional debug measure: let user decide to go on
      if (flags.confirmNext) {
        await this.confirmNextPage()
      }
    })

    interrupts.uninstall()
    if (this.driver && !this.driver.isClosed()) {
      await this.driver.close()
    }

    await this.browser.close()
    if (this.skippedPages.length > 0) {
      this.log(`⏭  Skipped ${this.skippedPages.length} page(s): ${this.skippedPages.join(', ')}`)
    }

    if (this.errorCount <= 0) {
      this.log('✅ All pages processed successfully!')
      this.exit()
    } else {
      this.warn(`⚠️  Completed with ${this.errorCount} error(s)`)
      this.exit(2)
    }
  }

  /**
   * Quit everything after Ctrl+C was pressed twice in a row
   */
  async quit() {
    this.log(`Not run: ${this.pendingPages.join(', ') || 'none'}`)
    if (this.skippedPages.length > 0) {
      this.log(`Skipped: ${this.skippedPages.join(', ')}`)
    }

    // closing might hang while the page is busy: give it a few seconds
    await Promise.race([this.browser.close().catch(() => {}), sandman.sleep(5000)])
    this.browser.process()?.kill()
    process.exit(130)
  }

  /**
   * Get into a clean state for the next page after the previous one was skipped:
   * close all its tabs (including popups) and open a fresh one.
   */
  async recoverAfterSkip() {
    this.instructionContext.frame = null
    this.successRule = null
    const oldPages = await this.browser.pages()
    await this.openNewPage()
    await Promise.all(oldPages.map(page => page.close().catch(() => {})))
  }

  /**
   * Wait until the user confirms or the page's success rule matches,
   * whichever happens first. The rule is also watched while the prompt is open,
   * so finishing a page manually in the browser moves on, too.
   */
  async confirmNextPage() {
    const prompt = new AbortController()
    const watcher = new AbortController()
    // Ctrl+C at this prompt means "go on", twice in a row means "quit"
    interrupts.startPage()
    if (this.successRule) {
      // tabs left over from earlier pages might still show their success message
      const getPages = async () => (await this.browser.pages()).filter(page => !this.previousTabs.has(page))
      waitForSuccess(getPages, this.successRule, watcher.signal).then(success => success && prompt.abort())
    }

    try {
      let goOn = false
      while (!goOn) {
        goOn = await interrupts.confirm({message: 'Ready to go to next page?'}, prompt.signal)
      }
    } catch (error) {
      if (error instanceof PageSkipped) {
        this.log('⏭  Moving on')
      } else if (prompt.signal.aborted) {
        this.log('✅ Success rule matched, moving on')
      } else {
        throw error
      }
    } finally {
      watcher.abort()
      interrupts.endPage()
    }
  }

  /**
   * Validate configuration files without executing
   *
   * @param {string[]} files the configuration files to validate
   */
  async validateConfigurations(files) {
    let validCount = 0
    let invalidCount = 0

    await asyncForEach(files, async filename => {
      try {
        const config = JSON.parse(fs.readFileSync(path.join(this.webpagesDir, filename), 'utf8'))

        if (!config.name) {
          throw new Error('Missing "name" field')
        }

        if (!Array.isArray(config.instructions) || config.instructions.length === 0) {
          throw new Error('Missing or empty "instructions" array')
        }

        parseSuccessRule(config.success)

        // Validate each instruction
        config.instructions.forEach((instruction, index) => {
          const commands = Object.keys(instruction)
          if (commands.length === 0) {
            throw new Error(`Instruction ${index} has no commands`)
          }

          commands.forEach(command => {
            if (!instructions[command] && command !== 'end') {
              this.warn(`  Unknown instruction type: "${command}" at index ${index}`)
            }
          })
        })

        this.log(`✅ ${filename}: ${config.name} (${config.instructions.length} instructions)`)
        validCount++
      } catch (error) {
        this.error(`❌ ${filename}: ${error.message}`)
        invalidCount++
      }
    })

    this.log(`\n📊 Validation Summary: ${validCount} valid, ${invalidCount} invalid`)
    if (invalidCount > 0) {
      this.exit(1)
    }
  }

  /**
   * Set up the browser
   */
  async initializeBrowser() {
    let options = {
      headless: !this.debug,
      userDataDir: './user_data',
      // Ctrl+C is handled by us (skip page / quit), not by killing the browser
      handleSIGINT: false,
      protocolTimeout: 180000, // 3 minutes (default is 30 seconds)
    }

    if (this.debug) {
      options.defaultViewport = null
    }

    this.browser = await puppeteer.launch(options)
    await this.openNewPage()
  }

  /**
   * Open a new page/tab
   */
  async openNewPage() {
    try {
      this.driver = await this.browser.newPage()
    } catch (error) {
      this.logger.error(error)
      return
    }
  }

  /**
   * Ensure this.driver points to an open, attached page.
   */
  async ensureActivePage() {
    if (this.driver && !this.driver.isClosed() && !this.driver.mainFrame()?.detached) {
      return
    }

    const pages = await this.browser.pages()
    const activePage = [...pages].reverse().find(page => !page.isClosed() && !page.mainFrame()?.detached)
    if (activePage) {
      this.driver = activePage
      return
    }

    if (this.driver && !this.driver.isClosed()) {
      await this.driver.close().catch(() => {})
    }

    await this.openNewPage()
  }

  /**
   * Reset the browser instance
   */
  async destroy() {
    if (this.driver && !this.driver.isClosed()) {
      await this.driver.close()
    }
  }

  /**
   * Restart the browser instance/session.
   * Don't know yet – restarting page is most stable.
   */
  async restart() {
    this.instructionContext.frame = null
    if (this.driver && !this.driver.isClosed()) {
      await this.driver.close()
    }

    this.driver = await this.browser.newPage()
  }

  /**
   * Read a file/webpage config to process & execute the corresponding issues
   *
   * @param {string} filename the name of the file with the instructions
   * @param {AbortSignal} [signal] aborts when the user skips this page
   */
  async runPage(filename, signal) {
    this.instructionContext.frame = null
    this.successRule = null
    await this.ensureActivePage()
    let instructions = JSON.parse(fs.readFileSync(path.join(this.webpagesDir, filename), 'utf8'))
    this.log('Running page "' + instructions.name + '"...')
    const successRule = parseSuccessRule(instructions.success)
    if (successRule) {
      // never let the previous page's success message count for this one
      await this.driver.goto('about:blank')
      this.previousTabs = new Set((await this.browser.pages()).filter(page => page !== this.driver))
      signal?.throwIfAborted()
      this.successRule = successRule
    }

    await asyncForEach(instructions.instructions, async instruction => {
      // no try-catch here to have a page fail if something does not work
      signal?.throwIfAborted()
      await this.runInstruction(instruction, signal)
    })
  }

  /**
   * Run one command/instruction
   *
   * @param {object} instruction the instructions, what to do in the browser
   * @param {AbortSignal} [signal] aborts when the user skips the page. A skipped page
   *   keeps running in the background until its current step ends, so it must stop touching the shared browser state
   */
  async runInstruction(instruction, signal) {
    await this.ensureActivePage()
    if (this.debug) {
      this.log('Running instruction ' + JSON.stringify(instruction))
    }

    let pageCount = (await this.browser.pages()).length
    let commands = Object.keys(instruction)
    await asyncForEach(commands, async command => {
      signal?.throwIfAborted()
      if (command === 'goto') {
        this.instructionContext.frame = null
      }

      const target = this.instructionContext.frame || this.driver
      if (Object.prototype.hasOwnProperty.call(instructions, command)) {
        let instructor = new instructions[command](this)
        // throws:
        await instructor.follow(instruction[command], target, this.instructionContext)
      } else if (command === 'end') {
        await this.restart()
      } else {
        // instruction not found – delegate it to the driver :?
        // applies to click, goto, ... and some security dangerousities
        await executeFunctionByName(command, target, instruction[command])
      }
    })
    signal?.throwIfAborted()
    await sandman.randomSleep(2500)
    signal?.throwIfAborted()
    // switch to new page if a new one was opened.
    // assuming no tab juggling happens (as no corresponding instruction yet)
    let newPages = await this.browser.pages()
    if (pageCount < (newPages).length) {
      this.driver = newPages[newPages.length - 1]
      this.instructionContext.frame = null
    }

    await this.ensureActivePage()
  }
}

BrowseCommand.description = `Start browsing the configured page(s)
...
`

// allow multiple args
BrowseCommand.strict = false

// setup args
BrowseCommand.args = {
  webpage: Args.string({
    required: false,
    description: 'The page to browse',
    hidden: false,
  }),
}

BrowseCommand.flags = {
  version: Flags.version(),
  help: Flags.help(),
  debug: Flags.boolean({char: 'd', description: 'debug: get additional logs, show browser (disable headless)', default: false}),
  confirmNext: Flags.boolean({char: 'c', description: 'confirm next: require user (CI) interaction before moving to next page', default: false}),
  dryRun: Flags.boolean({description: 'dry-run: validate configurations without executing browser actions', default: false}),
}

// module.exports = BrowseCommand
export default BrowseCommand
