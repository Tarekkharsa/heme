const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s }

/// Each meaning scores by its nearest examples: the mean of the best three similarities.
export function rank(bank, v) {
  const by = new Map()
  for (const e of bank) { const s = dot(e.v, v); const l = by.get(e.meant) ?? []; l.push(s); by.set(e.meant, l) }
  return [...by].map(([m, l]) => { l.sort((a, b) => b - a); const k = l.slice(0, 3); return [m, k.reduce((a, b) => a + b, 0) / k.length] }).sort((a, b) => b[1] - a[1])
}

