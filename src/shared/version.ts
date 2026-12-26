// Σύγκριση εκδόσεων x.y.z. Μια δοκιμαστική (0.4.0-beta.1) είναι παλιότερη από την τελική 0.4.0.
export function isNewer(next: string, current: string): boolean {
  const read = (v: string) => /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(v)
  const a = read(next), b = read(current)
  if (!a || !b) return false
  for (let i = 1; i <= 3; i++) if (Number(a[i]) !== Number(b[i])) return Number(a[i]) > Number(b[i])
  return !a[4] && !!b[4]
}
