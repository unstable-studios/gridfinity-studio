/**
 * Checks the installers electron-builder left in `dist/` for the system this runs on, before
 * anyone gets them: the updater files match the installers, and the app inside each installer
 * is the right version, starts and quits. build-release.yml runs it for every build.
 *
 *   node tools/check-installers.mts [folder]
 *
 * `RELEASE_TAG` is the tag being released, if any. `EXPECT_SIGNED=true` also requires the macOS
 * app to be signed and notarized. On Windows it installs the app, so it only runs there on CI.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from '@playwright/test'

/** How long the app may take to show its window, and then to quit. */
const START_MS = 90_000
const QUIT_MS = 30_000
/** How long unpacking or installing one installer may take. */
const UNPACK_MS = 5 * 60_000

interface UpdateFile {
  version: string
  files: Array<{ url: string; sha512: string; size: number }>
  path: string
  sha512: string
}

interface Installer {
  file: string
  /** Whether the updater offers this file. */
  updates: boolean
  /** Whether it comes with a list of its blocks, for downloading only what changed. */
  blockmap: boolean
  /** Unpacks or installs it, and returns the app's executable. */
  open: (file: string, into: string) => string
}

const root = resolve(import.meta.dirname, '..')
const dist = resolve(process.argv[2] ?? join(root, 'dist'))
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  name: string
  version: string
}
const signed = process.env.EXPECT_SIGNED === 'true'
const scratch = mkdtempSync(join(tmpdir(), 'installers-'))

// The updater's own YAML reader, so a file it can't read fails here too.
const { load } = createRequire(createRequire(import.meta.url).resolve('electron-updater'))(
  'js-yaml'
) as { load: (text: string) => unknown }

function expect(condition: boolean, problem: string): asserts condition {
  if (!condition) throw new Error(problem)
}

function run(command: string, args: string[], cwd = scratch): void {
  execFileSync(command, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'], timeout: UNPACK_MS })
}

function checkMacApp(app: string): string {
  if (signed) {
    run('codesign', ['--verify', '--deep', '--strict', app])
    run('codesign', [
      '--verify',
      '-R=anchor apple generic and notarized',
      '--check-notarization',
      app
    ])
    run('xcrun', ['stapler', 'validate', app])
  }
  return join(app, 'Contents', 'MacOS', 'Gridfinity Studio')
}

const PLATFORMS: Partial<Record<NodeJS.Platform, { feed: string; installers: Installer[] }>> = {
  darwin: {
    feed: 'latest-mac.yml',
    installers: [
      {
        file: `${name}-${version}.dmg`,
        updates: true,
        blockmap: true,
        open: (file, into) => {
          const volume = `${into}-volume`
          run('hdiutil', ['attach', file, '-nobrowse', '-readonly', '-mountpoint', volume])
          try {
            run('ditto', [
              join(volume, 'Gridfinity Studio.app'),
              join(into, 'Gridfinity Studio.app')
            ])
          } finally {
            run('hdiutil', ['detach', volume, '-force'])
          }
          return checkMacApp(join(into, 'Gridfinity Studio.app'))
        }
      },
      {
        file: `${name}-${version}-${process.arch}-mac.zip`,
        updates: true,
        blockmap: true,
        open: (file, into) => {
          run('ditto', ['-x', '-k', file, into])
          return checkMacApp(join(into, 'Gridfinity Studio.app'))
        }
      }
    ]
  },
  win32: {
    feed: 'latest.yml',
    installers: [
      {
        file: `${name}-${version}-setup.exe`,
        updates: true,
        blockmap: true,
        open: (file) => {
          expect(!!process.env.CI, 'This installs the app, so on Windows it only runs on CI.')
          run(file, ['/S'])
          return join(process.env.LOCALAPPDATA ?? '', 'Programs', name, `${name}.exe`)
        }
      }
    ]
  },
  linux: {
    feed: 'latest-linux.yml',
    installers: [
      {
        file: `${name}-${version}.AppImage`,
        updates: true,
        blockmap: false,
        open: (file, into) => {
          chmodSync(file, 0o755)
          run(file, ['--appimage-extract'], into)
          return join(into, 'squashfs-root', name)
        }
      },
      {
        file: `${name}_${version}_amd64.deb`,
        updates: true,
        blockmap: false,
        open: (file, into) => {
          run('dpkg-deb', ['-x', file, into])
          return join(into, 'opt', 'Gridfinity Studio', name)
        }
      },
      {
        file: `${name}_${version}_amd64.snap`,
        updates: false,
        blockmap: false,
        open: (file, into) => {
          run('unsquashfs', ['-no-progress', '-dest', join(into, 'snap'), file])
          return join(into, 'snap', name)
        }
      }
    ]
  }
}

/** The updater file names exactly the installers it should, with their sizes and hashes. */
function checkUpdateFile(feed: string, installers: Installer[]): void {
  const update = load(readFileSync(join(dist, feed), 'utf8')) as UpdateFile
  expect(update.version === version, `${feed} is for ${update.version}, not ${version}`)
  const offered = update.files.map((entry) => entry.url).sort()
  const wanted = installers
    .filter((it) => it.updates)
    .map((it) => it.file)
    .sort()
  expect(
    offered.join() === wanted.join(),
    `${feed} lists ${offered.join(', ') || 'nothing'}, not ${wanted.join(', ')}`
  )
  for (const { url, size, sha512 } of update.files) {
    const bytes = readFileSync(join(dist, url))
    expect(bytes.length === size, `${feed} says ${url} has ${size} bytes; it has ${bytes.length}`)
    const hash = createHash('sha512').update(bytes).digest('base64')
    expect(hash === sha512, `${feed} has the wrong hash for ${url}`)
  }
  // Older versions of the updater read these two instead of the list.
  const first = update.files.find((entry) => entry.url === update.path)
  expect(first?.sha512 === update.sha512, `${feed} has a path and hash that aren't in its list`)
}

/** Start the app, look at its version and window, and quit it. */
async function checkStarts(executable: string, userData: string): Promise<void> {
  expect(existsSync(executable), `There is no ${executable}`)
  const app = await electron.launch({
    executablePath: executable,
    // No network: an older build would download the newest release and install it on quitting.
    args: [`--user-data-dir=${userData}`, '--proxy-server=127.0.0.1:9'],
    timeout: START_MS
  })
  const child = app.process()
  try {
    const page = await app.firstWindow({ timeout: START_MS })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page
      .getByRole('button', { name: 'New project' })
      .waitFor({ state: 'visible', timeout: START_MS })
    const about = await app.evaluate(({ app }) => ({
      version: app.getVersion(),
      packaged: app.isPackaged
    }))
    expect(about.packaged, 'The app runs as a development build')
    expect(about.version === version, `The app is ${about.version}, not ${version}`)
    expect(errors.length === 0, `The app started with errors: ${errors.join('; ')}`)

    const exited =
      child.exitCode === null ? once(child, 'exit', { signal: AbortSignal.timeout(QUIT_MS) }) : null
    await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
    await exited?.catch(() => {
      throw new Error(`The app was still running ${QUIT_MS / 1000} s after it was told to quit`)
    })
    expect(child.exitCode === 0, `The app quit with ${child.exitCode ?? child.signalCode}`)
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL')
  }
}

async function main(): Promise<void> {
  const platform = PLATFORMS[process.platform]
  expect(platform !== undefined, `No installers are made for ${process.platform}`)
  const tag = process.env.RELEASE_TAG
  expect(!tag || tag === `v${version}`, `The release is ${tag}, but package.json has ${version}`)

  for (const { file, blockmap } of platform.installers) {
    for (const needed of blockmap ? [file, `${file}.blockmap`] : [file]) {
      const size = statSync(join(dist, needed), { throwIfNoEntry: false })?.size ?? 0
      expect(size > 0, `${needed} is missing or empty. dist has: ${readdirSync(dist).join(', ')}`)
    }
  }
  checkUpdateFile(platform.feed, platform.installers)
  console.log(`${platform.feed} matches the installers`)

  for (const [index, { file, open }] of platform.installers.entries()) {
    const into = join(scratch, `app-${index}`)
    mkdirSync(into)
    console.log(`Opening ${file}`)
    try {
      await checkStarts(open(join(dist, file), into), join(scratch, `user-data-${index}`))
    } catch (error) {
      throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`)
    }
    console.log(`${file} opens, and the app in it is ${version}, starts and quits`)
  }
}

try {
  await main()
} catch (error) {
  const problem = error instanceof Error ? error.message : String(error)
  console.error(process.env.CI ? `::error::${problem.replaceAll('\n', '%0A')}` : problem)
  process.exitCode = 1
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
}
