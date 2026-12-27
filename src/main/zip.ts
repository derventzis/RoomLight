import { createWriteStream, promises as fs } from 'node:fs'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import yazl from 'yazl'
import { remove, rename } from './folders.ts'

const JUNK = /^(\.|desktop\.ini$|thumbs\.db$)/i

// Βάζει στο ZIP ολόκληρους τους φακέλους `folders` (διαδρομές μέσα στον `root`, με «/»), στην ίδια διάταξη.
export async function makeZip(root: string, folders: string[], target: string, progress: (text: string) => void): Promise<number> {
  const part = target + '.part'
  const files: { file: string; name: string; size: number }[] = [], empty: string[] = []
  // Αν κάτι δεν διαβάζεται σταματάμε: ένα ZIP που του λείπουν φωτογραφίες δεν πρέπει να μοιάζει σωστό.
  const walk = async (relative: string) => {
    let found = 0
    for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
      const file = path.join(root, relative, entry.name), name = `${relative}/${entry.name}`
      if (JUNK.test(entry.name) || file === target || file === part) continue
      if (entry.isDirectory()) await walk(name)
      else if (entry.isFile()) files.push({ file, name, size: (await fs.stat(file)).size })
      else continue
      found++
    }
    if (!found) empty.push(relative)
  }
  // Φάκελος μέσα σε άλλον που ήδη μπαίνει ολόκληρος δεν ξαναγράφεται.
  for (const folder of folders) if (!folders.some(other => folder.startsWith(other + '/'))) await walk(folder)

  const zip = new yazl.ZipFile()
  // Το macOS γράφει τα ελληνικά αποσυντεθειμένα (NFD): με NFC τα ονόματα φαίνονται σωστά και στα Windows.
  // Ελαφριά συμπίεση: οι φωτογραφίες είναι ήδη συμπιεσμένες, και έτσι το ανοίγουν όλα τα προγράμματα.
  for (const { file, name } of files) zip.addFile(file, name.normalize('NFC'), { compressionLevel: 1 })
  for (const name of empty) zip.addEmptyDirectory(name.normalize('NFC'))
  zip.end()

  const total = Math.max(1, Math.ceil(files.reduce((sum, f) => sum + f.size, 0) / 1e6))
  let written = 0, shown = -1
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      written += chunk.length
      const now = Math.min(total, Math.floor(written / 1e6))
      if (now !== shown) progress(`${shown = now} of ${total} MB`)
      done(null, chunk)
    }
  })
  zip.on('error', (e: Error) => meter.destroy(e))
  try {
    await pipeline(zip.outputStream, meter, createWriteStream(part))
    await rename(part, target)
  } catch (e) {
    await remove(part)
    throw (e as NodeJS.ErrnoException).code === 'ENOSPC' ? new Error('There is not enough free space for the ZIP file.') : e
  }
  return files.length
}
