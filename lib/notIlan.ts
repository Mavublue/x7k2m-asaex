// Not metnindeki ilan numaraları: "#1553", "ilan 1553", "ilan no 1553", "[ilan:1553]" → { t, no }; kalan yazı → { t }
// Fiyat/ölçü ("ilan 1500 TL", "5.840.000") ve kelime içi ("yılan 1553") link olmaz. Web (ilan-web/lib) = App (EstateFlow/lib) aynı dosya.
const RE = /\[ilan:\s*#?(\d{3,6})\]|#(\d{3,6})|[iİıI]lan(?:\s*(?:numaras[ıi]|no))?\s*[:.]?\s*#?(\d{4})(?!\d|[.,]\d|\s*(?:tl|ml|m2|m²|₺|bin|milyon)(?![a-zçğıöşü]))/gi;
const HARF = /[0-9A-Za-zÇĞİÖŞÜçğıöşü]/;

export function notParcala(metin: string): { t: string; no?: string }[] {
  const p: { t: string; no?: string }[] = [];
  let son = 0;
  for (const m of metin.matchAll(RE)) {
    const bas = m.index ?? 0;
    if (m[3] && bas > 0 && HARF.test(metin[bas - 1])) continue;
    if (bas > son) p.push({ t: metin.slice(son, bas) });
    const no = m[1] ?? m[2] ?? m[3];
    p.push({ t: m[1] ? `#${no}` : m[0], no });
    son = bas + m[0].length;
  }
  if (son < metin.length) p.push({ t: metin.slice(son) });
  return p;
}
