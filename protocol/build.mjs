// Run with Node after "rustup target add wasm32-unknown-unknown".
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('.', import.meta.url))
mkdirSync(new URL('../public/', import.meta.url), { recursive: true })
const flags = [
  '--edition=2024', '--crate-type=cdylib', '--crate-name=g6_codec',
  '--target=wasm32-unknown-unknown', '-Copt-level=z', '-Clto=fat',
  '-Ccodegen-units=1', '-Cpanic=abort', '-Cstrip=symbols',
  '-Clink-arg=-zstack-size=65536', '--remap-path-prefix', cwd + '=protocol/',
]
// A standalone toolchain can provide its own verified target and linker.
if (process.env.G6_WASM_SYSROOT) flags.push('--sysroot', process.env.G6_WASM_SYSROOT)
if (process.env.G6_WASM_LINKER) flags.push('-Clinker=' + process.env.G6_WASM_LINKER)
const run = spawnSync('rustc', [...flags, 'src/lib.rs', '-o', '../public/g6.wasm'], {
  cwd, stdio: 'inherit',
})
if (run.error) throw run.error
process.exitCode = run.status ?? 1
