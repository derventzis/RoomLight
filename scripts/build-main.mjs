import { copyFile } from 'node:fs/promises'
import { build } from 'esbuild'

await build({
  entryPoints: ['src/main/main.ts', 'src/main/preload.ts'],
  outdir: 'dist', bundle: true, platform: 'node', format: 'cjs',
  external: ['electron', 'sharp']
})

await copyFile('build/icon.png', 'dist/icon.png')
