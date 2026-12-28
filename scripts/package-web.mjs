import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// pnpm deploy constructs an isolated production node_modules from the workspace lock.
const stage = mkdtempSync(resolve('.package-web-'))
try {
  execFileSync(process.execPath, [
    process.env.npm_execpath, '--filter', 'lyricfinderbackend', '--prod', '--offline',
    // Windows junctions point to the absolute staging path and break on rename.
    ...(process.platform === 'win32' ? ['--config.node-linker=hoisted'] : []),
    'deploy', stage,
  ], { stdio: 'inherit' })

  // Keep the paths expected by the existing systemd service.
  renameSync(resolve(stage, 'dist/src'), resolve(stage, 'src'))
  rmSync(resolve(stage, 'dist'), { recursive: true })
  cpSync('frontEnd/static', resolve(stage, 'static'), { recursive: true })
  cpSync('License.txt', resolve(stage, 'License.txt'))

  // The generated manifest and lock contain build-machine paths to local patches.
  const { name, version } = JSON.parse(readFileSync('backEnd/package.json', 'utf8'))
  const manifest = { name, version, private: true, scripts: { start: 'node src/index.js' } }
  writeFileSync(resolve(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  for (const metadata of ['pnpm-lock.yaml', 'node_modules/.modules.yaml', 'node_modules/.pnpm-workspace-state-v1.json', 'node_modules/.pnpm/lock.yaml']) {
    rmSync(resolve(stage, metadata), { force: true })
  }

  rmSync('build', { recursive: true, force: true })
  renameSync(stage, 'build')
  console.log('Run with NODE_ENV=production node build/src/index.js')
} finally {
  rmSync(stage, { recursive: true, force: true })
}
