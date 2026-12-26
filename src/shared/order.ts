// Σειρά και αρίθμηση φωτογραφιών. Η θέση στη λίστα είναι ο αριθμός: 01, 02, 03...

export function move<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || from >= items.length) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item)
  return next
}

export const photoNumber = (index: number, total: number) =>
  String(index + 1).padStart(Math.max(2, String(total).length), '0')

export const toggle = (list: string[] = [], item: string, on: boolean) =>
  on ? [...list.filter(i => i !== item), item] : list.filter(i => i !== item)

// Δεκτή μόνο αναδιάταξη των ίδιων φωτογραφιών: τίποτα δεν χάνεται και τίποτα δεν διπλασιάζεται.
export const isReorder = (current: string[], next: string[]) =>
  current.length === next.length && new Set(next).size === next.length && next.every(p => current.includes(p))
