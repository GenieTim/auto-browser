#!/usr/bin/env node

import {fileURLToPath} from 'url'
const __dirname = fileURLToPath(new URL('.', import.meta.url))

// eslint-disable-next-line unicorn/prefer-top-level-await
;(async () => {
  const oclif = await import('@oclif/core')
  await oclif.execute({development: false, dir: __dirname})
})()
