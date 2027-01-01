import type { Edit, Pixels } from './edit.ts'
import type { CodeCount } from './codes.ts'
import type { Op } from './retouch.ts'
import type { Settings } from './settings.ts'

export interface Apartment {
  id: string
  region: string
  address: string
  photos: string[]
  createdAt: string
  noListing?: string[] // όσες ΔΕΝ μπαίνουν στους φακέλους «Αγγελία»
  updatedAt?: string
  exported?: string // πότε έγινε Save & Export· λείπει όσο το διαμέρισμα είναι WIP
  folder?: string // μόνο στα exported: ο τελικός φάκελος, σε σχέση με τον DONE (με «/»)
  published?: { path: string; size: number }[] // τα πρωτότυπα που γράψαμε εκεί, για να τον αναγνωρίζουμε
  ready?: { internet: number; listing: number; watermark: number } // WIP με έτοιμες τελικές φωτογραφίες· υπολογίζεται, δεν αποθηκεύεται
  finished?: { at: string; key: string } // Save & Export χωρίς κωδικό: οι τελικές είναι στον φάκελο του WIP. key: το περιεχόμενο που είχαν
  waiting?: boolean // τελειωμένο που περιμένει κωδικό για να πάει στον DONE· υπολογίζεται, δεν αποθηκεύεται
  edits?: Record<string, Edit> // ανά όνομα φωτογραφίας· λείπει όση δεν έχει επεξεργασία
}

export interface AddResult {
  apartment: Apartment
  failed: string[]
}

export interface AutoResult {
  apartment: Apartment
  failed: string[]
}

export interface ExportResult {
  path: string
  waiting?: boolean // έμεινε στο WIP ώσπου να μπει κωδικός
}

export interface Api {
  version(): Promise<string>
  checkUpdate(): Promise<string | null> // η νέα έκδοση, αν υπάρχει
  installUpdate(): Promise<'manual' | 'restarting'> // manual: άνοιξε η λήψη στον browser (macOS)
  saveAndExit(id: string): Promise<ExportResult | null>
  moveReady(id: string): Promise<ExportResult | null> // ένα έτοιμο διαμέρισμα στον DONE, όπως είναι
  moveAllReady(ids: string[]): Promise<{ moved: number; failed: string[] } | null> // null: ακυρώθηκε
  addCode(id: string, code: string): Promise<ExportResult | null> // ο κωδικός μπαίνει στο όνομα και το διαμέρισμα πάει στον DONE
  moveCoded(): Promise<{ moved: string[]; failed: string[] }> // όσα πήραν κωδικό με μετονομασία του φακέλου τους
  pickWorkDir(): Promise<Settings>
  onProgress(listener: (text: string) => void): () => void
  list(): Promise<Apartment[]>
  pickPhotos(inDone?: boolean): Promise<string[]> // inDone: το παράθυρο ανοίγει στον φάκελο DONE
  makeCopies(paths: string[], total: number, percent: number): Promise<number> // πόσα κομμένα αντίγραφα έγιναν
  countCodes(): Promise<CodeCount | null> // ζητάει φάκελο· null: ακυρώθηκε
  pickZip(name: string): Promise<string | null> // πού θα γραφτεί το ZIP της τελευταίας μέτρησης· null: ακυρώθηκε
  makeZip(): Promise<number> // πόσα αρχεία μπήκαν
  showResult(): Promise<void> // τα τελευταία αντίγραφα ή το ZIP στον Explorer ή στον Finder
  create(region: string, address: string, paths: string[]): Promise<AddResult>
  addPhotos(id: string, dropped?: string[]): Promise<AddResult | null> // χωρίς `dropped` ανοίγει παράθυρο επιλογής
  dropped(file: File): Promise<string[]> // φωτογραφίες από αρχείο ή φάκελο που σύρθηκε στο παράθυρο
  openFolder(id: string): Promise<void> // ο φάκελος του διαμερίσματος, στον WIP ή στον DONE
  remove(id: string): Promise<boolean>
  preview(id: string, photo: string, ops: Op[], detailed?: boolean): Promise<Pixels> // με τις αφαιρέσεις, χωρίς blur/φως
  saveEdit(id: string, photo: string, edit: Edit): Promise<Apartment>
  settings(): Promise<Settings>
  saveSettings(patch: Partial<Settings>): Promise<Settings>
  pickExportDir(): Promise<Settings>
  pickLogo(): Promise<Settings>
  removeLogo(): Promise<Settings>
  removePhoto(id: string, photo: string): Promise<Apartment | null>
  auto(id: string, photos: string[]): Promise<AutoResult>
  reorder(id: string, photos: string[]): Promise<Apartment>
  setListing(id: string, photo: string, excluded: boolean): Promise<Apartment>
  autoStraighten(id: string, photo: string, lens: number): Promise<number>
}
