// Renders the Homebrew cask from Casks/inkfish.rb.tmpl, filling in the
// version and the SHA-256 of the macOS (Apple silicon) zip published to the
// GitHub release. The rendered cask lives in the shared tap
// (PylotLight/homebrew-tap, `brew tap pylotlight/tap`); scripts/update-tap.ts
// renders and pushes it there on release. Run locally to sanity-check:
//
//   bun scripts/render-cask.ts \
//     --version 1.2.3 \
//     --sha256-arm <sha of Inkfish-1.2.3-mac-arm64.zip> \
//     [--out Casks/inkfish.rb]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const templatePath = join(root, 'Casks', 'inkfish.rb.tmpl')

/** Render the Homebrew cask for a published zip from the template in this repo. */
export function renderCask(version: string, shaArm: string): string {
  if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))
    throw new Error(`--version is required and must be semver, got '${version}'`)
  if (!shaArm || !/^[0-9a-f]{64}$/.test(shaArm)) throw new Error('--sha256-arm must be a lowercase hex sha256')
  const cask = readFileSync(templatePath, 'utf8')
    .replaceAll('{{VERSION}}', version)
    .replaceAll('{{SHA256_ARM64}}', shaArm)
  if (cask.includes('{{')) throw new Error('template still has unfilled placeholders')
  return cask
}

function fail(msg: string): never {
  console.error(`[render-cask] error: ${msg}`)
  process.exit(1)
}

if (import.meta.main) {
  function argValue(flag: string): string | undefined {
    const i = process.argv.indexOf(flag)
    return i === -1 ? undefined : process.argv[i + 1]
  }

  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Usage: bun scripts/render-cask.ts --version X.Y.Z --sha256-arm HEX [--out PATH]')
    console.log('Without --out, prints to stdout.')
    process.exit(0)
  }

  let cask: string
  try {
    cask = renderCask(argValue('--version') ?? '', argValue('--sha256-arm') ?? '')
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }

  const out = argValue('--out')
  if (out) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, cask)
    console.log(`[render-cask] wrote ${out}`)
  } else {
    process.stdout.write(cask)
  }
}
