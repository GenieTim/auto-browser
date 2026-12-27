auto-browser
============

Light abstraction onto puppeteer in order to simplify easy browser automation tasks.

[![oclif](https://img.shields.io/badge/cli-oclif-brightgreen.svg)](https://oclif.io)
[![Version](https://img.shields.io/npm/v/auto-browser.svg)](https://npmjs.org/package/auto-browser)
[![Downloads/week](https://img.shields.io/npm/dw/auto-browser.svg)](https://npmjs.org/package/auto-browser)
[![License](https://img.shields.io/npm/l/auto-browser.svg)](https://github.com/GenieTim/auto-browser/blob/master/package.json)

<!-- toc -->
* [Usage](#usage)
* [Commands](#commands)
<!-- tocstop -->

# Features

- 🎯 **Simple Configuration**: JSON-based configuration files for browser automation
- 🔄 **Reusable Instructions**: Built-in commands (click, fill, scroll, wait, etc.)
- 🎄 **Advent Calendar Friendly**: Special `$today` variable for daily competitions
- 💾 **Persistent Sessions**: Maintains cookies and login state between runs
- 🔒 **Privacy-First**: Environment variable support for sensitive data
- 🐛 **Developer Friendly**: Debug mode, dry-run validation, interactive generation

# Usage

Example usage includes automatic participation in christmas/advent competitions 
so you do not have to do it manually, 24 times.

## Quick Start

```bash
# Install globally
npm install -g auto-browser

# Generate a new configuration interactively
auto-browser generate

# Run a specific configuration
auto-browser browse www.example.com.json

# Run all configurations
auto-browser browse

# Debug mode (show browser)
auto-browser browse --debug

# Validate configurations without running
auto-browser browse --dryRun

# List all available configurations
auto-browser list
```

## Where Configurations Are Stored

Configurations are stored in oclif's per-user configuration directory
(`this.config.configDir`), outside the installed npm package, so updating or
reinstalling `auto-browser` never overwrites your data:

- Linux/macOS: `~/.config/auto-browser/` (or `$XDG_CONFIG_HOME/auto-browser/`)
- Windows: `%LOCALAPPDATA%\auto-browser\`

Set `AUTO_BROWSER_CONFIG_DIR` to override this location (for example, set it to
the repository root during local development).

```text
<configDir>/
├── webpages/            # Webpage JSON configs created by `generate` and run by `browse`
└── global-fields.json   # Optional form data used by `cleverfill` (see global-fields.example.json)
```

### Upgrading from an older version

Older versions stored `webpages/*.json` and `global-fields.json` inside the
package itself.

- **npm installs:** npm deletes the old package directory during an upgrade.
  Copy these files into `<configDir>` **before** upgrading, otherwise they are lost.
- **Git checkouts:** the files are copied into `<configDir>` once, on the first
  run. Existing files in `<configDir>` are never overwritten and the originals are
  kept. Nothing is copied while `AUTO_BROWSER_CONFIG_DIR` is set.

## Configuration Example

```json
{
  "name": "Daily Competition",
  "instructions": [
    {"goto": "https://example.com/advent"},
    {"click": ".door-$today"},
    {"cleverfill": []},
    {"click": "button[type='submit']"},
    {"user-wait": {"end": "CI-Enter"}}
  ]
}
```

## Skipping and Quitting

While running several pages, press `Ctrl+C` once to skip the current page and
continue with the next one. Press it twice within two seconds to quit the whole
run. Skipped pages are listed at the end and do not count as errors. At the
`--confirmNext` prompt, a single `Ctrl+C` means "go on".

## Success Rule

With `--confirmNext`, you are asked before the next page is opened. Add a
`success` rule to a configuration to skip that question when the page succeeded:

```json
{
  "name": "Daily Competition",
  "success": "Danke für Ihre Teilnahme!",
  "instructions": [{"goto": "https://example.com/advent"}]
}
```

- A string matches visible text, ignoring case and extra whitespace, in any frame.
- Use `{"selector": ".thank-you"}` to wait for a visible element instead, or give
  both `text` and `selector` to require both in the same frame.
- The rule is watched as long as the question is open: if the automation fails
  and you finish the page by hand, the next one starts as soon as it matches.
- Without a match, you confirm manually as before. An `end` instruction closes
  the page, so the rule cannot match after it.

## Quizzes

The `quiz` instruction answers single-choice quizzes (one correct answer out of
several) with the [Gemini Decisions API](https://aistudio.google.com/docs/decisions-api).
It reads the question and answers from the page, asks Gemini and selects the
chosen answer. It only clicks that answer: submit the form with a later
instruction, or yourself. If the answer elements are buttons which submit right
away, there is no chance to check the choice first.

```json
{"quiz": {"question": ".question", "answers": ".answers label", "optional": true}}
```

| Property | Description |
| --- | --- |
| `question` | Selector of the question text (required) |
| `answers` | Selector matching every answer, e.g. the labels of the radio buttons (required) |
| `media` | Selector of a video, audio, image or PDF element needed to answer; it is sent to Gemini |
| `context` | Additional text to base the answer on |
| `contextSelector` | Selector of page text to base the answer on |
| `minConfidence` | Between 0 and 1; below it, no answer is selected (default 0) |
| `optional` | Only warn on failure, so you can answer by hand (default false) |
| `timeout` | Milliseconds to wait for question and answers (default 30000) |

If the quiz is inside an iframe, switch into it with `{"frame": "iframe"}` first.
The chosen answer can be wrong, so keep a `user-wait` before submitting if it
matters.

### Gemini API Key

1. Sign in to [Google AI Studio](https://aistudio.google.com/apikey) with a Google account and create an API key.
2. Set it as `GEMINI_API_KEY`, either for the current terminal:

   ```bash
   export GEMINI_API_KEY="your-key"
   ```

   or permanently, by adding that line to `~/.zshrc` (or `~/.bashrc`) and opening a new terminal.

Keep the key out of configuration files and Git. The free tier is enough for
daily quizzes, but Google may use what you send on it to improve its products
(see [pricing](https://aistudio.google.com/docs/pricing)). The instruction sends
the question, the answers and the configured context and media, none of your
form data.

## Available Variables

- `$today` - Current day of month (1-31)
- `$month` - Current month (1-12)
- `$year` - Current year (e.g., 2025)
- `$dayOfWeek` - Day of week (0-6, Sunday=0)
- `$env{NAME}` - Environment variable value

## Environment Variables

Sensitive data can be kept in a `.env` file. It is not loaded automatically, so
load it before running (`set -a; source .env; set +a`):

```bash
COMPETITION_EMAIL=your.email@example.com
COMPETITION_PHONE=+41123456789
```

Use in configurations:
```json
{"fill": {"selector": "input[name='email']", "text": "$env{COMPETITION_EMAIL}"}}
```

<!-- usage -->
```sh-session
$ npm install -g auto-browser
$ auto-browser COMMAND
running command...
$ auto-browser (-v|--version|version)
auto-browser/1.0.3 darwin-x64 node-v17.2.0
$ auto-browser --help [COMMAND]
USAGE
  $ auto-browser COMMAND
...
```
<!-- usagestop -->
# Commands
<!-- commands -->
- [auto-browser](#auto-browser)
- [Features](#features)
- [Usage](#usage)
  - [Quick Start](#quick-start)
  - [Configuration Example](#configuration-example)
  - [Available Variables](#available-variables)
  - [Environment Variables](#environment-variables)
- [Commands](#commands)
  - [`auto-browser browse [WEBPAGE]`](#auto-browser-browse-webpage)
  - [`auto-browser generate`](#auto-browser-generate)
  - [`auto-browser help [COMMAND]`](#auto-browser-help-command)
  - [`auto-browser list`](#auto-browser-list)

## `auto-browser browse [WEBPAGE]`

Start browsing the configured page(s)

```
USAGE
  $ auto-browser browse [WEBPAGE]

ARGUMENTS
  WEBPAGE  (your json files) The page to browse. No argument = one after another.

OPTIONS
  -c, --confirmNext  confirm next: require user (CI) interaction before moving to next page
  -d, --debug        debug: get additional logs, show browser (disable headless)

DESCRIPTION
  ...
```

_See code: [src/commands/browse.js](https://github.com/GenieTim/auto-browser/blob/v1.0.3/src/commands/browse.js)_

## `auto-browser generate`

Generate a new config for a webpage to browse - interactively

```
USAGE
  $ auto-browser generate

OPTIONS
  -d, --debug=debug  debug: write some more stuff

DESCRIPTION
  ...
```

_See code: [src/commands/generate.js](https://github.com/GenieTim/auto-browser/blob/v1.0.3/src/commands/generate.js)_

## `auto-browser help [COMMAND]`

Display help for auto-browser.

```
USAGE
  $ auto-browser help [COMMAND]

ARGUMENTS
  COMMAND  Command to show help for.

OPTIONS
  -n, --nested-commands  Include all nested commands in the output.
```

_See code: [@oclif/plugin-help](https://github.com/oclif/plugin-help/blob/v5.1.10/src/commands/help.ts)_

## `auto-browser list`

List all available pages with their name/description

```
USAGE
  $ auto-browser list

OPTIONS
  -x, --extended          show extra columns
  --columns=columns       only show provided columns (comma-separated)
  --csv                   output is csv format [alias: --output=csv]
  --filter=filter         filter property by partial string matching, ex: name=foo
  --no-header             hide table header from output
  --no-truncate           do not truncate output to fit screen
  --output=csv|json|yaml  output in a more machine friendly format
  --sort=sort             property to sort by (prepend '-' for descending)

DESCRIPTION
  ...
```

_See code: [src/commands/list.js](https://github.com/GenieTim/auto-browser/blob/v1.0.3/src/commands/list.js)_
<!-- commandsstop -->
