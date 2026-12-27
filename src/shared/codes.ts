export interface CodeCount {
  root: string
  total: number
  folders: { path: string; count: number }[] // όσοι έχουν τουλάχιστον έναν κωδικό, σε σχέση με τον root (με «/»)
  unread: string[] // υποφάκελοι που δεν άνοιξαν, άρα δεν μετρήθηκαν όσα έχουν μέσα
}

// «Ερμού 10 (1234-1235)» → 2. Μετράει μόνο η πρώτη παρένθεση, και η παύλα χωρίζει κωδικούς, δεν δηλώνει εύρος.
export const countCodes = (folderName: string) =>
  (/\((.*?)\)/.exec(folderName)?.[1] ?? '').split('-').filter(code => code.trim()).length

// Οι ημερομηνίες έρχονται ως 2026-12-27. Τα «/» δεν επιτρέπονται σε όνομα αρχείου, γι' αυτό γράφονται με τελείες.
export const zipName = (from: string, to: string) =>
  ['FOTOGRAFIES', 'DONE', ...[from, to].filter(Boolean).map(d => d.split('-').reverse().join('.'))].join(' - ')
