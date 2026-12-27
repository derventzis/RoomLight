import { promises as fs } from 'node:fs'
import path from 'node:path'
import { countCodes, type CodeCount } from '../shared/codes.ts'

// Μετράει τους κωδικούς στα ονόματα όλων των υποφακέλων, σε κάθε βάθος. Ο ίδιος κωδικός σε δύο φακέλους μετράει δύο φορές.
export async function countAll(root: string): Promise<CodeCount> {
  const folders: CodeCount['folders'] = [], unread: string[] = []
  const walk = async (dir: string, relative: string) => {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(e => {
      if (!relative) throw new Error(`The folder could not be read: ${root}`)
      console.error(e)
      unread.push(relative)
      return []
    })
    for (const entry of entries) {
      const full = path.join(dir, entry.name), name = relative ? `${relative}/${entry.name}` : entry.name
      // Σύνδεσμος προς φάκελο: μετράει το όνομά του, αλλά δεν μπαίνουμε μέσα, για να μη γυρίζουμε σε κύκλο.
      const link = entry.isSymbolicLink()
      if (!entry.isDirectory() && !(link && (await fs.stat(full).catch(() => null))?.isDirectory())) continue
      const count = countCodes(entry.name)
      if (count) folders.push({ path: name, count })
      if (!link) await walk(full, name)
    }
  }
  await walk(root, '')
  folders.sort((a, b) => a.path.localeCompare(b.path, 'el', { numeric: true }))
  return { root, total: folders.reduce((sum, f) => sum + f.count, 0), folders, unread }
}
