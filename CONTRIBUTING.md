# Contributing to Auto-Browser

Thank you for your interest in contributing to auto-browser! This document provides guidelines and instructions for contributing.

## Getting Started

1. **Fork the repository** on GitHub
2. **Clone your fork** locally:
   ```bash
   git clone https://github.com/YOUR_USERNAME/auto-browser.git
   cd auto-browser
   ```
3. **Install dependencies**:
   ```bash
   npm install
   ```
4. **Set up your environment**:
   ```bash
   # Configurations live in oclif's user config directory (this.config.configDir),
   # e.g. ~/.config/auto-browser on Linux (override with XDG_CONFIG_HOME)
   mkdir -p ~/.config/auto-browser/webpages
   cp global-fields.example.json ~/.config/auto-browser/global-fields.json
   # Edit global-fields.json with your test data
   ```
   Webpage configurations belong in `~/.config/auto-browser/webpages/` (or `<configDir>/webpages/`).
   Never write user configurations relative to `__dirname` inside the package: npm installs
   and upgrades would overwrite them. Existing package-local files are migrated automatically
   on the first run.
   If you use `$env{...}` variables or the `quiz` instruction (`GEMINI_API_KEY`), export them in your shell or configure a local `.env` file.

## Development Workflow

### Running Locally

```bash
# Run in development mode
./bin/dev.js browse --debug

# Or link globally
npm link
auto-browser browse --debug
```

### Testing Your Changes

```bash
# Run unit tests and lint
npm test

# Validate configurations
auto-browser browse --dryRun

# Test with debug mode
auto-browser browse www.example.com.json --debug

# Test the generate command
auto-browser generate
```

### Code Style

- Use **ES modules** (`import`/`export`)
- Follow **existing code style** (2 spaces, no semicolons where optional)
- Use **camelCase** for variables and functions
- Use **PascalCase** for classes
- Use **kebab-case** for files and instruction identifiers

### Linting

```bash
# Run eslint (via posttest)
npm test

# Auto-fix issues
npx eslint . --fix
```

## Adding New Instructions

Instructions are the building blocks of auto-browser. To add a new instruction:

1. **Create a new file** in `src/instructions/` (e.g., `my-instruction.js`)

2. **Implement the instruction class**:

```javascript
import {confirm, input} from '@inquirer/prompts'

class MyInstruction {
  constructor(logger) {
    this.logger = logger
  }

  /**
   * Execute the instruction
   *
   * @param {object} instruction - Configuration from JSON
   * @param {Page|Frame} driver - Puppeteer Page or Frame instance
   * @param {object} context - Shared context between instructions
   */
  async follow(instruction, driver, context) {
    // Your implementation here
    const {param1, param2} = instruction

    this.logger.log(`Executing my instruction with ${param1}`)

    // Use driver (Puppeteer Page/Frame API)
    await driver.waitForSelector(param1)

    // Store data in context for later instructions
    context.myData = await driver.$eval(param1, el => el.textContent)
  }

  /**
   * Interactive creation for 'generate' command
   *
   * @returns {object} Instruction configuration
   */
  async createInteractively() {
    const param1 = await input({message: 'What is parameter 1?'})
    const param2 = await confirm({message: 'Enable parameter 2?'})

    return {param1, param2}
  }
}

MyInstruction.identifier = 'my-instruction'
MyInstruction.description = 'A brief description for the generate menu'

export default MyInstruction
```

3. **Test your instruction**:

```bash
# Create a test configuration
auto-browser generate

# Run with debug
auto-browser browse test-config.json --debug
```

4. **Document your instruction** in `.github/copilot-instructions.md`

## Adding New Utilities

Utilities go in `src/utils/`:

```javascript
// src/utils/my-helper.js

/**
 * Brief description
 *
 * @param {type} param - Description
 * @returns {type} Description
 */
export default function myHelper(param) {
  // Implementation
  return result
}
```

## Documentation

### Update README

If your changes affect user-facing functionality, update `README.md`:
- Add new features to the feature list
- Add new flags/options to examples
- Update usage instructions

### Update Copilot Instructions

Add patterns and guidelines to `.github/copilot-instructions.md`:
- New instructions and their usage patterns
- New design patterns
- Important implementation notes

## Commit Messages

Follow conventional commit format:

```
type(scope): brief description

Longer explanation if needed

Fixes #123
```

**Types:**
- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation only
- `style`: Code style (formatting, no logic change)
- `refactor`: Code restructuring (no feature change)
- `perf`: Performance improvement
- `test`: Adding tests
- `chore`: Maintenance tasks

**Examples:**
```
feat(instructions): add screenshot instruction

Adds ability to capture screenshots during execution.
Supports full-page and viewport screenshots.

Closes #45
```

```
fix(adjust-selector): handle undefined environment variables

Previously crashed when env var not found.
Now logs warning and preserves placeholder.
```

## Pull Request Process

1. **Create a branch** from `master`:
   ```bash
   git checkout -b feature/my-new-feature
   ```

2. **Make your changes** with clear, atomic commits

3. **Test thoroughly**:
   - Run existing configurations
   - Test with `--debug` and `--dryRun`
   - Test the `generate` command if affected
   - Check for errors with `npm test`

4. **Update documentation**:
   - README.md (if user-facing)
   - .github/copilot-instructions.md (if adding patterns)

5. **Push to your fork**:
   ```bash
   git push origin feature/my-new-feature
   ```

6. **Create a Pull Request**:
   - Clear title describing the change
   - Reference any related issues
   - Describe what changed and why
   - Include screenshots/examples if applicable
   - List any breaking changes

7. **Respond to feedback**:
   - Address review comments
   - Push updates to the same branch
   - Be patient and collaborative

## Issue Reporting

### Bug Reports

Include:
- **Clear title** and description
- **Steps to reproduce** the issue
- **Expected vs actual** behavior
- **Configuration file** (sanitized, without personal data)
- **Environment**: OS, Node version, auto-browser version
- **Error messages** or logs

### Feature Requests

Include:
- **Clear use case** - what problem does it solve?
- **Proposed solution** - how should it work?
- **Alternatives considered** - other approaches?
- **Examples** - mock configuration or usage

## Code of Conduct

### Our Pledge

We are committed to providing a welcoming and inclusive environment for all contributors.

### Standards

- Use welcoming and inclusive language
- Be respectful of differing viewpoints
- Accept constructive criticism gracefully
- Focus on what's best for the community
- Show empathy towards others

### Unacceptable Behavior

- Harassment, trolling, or derogatory comments
- Publishing others' private information
- Other conduct inappropriate in a professional setting

## Questions?

- **General questions**: Open a GitHub Discussion
- **Bug reports**: Open a GitHub Issue
- **Feature requests**: Open a GitHub Issue
- **Security issues**: See SECURITY.md

## Recognition

Contributors will be recognized in:
- Git commit history
- Release notes
- Contributors list (coming soon)

Thank you for making auto-browser better! 🎉
