export interface CodeCount {
  root: string
  total: number
  folders: { path: string; count: number }[] // όσοι έχουν τουλάχιστον έναν κωδικό, σε σχέση με τον root (με «/»)
  unread: string[] // υποφάκελοι που δεν άνοιξαν, άρα δεν μετρήθηκαν όσα έχουν μέσα
}

// «Ερμού 10 (1234-1235)» → 2. Μετράει μόνο η πρώτη παρένθεση, και η παύλα χωρίζει κωδικούς, δεν δηλώνει εύρος.
export const countCodes = (folderName: string) =>
  (/\((.*?)\)/.exec(folderName)?.[1] ?? '').split('-').filter(code => code.trim()).length

// Κωδικός που στέλνει ένα τελειωμένο στον DONE: τουλάχιστον τρία ψηφία, ώστε να μη μετράνε το «(2)» που
// μπαίνει σε φάκελο με ίδιο όνομα, ούτε σημειώσεις όπως «(2ος όροφος)».
const isCode = (text: string) => /^\S*\d{3,}\S*$/.test(text)
export const hasCode = (name: string) => (/\((.*?)\)/.exec(name)?.[1] ?? '').split('-').some(code => isCode(code.trim()))

// «1234, 1235» → «1234-1235». null: δεν είναι κωδικοί.
export function cleanCode(text: string): string | null {
  const codes = text.split(/[\s,()-]+/).filter(Boolean)
  return codes.length && codes.every(isCode) ? codes.join('-') : null
}

// Ο κωδικός μπαίνει πάντα στην πρώτη παρένθεση, γιατί μόνο εκείνη μετράει το countCodes.
export function withCode(address: string, code: string): string {
  const name = address.replace(/ \(\d{1,2}\)$/, ''), at = name.indexOf('(')
  return at < 0 ? `${name} (${code})` : `${name.slice(0, at).trimEnd()} (${code}) ${name.slice(at)}`.trim()
}

// Οι ημερομηνίες έρχονται ως 2026-12-27. Τα «/» δεν επιτρέπονται σε όνομα αρχείου, γι' αυτό γράφονται με τελείες.
export const zipName = (from: string, to: string) =>
  ['FOTOGRAFIES', 'DONE', ...[from, to].filter(Boolean).map(d => d.split('-').reverse().join('.'))].join(' - ')
