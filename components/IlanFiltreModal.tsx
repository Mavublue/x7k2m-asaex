import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, Modal, FlatList, SectionList, KeyboardAvoidingView, Platform,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { Colors, Radius, Spacing } from '../constants/theme';
import { IL_LISTESI, getMahalleGruplar, MahalleGrup } from '../constants/turkiye';

// İlanlarım'daki filtre penceresinin aynısı (durum filtresi hariç). İlanlarım kendi kopyasını kullanır:
// orada filtre eklenir/değişirse burada da yap (app/(tabs)/ilanlar.tsx).

type KonumluIlan = { konum: string | null; ilce: string | null; mahalle: string | null };
export type FiltreliIlan = KonumluIlan & {
  baslik: string; fiyat: number; tip: string; portfoy_no: string | null; musteri_gizle: boolean | null;
  kategori: string | null; oda_sayisi: string | null; bina_yasi: string | null; kat_sayisi: string | null; bulundugu_kat: string | null;
  ozellik_ids: string[];
};

function normalizeMahalle(m: string): string {
  return m.toLowerCase().replace(/\s*(mahallesi|mah\.?)\s*$/, '').replace(/\s+/g, '').trim();
}

function konumAgaciOlustur(ilanlar: KonumluIlan[]) {
  const ham: Record<string, Record<string, Map<string, string>>> = {};
  ilanlar.forEach(i => {
    if (!i.konum?.trim()) return;
    const ilceler = (ham[i.konum] ??= {});
    if (!i.ilce?.trim()) return;
    const mahalleler = (ilceler[i.ilce] ??= new Map());
    if (i.mahalle?.trim()) mahalleler.set(normalizeMahalle(i.mahalle), i.mahalle);
  });
  const agac: Record<string, Record<string, MahalleGrup[]>> = {};
  Object.entries(ham).forEach(([il, ilceler]) => {
    agac[il] = {};
    Object.entries(ilceler).forEach(([ilce, mahalleler]) => {
      const tumGruplar = getMahalleGruplar(il, ilce);
      const bilinen = new Set(tumGruplar.flatMap(g => g.mahalleler).map(normalizeMahalle));
      const gruplar = tumGruplar
        .map(g => ({ semt: g.semt, mahalleler: g.mahalleler.filter(m => mahalleler.has(normalizeMahalle(m))) }))
        .filter(g => g.mahalleler.length > 0);
      // Sabit listede olmayan mahalleler de kaybolmasın: semtsiz, en altta
      const digerleri = [...mahalleler].filter(([k]) => !bilinen.has(k)).map(([, m]) => m).sort((a, b) => a.localeCompare(b, 'tr'));
      if (digerleri.length > 0) gruplar.push({ semt: null, mahalleler: digerleri });
      agac[il][ilce] = gruplar;
    });
  });
  return agac;
}

const ODALAR = ['Stüdyo', '1+0', '1+1', '2+0', '2+1', '2+2', '3+0', '3+1', '3+2', '3+3', '4+0', '4+1', '4+2', '4+3', '4+4', '5+0', '5+1', '5+2', '5+3', '5+4', '6+0', '6+1', '6+2', '6+3', '6+4', '7+0', '7+1', '7+2', '7+3', '7+4', '8+0', '8+1', '8+2', '8+3', '8+4', '9+0', '9+1', '9+2', '9+3', '9+4', '10+0', '10+1', '10+2', '10+3', '10+4', '10+'];

const odaToOdaSayisi = (oda: string): number => {
  if (oda === 'Stüdyo') return 0;
  const m = oda.match(/^(\d+)/);
  return m ? parseInt(m[1]) : -1;
};
const odaIsExpandable = (o: string) => /^\d+\+\d+$/.test(o);
const odaUstuListesi = (base: string): string[] => {
  if (!odaIsExpandable(base)) return [base];
  const baseN = odaToOdaSayisi(base);
  return ODALAR.filter(o => odaToOdaSayisi(o) >= baseN);
};
const KATEGORILER = ['Daire', 'Villa', 'Dubleks', 'Tripleks', 'Fourleks', 'Arsa', 'Tarla', 'İşyeri', 'Otel', 'Müstakil Ev', 'Rezidans'];
const BINA_YASLARI = ['0', '1', '2', '3', '4', '5', '6-10', '11-15', '16-20', '21-25', '+30'];
const KAT_SAYISI_DEGERLERI = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '20+'];
const BULUNDUGU_KAT_DEGERLERI = ['Giriş Altı Kot', 'Bodrum Kat', 'Zemin Kat', 'Bahçe Katı', 'Giriş Katı', 'Yüksek Giriş', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20+', 'Çatı Katı', 'Müstakil', 'Villa Tipi'];

export type FiltreState = {
  tip: string;
  musteriGizle: string;
  kategoriler: string[];
  kategoriler_haric: string[];
  filterIl: string[];
  filterIlce: string[];
  filterMahalle: string[];
  fiyatMin: string;
  fiyatMax: string;
  odalar: string[];
  binaYaslari: string[];
  binaYaslari_haric: string[];
  katSayilari: string[];
  bulunduguKatlar: string[];
  bulunduguKatlar_haric: string[];
  ozellikler: string[];
  ozellikler_haric: string[];
};

export const BOS_FILTRE: FiltreState = {
  tip: 'Tümü', musteriGizle: 'Tümü',
  kategoriler: [], kategoriler_haric: [], filterIl: [], filterIlce: [], filterMahalle: [],
  fiyatMin: '', fiyatMax: '', odalar: [],
  binaYaslari: [], binaYaslari_haric: [],
  katSayilari: [],
  bulunduguKatlar: [], bulunduguKatlar_haric: [],
  ozellikler: [], ozellikler_haric: [],
};

export function aktifFiltreSayisi(f: FiltreState) {
  let n = 0;
  if (f.tip !== 'Tümü') n++;
  if (f.musteriGizle !== 'Tümü') n++;
  if (f.kategoriler.length || f.kategoriler_haric.length) n++;
  if (f.filterIl.length || f.filterIlce.length || f.filterMahalle.length) n++;
  if (f.fiyatMin || f.fiyatMax) n++;
  if (f.odalar.length) n++;
  if (f.binaYaslari.length || f.binaYaslari_haric.length) n++;
  if (f.katSayilari.length) n++;
  if (f.bulunduguKatlar.length || f.bulunduguKatlar_haric.length) n++;
  if (f.ozellikler.length || f.ozellikler_haric.length) n++;
  return n;
}

export function ilanFiltrele<T extends FiltreliIlan>(ilanlar: T[], f: FiltreState, search: string): T[] {
  let r = ilanlar;
    if (f.tip !== 'Tümü') r = r.filter(i => i.tip === f.tip);
    if (f.musteriGizle === 'Görünür') r = r.filter(i => !i.musteri_gizle);
    else if (f.musteriGizle === 'Gizli') r = r.filter(i => !!i.musteri_gizle);
    // 'Tümü' = no filter
    if (f.kategoriler.length) r = r.filter(i => {
      const ilanCats = (i.kategori ?? '').split(',').map(s => s.trim()).filter(Boolean);
      return ilanCats.some(c => f.kategoriler.includes(c));
    });
    if (f.kategoriler_haric.length) r = r.filter(i => {
      const ilanCats = (i.kategori ?? '').split(',').map(s => s.trim()).filter(Boolean);
      return !ilanCats.some(c => f.kategoriler_haric.includes(c));
    });
    if (f.filterIl.length || f.filterIlce.length || f.filterMahalle.length) {
      r = r.filter(ilan => {
        if (f.filterIl.length > 0 && !f.filterIl.includes(ilan.konum ?? '')) return false;
        if (f.filterIlce.length > 0 && (!ilan.ilce || !f.filterIlce.includes(ilan.ilce))) return false;
        if (f.filterMahalle.length > 0 && !f.filterMahalle.some(m => normalizeMahalle(ilan.mahalle ?? '') === normalizeMahalle(m))) return false;
        return true;
      });
    }
    if (f.fiyatMin) r = r.filter(i => i.fiyat >= parseInt(f.fiyatMin.replace(/\./g, '')));
    if (f.fiyatMax) r = r.filter(i => i.fiyat <= parseInt(f.fiyatMax.replace(/\./g, '')));
    if (f.odalar.length) r = r.filter(i => i.oda_sayisi && f.odalar.includes(i.oda_sayisi));
    if (f.binaYaslari.length) r = r.filter(i => i.bina_yasi && f.binaYaslari.includes(i.bina_yasi));
    if (f.binaYaslari_haric.length) r = r.filter(i => !i.bina_yasi || !f.binaYaslari_haric.includes(i.bina_yasi));
    if (f.katSayilari.length) r = r.filter(i => i.kat_sayisi && f.katSayilari.includes(i.kat_sayisi));
    if (f.bulunduguKatlar.length) r = r.filter(i => i.bulundugu_kat && f.bulunduguKatlar.includes(i.bulundugu_kat));
    if (f.bulunduguKatlar_haric.length) r = r.filter(i => !i.bulundugu_kat || !f.bulunduguKatlar_haric.includes(i.bulundugu_kat));
    if (f.ozellikler.length) r = r.filter(i => {
      const ilanOz: string[] = i.ozellik_ids ?? [];
      return f.ozellikler.every(o => ilanOz.includes(o));
    });
    if (f.ozellikler_haric.length) r = r.filter(i => {
      const ilanOz: string[] = i.ozellik_ids ?? [];
      return !f.ozellikler_haric.some(o => ilanOz.includes(o));
    });
    if (search) r = r.filter(i =>
      (i.baslik ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (i.konum ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (i.ilce ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (i.mahalle ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (i.portfoy_no ?? '').toLowerCase().includes(search.toLowerCase())
    );
  return r;
}

export default function IlanFiltreModal({ visible, ilanlar, filtre, search, setSearch, onUygula, onClose }: {
  visible: boolean; ilanlar: KonumluIlan[]; filtre: FiltreState; search: string;
  setSearch: (s: string) => void; onUygula: (f: FiltreState) => void; onClose: () => void;
}) {
  const [gecici, setGecici] = useState<FiltreState>(BOS_FILTRE);
  const [filterPage, setFilterPage] = useState<'main' | 'il' | 'ilce' | 'mahalle' | 'oda'>('main');
  const [konumSearch, setKonumSearch] = useState('');
  const [tumOzellikler, setTumOzellikler] = useState<{ id: string; ad: string }[]>([]);

  useEffect(() => {
    if (visible) { setGecici(filtre); setFilterPage('main'); }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    supabase.from('ozellikler').select('id, ad').order('ad').then(({ data }) => { if (data) setTumOzellikler(data); });
  }, []);

  const konumAgaci = useMemo(() => konumAgaciOlustur(ilanlar), [ilanlar]);
  const konumIller = useMemo(() => [
    ...IL_LISTESI.filter(il => konumAgaci[il]),
    ...Object.keys(konumAgaci).filter(il => !IL_LISTESI.includes(il)).sort((a, b) => a.localeCompare(b, 'tr')),
  ], [konumAgaci]);

  type Section = { title: string; showHeader: boolean; data: string[]; key: string };
  let konumSections: Section[] = [];
  const q = konumSearch.toLowerCase();
  if (filterPage === 'il') {
    konumSections = [{
      title: '', showHeader: false, key: 'iller',
      data: konumIller.filter(i => i.toLowerCase().includes(q)),
    }];
  } else if (filterPage === 'ilce') {
    gecici.filterIl.forEach(il => {
      const ilceler = Object.keys(konumAgaci[il] ?? {}).sort((a,b) => a.localeCompare(b,'tr')).filter(i => i.toLowerCase().includes(q));
      if (ilceler.length > 0) konumSections.push({ title: il, showHeader: gecici.filterIl.length > 1, data: ilceler, key: il });
    });
  } else if (filterPage === 'mahalle') {
    const cokIlce = gecici.filterIl.length > 1 || gecici.filterIlce.length > 1;
    gecici.filterIl.forEach(il => {
      gecici.filterIlce.forEach(ilce => {
        const gruplar = (konumAgaci[il]?.[ilce] ?? [])
          .map(g => {
            const semtMatch = g.semt && g.semt.toLowerCase().includes(q);
            return { semt: g.semt, mahalleler: semtMatch ? g.mahalleler : g.mahalleler.filter(m => m.toLowerCase().includes(q)) };
          })
          .filter(g => g.mahalleler.length > 0);
        gruplar.forEach((g, gi) => {
          const baseTitle = cokIlce ? `${il} - ${ilce}` : '';
          const title = g.semt ? (baseTitle ? `${baseTitle} • ${g.semt}` : g.semt) : baseTitle;
          konumSections.push({ title, showHeader: !!title, data: g.mahalleler, key: `${il}|${ilce}|${g.semt ?? `__${gi}`}` });
        });
      });
    });
  }

  function formatFiyat(val: string) {
    const digits = val.replace(/\D/g, '');
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function toggleKategori(k: string) {
    setGecici(g => ({
      ...g,
      kategoriler: g.kategoriler.includes(k) ? g.kategoriler.filter(x => x !== k) : [...g.kategoriler, k],
      kategoriler_haric: g.kategoriler_haric.filter(x => x !== k),
    }));
  }
  function toggleKategoriHaric(k: string) {
    setGecici(g => ({
      ...g,
      kategoriler: g.kategoriler.filter(x => x !== k),
      kategoriler_haric: g.kategoriler_haric.includes(k) ? g.kategoriler_haric.filter(x => x !== k) : [...g.kategoriler_haric, k],
    }));
  }

  function toggleOda(o: string) {
    const sec = gecici.odalar.includes(o);
    setGecici(g => ({ ...g, odalar: sec ? g.odalar.filter(x => x !== o) : [...g.odalar, o] }));
  }
  function toggleOdaUstu(o: string) {
    const ekle = odaUstuListesi(o);
    if (ekle.length <= 1) return;
    const tumu = ekle.every(x => gecici.odalar.includes(x));
    setGecici(g => ({
      ...g,
      odalar: tumu ? g.odalar.filter(x => !ekle.includes(x)) : Array.from(new Set([...g.odalar, ...ekle])),
    }));
  }

  function toggleOzellik(o: string) {
    setGecici(g => ({
      ...g,
      ozellikler_haric: g.ozellikler_haric.filter(x => x !== o),
      ozellikler: g.ozellikler.includes(o) ? g.ozellikler.filter(x => x !== o) : [...g.ozellikler, o],
    }));
  }
  function toggleOzellikHaric(o: string) {
    setGecici(g => ({
      ...g,
      ozellikler: g.ozellikler.filter(x => x !== o),
      ozellikler_haric: g.ozellikler_haric.includes(o) ? g.ozellikler_haric.filter(x => x !== o) : [...g.ozellikler_haric, o],
    }));
  }
  function toggleBinaYasi(b: string) {
    setGecici(g => ({
      ...g,
      binaYaslari_haric: g.binaYaslari_haric.filter(x => x !== b),
      binaYaslari: g.binaYaslari.includes(b) ? g.binaYaslari.filter(x => x !== b) : [...g.binaYaslari, b],
    }));
  }
  function toggleBinaYasiHaric(b: string) {
    setGecici(g => ({
      ...g,
      binaYaslari: g.binaYaslari.filter(x => x !== b),
      binaYaslari_haric: g.binaYaslari_haric.includes(b) ? g.binaYaslari_haric.filter(x => x !== b) : [...g.binaYaslari_haric, b],
    }));
  }
  function toggleBulunduguKat(k: string) {
    setGecici(g => ({
      ...g,
      bulunduguKatlar_haric: g.bulunduguKatlar_haric.filter(x => x !== k),
      bulunduguKatlar: g.bulunduguKatlar.includes(k) ? g.bulunduguKatlar.filter(x => x !== k) : [...g.bulunduguKatlar, k],
    }));
  }
  function toggleBulunduguKatHaric(k: string) {
    setGecici(g => ({
      ...g,
      bulunduguKatlar: g.bulunduguKatlar.filter(x => x !== k),
      bulunduguKatlar_haric: g.bulunduguKatlar_haric.includes(k) ? g.bulunduguKatlar_haric.filter(x => x !== k) : [...g.bulunduguKatlar_haric, k],
    }));
  }

  return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={() => {
        if (filterPage !== 'main') setFilterPage('main');
        else onClose();
      }}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalDimmer} onPress={() => {
            if (filterPage !== 'main') setFilterPage('main');
            else onClose();
          }} />
          <View style={styles.modalPanel}>

            {/* SAYFA: ANA FİLTRELER */}
            {filterPage === 'main' && (
              <>
                <View style={styles.modalHeader}>
                  <TouchableOpacity onPress={() => onClose()}>
                    <Text style={styles.modalKapat}>✕</Text>
                  </TouchableOpacity>
                  <Text style={styles.modalBaslik}>Ara ve Filtrele</Text>
                  <TouchableOpacity onPress={() => { setGecici(BOS_FILTRE); setSearch(''); }}>
                    <Text style={styles.modalSifirla}>Sıfırla</Text>
                  </TouchableOpacity>
                </View>

                <View style={{ paddingHorizontal: Spacing.xl, paddingBottom: Spacing.sm }}>
                  <TextInput
                    style={styles.modalSearchInput}
                    placeholder="Başlık, il, ilçe ara..."
                    placeholderTextColor={Colors.outlineVariant}
                    value={search}
                    onChangeText={setSearch}
                  />
                </View>

                <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
                  <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.modalScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

                    <FilterSection title="Müşteri Görünürlüğü">
                      <View style={styles.chipRow}>
                        {['Tümü', 'Görünür', 'Gizli'].map(g => (
                          <TouchableOpacity key={g} style={[styles.chip, gecici.musteriGizle === g && styles.chipActive]} onPress={() => setGecici(prev => ({ ...prev, musteriGizle: g }))}>
                            <Text style={[styles.chipText, gecici.musteriGizle === g && styles.chipTextActive]}>{g}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </FilterSection>

                    <FilterSection title="Satış Tipi">
                      <View style={styles.chipRow}>
                        {['Tümü', 'Satılık', 'Kiralık'].map(t => (
                          <TouchableOpacity key={t} style={[styles.chip, gecici.tip === t && styles.chipActive]} onPress={() => setGecici(g => ({ ...g, tip: t }))}>
                            <Text style={[styles.chipText, gecici.tip === t && styles.chipTextActive]}>{t}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </FilterSection>

                    <FilterSection title="Emlak Tipi">
                      <View style={styles.chipRow}>
                        {KATEGORILER.map(k => (
                          <TouchableOpacity key={k}
                            style={[styles.chip, gecici.kategoriler.includes(k) && styles.chipActive, gecici.kategoriler_haric.includes(k) && styles.chipHaric]}
                            onPress={() => toggleKategori(k)} onLongPress={() => toggleKategoriHaric(k)} delayLongPress={500}>
                            <Text style={[styles.chipText, gecici.kategoriler.includes(k) && styles.chipTextActive, gecici.kategoriler_haric.includes(k) && styles.chipHaricText]}>{k}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </FilterSection>

                    <FilterSection title="Konum">
                      <View style={{ flexDirection: 'column', gap: 12 }}>
                        {/* İl Kutusu */}
                        <TouchableOpacity
                          style={[styles.konumBox, gecici.filterIl.length > 0 && styles.konumBoxAktif]}
                          onPress={() => { setKonumSearch(''); setFilterPage('il'); }}
                        >
                          <Text style={[styles.konumBoxText, gecici.filterIl.length > 0 && styles.konumBoxTextAktif]} numberOfLines={1}>
                            {gecici.filterIl.length > 0 ? `${gecici.filterIl.length} İl Seçildi` : 'İl Seçin'}
                          </Text>
                          {gecici.filterIl.length > 0
                            ? <TouchableOpacity onPress={() => setGecici(g => ({ ...g, filterIl: [], filterIlce: [], filterMahalle: [] }))} style={{ paddingLeft: 10, paddingVertical: 4 }}>
                                <Text style={styles.konumBoxSil}>✕ Temizle</Text>
                              </TouchableOpacity>
                            : <Text style={styles.konumBoxChevron}>▾</Text>
                          }
                        </TouchableOpacity>

                        {/* İlçe Kutusu */}
                        <TouchableOpacity
                          style={[styles.konumBox, gecici.filterIlce.length > 0 && styles.konumBoxAktif, gecici.filterIl.length === 0 && styles.konumBoxDisabled]}
                          onPress={() => { if (gecici.filterIl.length === 0) return; setKonumSearch(''); setFilterPage('ilce'); }}
                          activeOpacity={gecici.filterIl.length > 0 ? 0.7 : 1}
                        >
                          <Text style={[styles.konumBoxText, gecici.filterIlce.length > 0 && styles.konumBoxTextAktif, gecici.filterIl.length === 0 && { color: Colors.outline }]} numberOfLines={1}>
                            {gecici.filterIlce.length > 0 ? `${gecici.filterIlce.length} İlçe Seçildi` : 'İlçe Seçin'}
                          </Text>
                          {gecici.filterIlce.length > 0
                            ? <TouchableOpacity onPress={() => setGecici(g => ({ ...g, filterIlce: [], filterMahalle: [] }))} style={{ paddingLeft: 10, paddingVertical: 4 }}>
                                <Text style={styles.konumBoxSil}>✕ Temizle</Text>
                              </TouchableOpacity>
                            : <Text style={[styles.konumBoxChevron, gecici.filterIl.length === 0 && { color: Colors.outline }]}>▾</Text>
                          }
                        </TouchableOpacity>

                        {/* Mahalle Kutusu */}
                        <TouchableOpacity
                          style={[styles.konumBox, gecici.filterMahalle.length > 0 && styles.konumBoxAktif, gecici.filterIlce.length === 0 && styles.konumBoxDisabled]}
                          onPress={() => { if (gecici.filterIlce.length === 0) return; setKonumSearch(''); setFilterPage('mahalle'); }}
                          activeOpacity={gecici.filterIlce.length > 0 ? 0.7 : 1}
                        >
                          <Text style={[styles.konumBoxText, gecici.filterMahalle.length > 0 && styles.konumBoxTextAktif, gecici.filterIlce.length === 0 && { color: Colors.outline }]} numberOfLines={1}>
                            {gecici.filterMahalle.length > 0 ? `${gecici.filterMahalle.length} Mahalle Seçildi` : 'Mahalle Seçin'}
                          </Text>
                          {gecici.filterMahalle.length > 0
                            ? <TouchableOpacity onPress={() => setGecici(g => ({ ...g, filterMahalle: [] }))} style={{ paddingLeft: 10, paddingVertical: 4 }}>
                                <Text style={styles.konumBoxSil}>✕ Temizle</Text>
                              </TouchableOpacity>
                            : <Text style={[styles.konumBoxChevron, gecici.filterIlce.length === 0 && { color: Colors.outline }]}>▾</Text>
                          }
                        </TouchableOpacity>
                      </View>
                    </FilterSection>

                    <FilterSection title="Fiyat Aralığı (₺)">
                      <View style={styles.fiyatRow}>
                        <TextInput
                          style={styles.fiyatInput}
                          placeholder="Min"
                          placeholderTextColor={Colors.outlineVariant}
                          value={gecici.fiyatMin}
                          onChangeText={v => setGecici(g => ({ ...g, fiyatMin: formatFiyat(v) }))}
                          keyboardType="numeric"
                        />
                        <Text style={styles.fiyatAyrac}>—</Text>
                        <TextInput
                          style={styles.fiyatInput}
                          placeholder="Max"
                          placeholderTextColor={Colors.outlineVariant}
                          value={gecici.fiyatMax}
                          onChangeText={v => setGecici(g => ({ ...g, fiyatMax: formatFiyat(v) }))}
                          keyboardType="numeric"
                        />
                      </View>
                    </FilterSection>

                    <FilterSection title="Oda Sayısı">
                      <TouchableOpacity
                        style={[styles.konumBox, gecici.odalar.length > 0 && styles.konumBoxAktif]}
                        onPress={() => setFilterPage('oda')}
                      >
                        <Text style={[styles.konumBoxText, gecici.odalar.length > 0 && styles.konumBoxTextAktif]} numberOfLines={1}>
                          {gecici.odalar.length > 0 ? `${gecici.odalar.length} Oda Seçildi` : 'Oda Seçin'}
                        </Text>
                        {gecici.odalar.length > 0
                          ? <TouchableOpacity onPress={() => setGecici(g => ({ ...g, odalar: [] }))} style={{ paddingLeft: 10, paddingVertical: 4 }}>
                              <Text style={styles.konumBoxSil}>✕ Temizle</Text>
                            </TouchableOpacity>
                          : <Text style={styles.konumBoxChevron}>▾</Text>
                        }
                      </TouchableOpacity>
                    </FilterSection>

                    <FilterSection title="Bina Yaşı">
                      <View style={styles.chipRow}>
                        {BINA_YASLARI.map(b => (
                          <TouchableOpacity key={b}
                            style={[styles.chip, gecici.binaYaslari.includes(b) && styles.chipActive, gecici.binaYaslari_haric.includes(b) && styles.chipHaric]}
                            onPress={() => toggleBinaYasi(b)} onLongPress={() => toggleBinaYasiHaric(b)} delayLongPress={500}>
                            <Text style={[styles.chipText, gecici.binaYaslari.includes(b) && styles.chipTextActive, gecici.binaYaslari_haric.includes(b) && styles.chipHaricText]}>{b}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </FilterSection>

                    <FilterSection title="Kat Sayısı">
                      <View style={styles.chipRow}>
                        {KAT_SAYISI_DEGERLERI.map(k => (
                          <TouchableOpacity key={k} style={[styles.chip, gecici.katSayilari.includes(k) && styles.chipActive]}
                            onPress={() => setGecici(g => ({ ...g, katSayilari: g.katSayilari.includes(k) ? g.katSayilari.filter(x => x !== k) : [...g.katSayilari, k] }))}>
                            <Text style={[styles.chipText, gecici.katSayilari.includes(k) && styles.chipTextActive]}>{k}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </FilterSection>

                    <FilterSection title="Bulunduğu Kat">
                      <View style={styles.chipRow}>
                        {BULUNDUGU_KAT_DEGERLERI.map(k => (
                          <TouchableOpacity key={k}
                            style={[styles.chip, gecici.bulunduguKatlar.includes(k) && styles.chipActive, gecici.bulunduguKatlar_haric.includes(k) && styles.chipHaric]}
                            onPress={() => toggleBulunduguKat(k)} onLongPress={() => toggleBulunduguKatHaric(k)} delayLongPress={500}>
                            <Text style={[styles.chipText, gecici.bulunduguKatlar.includes(k) && styles.chipTextActive, gecici.bulunduguKatlar_haric.includes(k) && styles.chipHaricText]}>{k}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </FilterSection>

                    {tumOzellikler.length > 0 && (
                      <FilterSection title="Özellikler">
                        <View style={styles.chipRow}>
                          {tumOzellikler.map(oz => (
                            <TouchableOpacity key={oz.id}
                              style={[styles.chip, gecici.ozellikler.includes(oz.id) && styles.chipActive, gecici.ozellikler_haric.includes(oz.id) && styles.chipHaric]}
                              onPress={() => toggleOzellik(oz.id)} onLongPress={() => toggleOzellikHaric(oz.id)} delayLongPress={500}>
                              <Text style={[styles.chipText, gecici.ozellikler.includes(oz.id) && styles.chipTextActive, gecici.ozellikler_haric.includes(oz.id) && styles.chipHaricText]}>{oz.ad}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </FilterSection>
                    )}

                  </ScrollView>
                </KeyboardAvoidingView>

                <View style={styles.modalFooter}>
                  <TouchableOpacity style={styles.uygulaBtn} onPress={() => onUygula(gecici)}>
                    <Text style={styles.uygulaBtnText}>Uygula</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {/* SAYFA: ODA SEÇİMİ */}
            {filterPage === 'oda' && (
              <>
                <View style={styles.modalHeader}>
                  <TouchableOpacity onPress={() => setFilterPage('main')}>
                    <Text style={styles.modalKapat}>←</Text>
                  </TouchableOpacity>
                  <Text style={styles.modalBaslik}>Oda Seçin</Text>
                  <TouchableOpacity onPress={() => setFilterPage('main')}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: Colors.primary }}>Tamam</Text>
                  </TouchableOpacity>
                </View>
                <FlatList
                  data={ODALAR}
                  keyExtractor={(item) => item}
                  renderItem={({ item: o }) => {
                    const sec = gecici.odalar.includes(o);
                    const expandable = odaIsExpandable(o);
                    const ustuList = expandable ? odaUstuListesi(o) : [];
                    const ustuTumu = expandable && ustuList.length > 1 && ustuList.every(x => gecici.odalar.includes(x));
                    return (
                      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, gap: 6, borderBottomWidth: 1, borderBottomColor: Colors.outlineVariant }}>
                        <TouchableOpacity
                          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, borderRadius: 6, backgroundColor: sec ? Colors.primaryFixed : 'transparent' }}
                          onPress={() => toggleOda(o)}
                        >
                          <View style={[styles.checkbox, sec && styles.checkboxAktif, { marginRight: 10 }]}>
                            {sec && <Text style={styles.checkboxTick}>✓</Text>}
                          </View>
                          <Text style={[styles.modalItemText, sec && { color: Colors.primary, fontWeight: '600' }]}>{o}</Text>
                        </TouchableOpacity>
                        {expandable && ustuList.length > 1 && (
                          <TouchableOpacity
                            onPress={() => toggleOdaUstu(o)}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 6, borderWidth: 1, borderColor: ustuTumu ? Colors.primary : Colors.outlineVariant, backgroundColor: ustuTumu ? Colors.primary : Colors.surfaceContainerHigh }}
                          >
                            <Text style={{ fontSize: 10, color: ustuTumu ? '#fff' : Colors.outline }}>↑</Text>
                            <Text style={{ fontSize: 11, fontWeight: '600', color: ustuTumu ? '#fff' : Colors.outline }}>{o} ve üstü</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  }}
                />
              </>
            )}

            {/* SAYFA: 3 KUTU SEÇİMİ */}
            {(filterPage === 'il' || filterPage === 'ilce' || filterPage === 'mahalle') && (
              <>
                <View style={styles.modalHeader}>
                  <TouchableOpacity onPress={() => setFilterPage('main')}>
                    <Text style={styles.modalKapat}>←</Text>
                  </TouchableOpacity>
                  <Text style={styles.modalBaslik}>Konum Seç</Text>
                  <TouchableOpacity onPress={() => setFilterPage('main')}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: Colors.primary }}>Tamam</Text>
                  </TouchableOpacity>
                </View>
                <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
                  <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingTop: 10 }}>
                    {([
                      { k: 'il' as const, label: 'İl', sayi: gecici.filterIl.length, disabled: false },
                      { k: 'ilce' as const, label: 'İlçe', sayi: gecici.filterIlce.length, disabled: gecici.filterIl.length === 0 },
                      { k: 'mahalle' as const, label: 'Mah.', sayi: gecici.filterMahalle.length, disabled: gecici.filterIlce.length === 0 },
                    ]).map(p => {
                      const aktif = filterPage === p.k;
                      return (
                        <TouchableOpacity key={p.k} disabled={p.disabled} activeOpacity={0.7}
                          onPress={() => { setKonumSearch(''); setFilterPage(p.k); }}
                          style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, opacity: p.disabled ? 0.4 : 1, backgroundColor: aktif ? Colors.primary : Colors.surfaceContainerHigh }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: aktif ? '#fff' : Colors.onSurfaceVariant }}>{p.label}{p.sayi > 0 ? ` (${p.sayi})` : ''}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <TextInput style={styles.modalSearch} placeholder="Ara..." placeholderTextColor={Colors.outlineVariant} value={konumSearch} onChangeText={setKonumSearch} />
                  <SectionList
                    sections={konumSections}
                    keyExtractor={(item, i) => `${filterPage}-${item}-${i}`}
                    keyboardShouldPersistTaps="handled"
                    stickySectionHeadersEnabled
                    renderSectionHeader={({ section }: any) => section.showHeader ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: Colors.primaryFixed }}>
                        <Text style={[styles.listeGrupBaslik, { flex: 1, backgroundColor: 'transparent' }]}>{section.title}</Text>
                        {filterPage === 'mahalle' && section.data.length > 0 && (() => {
                          const hepsi = section.data.every((m: string) => gecici.filterMahalle.includes(m));
                          return (
                            <TouchableOpacity activeOpacity={0.7}
                              onPress={() => setGecici(g => ({
                                ...g,
                                filterMahalle: hepsi
                                  ? g.filterMahalle.filter(x => !section.data.includes(x))
                                  : [...g.filterMahalle, ...section.data.filter((m: string) => !g.filterMahalle.includes(m))],
                              }))}
                              style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, marginRight: 8, backgroundColor: hepsi ? Colors.primary : Colors.surfaceContainerHigh }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: hepsi ? '#fff' : Colors.primary }}>{hepsi ? '✓ Tümü' : 'Tümünü Seç'}</Text>
                            </TouchableOpacity>
                          );
                        })()}
                      </View>
                    ) : null}
                    ListEmptyComponent={<Text style={{ padding: 20, fontSize: 13, color: Colors.outline, textAlign: 'center' }}>Sonuç yok</Text>}
                    renderItem={({ item }) => {
                      const val = item;
                      const secili =
                        filterPage === 'il' ? gecici.filterIl.includes(val) :
                        filterPage === 'ilce' ? gecici.filterIlce.includes(val) :
                        gecici.filterMahalle.includes(val);
                      return (
                        <TouchableOpacity
                          style={[styles.modalItem, secili && { backgroundColor: Colors.primaryFixed }]}
                          onPress={() => {
                            if (filterPage === 'il') {
                              setGecici(g => ({
                                ...g,
                                filterIl: secili ? g.filterIl.filter(x => x !== val) : [...g.filterIl, val],
                                filterIlce: [], filterMahalle: []
                              }));
                            } else if (filterPage === 'ilce') {
                              setGecici(g => ({
                                ...g,
                                filterIlce: secili ? g.filterIlce.filter(x => x !== val) : [...g.filterIlce, val],
                                filterMahalle: []
                              }));
                            } else {
                              setGecici(g => ({
                                ...g,
                                filterMahalle: secili ? g.filterMahalle.filter(x => x !== val) : [...g.filterMahalle, val]
                              }));
                            }
                          }}
                        >
                          <View style={[styles.checkbox, secili && styles.checkboxAktif, { marginRight: 10 }]}>
                            {secili && <Text style={styles.checkboxTick}>✓</Text>}
                          </View>
                          <Text style={[styles.modalItemText, secili && { color: Colors.primary, fontWeight: '600' }, { flex: 1 }]}>{val}</Text>
                        </TouchableOpacity>
                      );
                    }}
                  />
                </KeyboardAvoidingView>
              </>
            )}

          </View>
        </View>
      </Modal>
  );
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.filterSection}>
      <Text style={styles.filterSectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  modalSearchInput: {
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: Radius.lg, paddingHorizontal: Spacing.lg, paddingVertical: 11,
    fontSize: 14, color: Colors.onSurface,
  },
  konumBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg,
    paddingHorizontal: 12, paddingVertical: 10,
  },
  konumBoxAktif: { backgroundColor: Colors.primaryFixed, borderWidth: 1, borderColor: Colors.primary },
  konumBoxDisabled: { opacity: 0.6 },
  konumBoxText: { fontSize: 13, color: Colors.onSurfaceVariant, flex: 1 },
  konumBoxTextAktif: { color: Colors.primary, fontWeight: '600' },
  konumBoxSil: { fontSize: 12, color: Colors.primary, paddingLeft: 4 },
  konumBoxChevron: { fontSize: 16, color: Colors.onSurfaceVariant },
  modalItem: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.xl, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow,
  },
  modalItemText: { fontSize: 15, color: Colors.onSurface },
  listeGrupBaslik: {
    fontSize: 12, fontWeight: '700', color: Colors.primary,
    paddingHorizontal: Spacing.xl, paddingTop: Spacing.md, paddingBottom: 4,
    backgroundColor: Colors.primaryFixed,
  },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalDimmer: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalPanel: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    height: '88%',
  },
  modalHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl, paddingVertical: Spacing.lg,
    borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow,
  },
  modalKapat: { fontSize: 18, color: Colors.onSurface, width: 40 },
  modalBaslik: { fontSize: 17, fontWeight: '700', color: Colors.onSurface },
  modalSifirla: { fontSize: 14, color: Colors.primary, fontWeight: '600', width: 60, textAlign: 'right' },
  modalScroll: { padding: Spacing.xl, gap: Spacing.xl, paddingBottom: 8 },
  modalFooter: { padding: Spacing.xl, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.surfaceContainerLow },
  uygulaBtn: { backgroundColor: Colors.primary, borderRadius: Radius.full, paddingVertical: 16, alignItems: 'center' },
  uygulaBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  filterSection: { gap: Spacing.md },
  filterSectionTitle: { fontSize: 13, fontWeight: '700', color: Colors.onSurface, letterSpacing: 0.5 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: { borderRadius: Radius.full, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: Colors.surfaceContainerLow },
  chipActive: { backgroundColor: Colors.primary },
  chipHaric: { backgroundColor: 'rgba(239,68,68,0.15)', borderWidth: 1, borderColor: '#ef4444' },
  chipText: { fontSize: 13, color: Colors.onSurfaceVariant, fontWeight: '500' },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  chipHaricText: { color: '#fca5a5', fontWeight: '600', textDecorationLine: 'line-through' },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: Colors.outline, alignItems: 'center', justifyContent: 'center' },
  checkboxAktif: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  checkboxTick: { color: '#fff', fontSize: 13, fontWeight: '700' },
  fiyatRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  fiyatInput: {
    flex: 1, backgroundColor: Colors.surfaceContainerLow,
    borderRadius: Radius.lg, paddingHorizontal: Spacing.lg, paddingVertical: 12,
    fontSize: 14, color: Colors.onSurface,
  },
  fiyatAyrac: { fontSize: 16, color: Colors.onSurfaceVariant },
  modalSearch: {
    backgroundColor: Colors.surfaceContainerLow, margin: Spacing.lg, marginTop: 0,
    borderRadius: Radius.lg, paddingHorizontal: Spacing.lg, paddingVertical: 10,
    fontSize: 14, color: Colors.onSurface,
  },
});
