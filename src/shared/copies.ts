// Συμπλήρωση φωτογραφιών με ελαφρώς κομμένα αντίγραφα, ώσπου να γίνουν όσες θέλει ο χρήστης.
export const MAX_TOTAL = 100
export const MIN_CROP_PERCENT = 1
export const MAX_CROP_PERCENT = 50

// Κάθε γύρος κόβει ξανά το αποτέλεσμα του προηγούμενου, όσο χρειάζεται από κάθε πλευρά ώστε να φύγει το `percent` κάθε διάστασης.
export function copyBox(width: number, height: number, percent: number, round: number) {
  const box = { left: 0, top: 0, width, height }
  for (let i = 0; i < round; i++) {
    const x = Math.floor(box.width * percent / 200), y = Math.floor(box.height * percent / 200)
    box.left += x; box.top += y
    box.width -= 2 * x; box.height -= 2 * y
  }
  return box
}

// Η αρίθμηση συνεχίζει από τον μεγαλύτερο αριθμό του φακέλου («12.jpg», «12_exported.jpg»).
export const nextNumber = (files: string[]) =>
  Math.max(0, ...files.map(f => Number(/^(\d+)(?=_|\.[^.]*$|$)/.exec(f)?.[1] ?? 0))) + 1
