const PSEUDO_MAP: Record<string, string> = {
  a: 'à', b: 'ƀ', c: 'ç', d: 'đ', e: 'ë', f: 'ƒ', g: 'ğ', h: 'ħ',
  i: 'ï', j: 'ĵ', k: 'ķ', l: 'ĺ', m: 'ɱ', n: 'ñ', o: 'ö', p: 'þ',
  q: 'ǫ', r: 'ŕ', s: 'š', t: 'ŧ', u: 'ü', v: 'ṽ', w: 'ŵ', x: 'ẋ',
  y: 'ÿ', z: 'ž',
  A: 'À', B: 'Ɓ', C: 'Ç', D: 'Đ', E: 'Ë', F: 'Ƒ', G: 'Ğ', H: 'Ħ',
  I: 'Ï', J: 'Ĵ', K: 'Ķ', L: 'Ĺ', M: 'Ɱ', N: 'Ñ', O: 'Ö', P: 'Þ',
  Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ŧ', U: 'Ü', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ',
  Y: 'Ÿ', Z: 'Ž',
};

export function pseudoLocalizeString(input: string): string {
  const parts = input.split(/(\{\{[^}]+\}\})/g);
  const transformed = parts
    .map((part) => {
      if (part.startsWith('{{') && part.endsWith('}}')) return part;
      return Array.from(part)
        .map((ch) => PSEUDO_MAP[ch] ?? ch)
        .join('');
    })
    .join('');
  return `[${transformed} ~]`;
}

export function pseudoLocalizeObject<T>(value: T): T {
  if (typeof value === 'string') return pseudoLocalizeString(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => pseudoLocalizeObject(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = pseudoLocalizeObject(v);
    }
    return out as T;
  }
  return value;
}
