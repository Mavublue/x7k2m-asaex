// Müşterinin ilgilenebileceği ilanlar: ziyaret kayıtlarından kodla hesaplanır (AI yok).
// web + app AYNI dosya: ilan-web/lib/ilgi.ts = EstateFlow/lib/ilgi.ts
export type IlgiIlan = { id: string; baslik: string; fiyat: number; fotograflar: string[] | null; durum?: string | null };
export type IlgiCihaz = { device_id: string; user_agent: string | null; giris: number; sure: number; son: number };
export type IlgiSatir = {
  ilan: IlgiIlan;
  giris: number;    // kaç kez girdi (5 dk'dan uzun ara = yeni giriş)
  sure: number;     // ilan sayfasında toplam sn
  gun: number;      // kaç ayrı günde açtı
  listede: number;  // liste kartında durma sn
  son: number;      // son bakış (ms)
  zayif: boolean;   // ilanı açmadı / açıp hemen çıktı, sadece listede durdu
  puan: number;
  cihazlar: IlgiCihaz[]; // ilanı açan cihazlar, en çok bakan önce
};

const KISA_SN = 10; // tek giriş + bundan kısa = yanlışlıkla açmış say

export function ilgiHesapla(
  ilanlar: Iterable<IlgiIlan>,
  ziyaretler: { ilan_id: string | null; device_id: string; user_agent: string | null; toplam_sure_sn: number; acilis_sayisi: number; son_aktif_at: string }[],
  oturumlar: { ilan_id: string | null; baslama_at: string }[],
  kartlar: { ilan_id: string; toplam_sure_sn: number; son_gorulme_at: string }[],
): IlgiSatir[] {
  const m = new Map<string, IlgiSatir & { gunler: Set<string>; kartSon: number }>();
  for (const ilan of ilanlar) {
    if (!m.has(ilan.id)) m.set(ilan.id, { ilan, giris: 0, sure: 0, gun: 0, listede: 0, son: 0, zayif: false, puan: 0, cihazlar: [], gunler: new Set(), kartSon: 0 });
  }
  ziyaretler.forEach(z => {
    const r = z.ilan_id ? m.get(z.ilan_id) : undefined;
    if (!r) return;
    r.giris += Math.max(1, z.acilis_sayisi);
    r.sure += z.toplam_sure_sn;
    const son = new Date(z.son_aktif_at).getTime();
    r.son = Math.max(r.son, son);
    let c = r.cihazlar.find(x => x.device_id === z.device_id);
    if (!c) r.cihazlar.push(c = { device_id: z.device_id, user_agent: z.user_agent, giris: 0, sure: 0, son: 0 });
    c.giris += Math.max(1, z.acilis_sayisi);
    c.sure += z.toplam_sure_sn;
    c.son = Math.max(c.son, son);
  });
  oturumlar.forEach(o => {
    const r = o.ilan_id ? m.get(o.ilan_id) : undefined;
    if (r) r.gunler.add(new Date(o.baslama_at).toDateString());
  });
  kartlar.forEach(k => {
    const r = m.get(k.ilan_id);
    if (!r) return;
    r.listede += k.toplam_sure_sn;
    r.kartSon = Math.max(r.kartSon, new Date(k.son_gorulme_at).getTime());
  });
  const sonuc: IlgiSatir[] = [];
  m.forEach(({ gunler, kartSon, ...r }) => {
    r.gun = gunler.size;
    r.cihazlar.sort((a, b) => b.sure - a.sure);
    r.zayif = r.giris === 0 || (r.giris === 1 && r.sure < KISA_SN);
    if (r.zayif && r.listede < KISA_SN) return;
    if (r.zayif) r.son = Math.max(r.son, kartSon);
    // süre 15 dk'da, liste 2 dk'da tavan: açık unutulan sayfa sıralamayı bozmasın
    r.puan = Math.min(r.sure, 900) / 60 + Math.max(0, r.giris - 1) * 1.5 + Math.max(0, r.gun - 1) * 3 + Math.min(r.listede, 120) / 120;
    // eski ilgi solar: 60 günde yarıya iner (6 ay önceki bakış geçen haftakini geçmesin)
    r.puan *= Math.pow(0.5, Math.max(0, Date.now() - r.son) / (60 * 86400000));
    sonuc.push(r);
  });
  return sonuc.sort((a, b) => (Number(a.zayif) - Number(b.zayif)) || (b.puan - a.puan) || (b.son - a.son));
}

export function sureYaz(sn: number): string {
  if (sn < 60) return `${sn} sn`;
  const dk = Math.floor(sn / 60);
  if (dk < 60) return `${dk} dk`;
  return dk % 60 ? `${Math.floor(dk / 60)} sa ${dk % 60} dk` : `${Math.floor(dk / 60)} sa`;
}

export function ilgiNeden(r: IlgiSatir): string {
  if (r.zayif) return `${r.giris === 0 ? 'Açmadı' : 'Açıp hemen çıktı'}, listede ${sureYaz(r.listede)} durdu`;
  return `${r.giris} kez girdi · ${sureYaz(r.sure)} baktı${r.gun > 1 ? ` · ${r.gun} ayrı gün` : ''}`;
}

export function ilgiSon(ms: number): string {
  const gunBasi = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const g = Math.round((gunBasi(Date.now()) - gunBasi(ms)) / 86400000);
  return g <= 0 ? 'bugün' : g === 1 ? 'dün' : `${g} gün önce`;
}

// Kutunun üstündeki küçük istatistik
export function ilgiOzet(satirlar: IlgiSatir[]) {
  const acilan = satirlar.filter(r => r.giris > 0);
  return {
    ilan: acilan.length,
    giris: acilan.reduce((t, r) => t + r.giris, 0),
    sure: acilan.reduce((t, r) => t + r.sure, 0),
    cihaz: new Set(acilan.flatMap(r => r.cihazlar.map(c => c.device_id))).size,
  };
}
