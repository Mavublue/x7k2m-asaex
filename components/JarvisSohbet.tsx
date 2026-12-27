import type { ScrollViewRef, TextInputRef, ViewRef } from '../lib/refTipleri';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View, Text, TextInput, Pressable, ScrollView, StyleSheet, Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Modal, Linking, Animated, Easing, Keyboard, AppState,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { supabase } from '../lib/supabase';
import { notParcala } from '../lib/notIlan';
import { kodAnahtari } from '../lib/kodAnahtar';
import ClaudeTerminal from './ClaudeTerminal';
import { SEBEPLER, ZAMANLAR } from './IptalSebepAlani';
import { iptalSebepKaydetHepsi, type IptalSecim } from './IptalSebepModal';
import R2Image from './R2Image';
import IlanHaritaModal, { eksikIlanlar, HARITA_ALAN, type HaritaIlan, type EksikTur } from './IlanHaritaModal';
type HaritaAc = { baslik: string; yukle: () => Promise<HaritaIlan[]>; canli?: boolean; eksik?: EksikTur };
import { yerelBildirimleriYenile } from '../lib/yerelBildirim';
import { Colors, Radius, Spacing } from '../constants/theme';

// Jarvis: sohbet düzeni — ☰ ile sohbet listesi, ortada mesajlaşma, altta yazma kutusu.
// Komut → Jarvis okur ve ONAY KARTI hazırlar → onaylayınca kaydı BU oturum yapar (RLS).
// Jarvis'in hafızası = aynı sohbetin son 4 mesajı (jarvis_komut_al).
// Web karşılığı: ilan-web/app/panel/jarvis/page.tsx
type Sohbet = { id: string; baslik: string; guncelleme_at: string };
const SECILI_KEY = 'jarvis_secili_sohbet';

// 8188 → "8.2k", 773 → "773"
function tokenYaz(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : String(n);
}

// Abonelik kullanımı (5 saatlik + haftalık, Claude Code ile ORTAK). Jarvis her komutta jarvis_limit'e yazar;
// Jarvis çalışmadıkça güncellenmez → son ölçüm saati. Web karşılığı: page.tsx LimitKutu
function LimitKutu({ yenile }: { yenile: boolean }) {
  const [l, setL] = useState<{ pencere: string; kullanim: number; sifirlanma: string | null; olcum_at: string }[]>([]);
  useEffect(() => {
    supabase.from('jarvis_limit').select('pencere, kullanim, sifirlanma, olcum_at').then(({ data }) => setL(data ?? []));
  }, [yenile]);
  if (!l.length) return null;
  const tr = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600000); // Türkiye sabit UTC+3 (Hermes timeZone'a güvenme)
  const saat = (iso: string) => { const d = tr(iso); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const GUN = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const sifir = (iso: string | null, haftalik: boolean) => !iso ? '' : haftalik
    ? GUN[new Date(new Date(iso).getTime() + 3 * 3600000).getUTCDay()] + ' ' + saat(iso) : saat(iso);
  const olcum = l.reduce((a, x) => (x.olcum_at > a ? x.olcum_at : a), '');
  return (
    <View style={{ marginHorizontal: 10, marginTop: 8, gap: 6 }}>
      {(['five_hour', 'seven_day'] as const).map(p => {
        const x = l.find(y => y.pencere === p);
        if (!x) return null;
        const yuzde = Math.round(Number(x.kullanim) * 100);
        const renk = yuzde >= 90 ? '#f87171' : yuzde >= 70 ? '#fbbf24' : '#22d3ee';
        return (
          <View key={p}>
            <View style={{ flexDirection: 'row' }}>
              <Text style={{ flex: 1, fontSize: 10.5, color: '#9fb3c4' }}>{p === 'five_hour' ? '5 saat' : 'Haftalık'} <Text style={{ color: renk, fontWeight: '700' }}>%{yuzde}</Text></Text>
              <Text style={{ fontSize: 10.5, color: '#9fb3c4' }}>↻ {sifir(x.sifirlanma, p === 'seven_day')}</Text>
            </View>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginTop: 3 }}>
              <View style={{ width: `${Math.min(100, yuzde)}%`, height: '100%', backgroundColor: renk }} />
            </View>
          </View>
        );
      })}
      <Text style={{ fontSize: 10, color: '#9fb3c4', opacity: 0.6 }}>son ölçüm {saat(olcum)}</Text>
    </View>
  );
}

function kisaTarih(iso: string) {
  const d = new Date(iso);
  const bugun = new Date();
  if (d.toDateString() === bugun.toDateString()) return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const dun = new Date(bugun); dun.setDate(bugun.getDate() - 1);
  if (d.toDateString() === dun.toDateString()) return 'Dün';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

function baslikUret(metin: string) {
  const t = metin.replace(/\s+/g, ' ').trim();
  return t.length > 40 ? t.slice(0, 40).trimEnd() + '…' : t;
}

type KartTur = 'not' | 'gorev' | 'ilan_gonder' | 'soru' | 'gorev_guncelle' | 'musteri_durum' | 'ilan_durum'
  | 'ilan_fiyat' | 'link_uzat' | 'musteri_ekle' | 'musteri_istek' | 'hafiza' | 'ilan_goster' | 'gelistirme' | 'bildirim_okundu' | 'kural_kapat' | 'ilan_red' | 'ilan_gizle' | 'satis_kaydet' | 'oneri_kapat' | 'kod_aktar' | 'veri_yaz';
type Kart = {
  id: string; tur: KartTur; musteri_id: string | null;
  veri: any; durum: 'bekliyor' | 'onaylandi' | 'reddedildi'; duzenlendi: boolean;
};
type Komut = {
  id: string; metin: string; durum: 'bekliyor' | 'isleniyor' | 'hazir' | 'hata';
  cevap: string | null; hata: string | null; sure_ms: number | null; created_at: string; adimlar?: string[] | null;
  giris_token: number | null; cikis_token: number | null;
  jarvis_kartlar: Kart[];
};
type IlanMini = { id: string; portfoy_no: string | null; baslik: string | null; fiyat: number | null; oda_sayisi: string | null; ilce: string | null; mahalle: string | null; fotograflar: string[] | null };
const ILAN_ALAN = 'id, portfoy_no, baslik, fiyat, oda_sayisi, ilce, mahalle, fotograflar';
// Jarvis ilanları [ilan:1293] diye yazar (# müşteri etiketiyle karışmasın) → ekranda kapak + başlık
const ILAN_RE = /\[ilan:\s*#?(\d+)\]/g;
const cevapIlanNolari = (t: string | null) => (t ? [...t.matchAll(ILAN_RE)].map(m => m[1]) : []);

const ROZET: Record<KartTur, string> = {
  not: '📝 Not', gorev: '📋 Görev', ilan_gonder: '🏠 İlan gönder', soru: '❓ Soru',
  gorev_guncelle: '📋 Görev', musteri_durum: '👤 Müşteri durumu', ilan_durum: '🏠 İlan durumu',
  ilan_fiyat: '💰 İlan fiyatı', link_uzat: '🔗 Link süresi', musteri_ekle: '👤 Yeni müşteri', musteri_istek: '🎯 Müşteri isteği',
  hafiza: '🧠 Hafıza', ilan_goster: '🏠 Uygun ilanlar', gelistirme: '🛠 Geliştirme notu', veri_yaz: '✍️ Kayıt değişikliği', bildirim_okundu: '🔔 Bildirimler', kural_kapat: '⏸ Kural', ilan_red: '🚫 İstemiyor', ilan_gizle: '🙈 Müşteriden gizle', satis_kaydet: '💰 Satış', oneri_kapat: '🛡 Kartı kapat', kod_aktar: '🛠 Kod Modu',
};
// Kart başlığı = ne yapacağı (fiil). Toplu onay: tek dokunuşla kaydedilen türler (form/soru/ilan listesi hariç)
function kartBaslik(kart: Kart) {
  const v = kart.veri ?? {};
  switch (kart.tur) {
    case 'not': return '📝 Not ekle';
    case 'gorev': return '📋 Görev oluştur';
    case 'gorev_guncelle': return v.islem === 'tamamla' ? '✅ Görevi tamamla' : v.islem === 'sil' ? '🗑 Görevi sil' : '⏰ Görevi ertele';
    case 'musteri_durum': return '👤 Müşteri durumunu değiştir';
    case 'ilan_durum': return '🏠 İlan durumunu değiştir';
    case 'ilan_fiyat': return '💰 İlan fiyatını değiştir';
    case 'link_uzat': return '🔗 Link süresini uzat';
    case 'musteri_ekle': return '👤 Yeni müşteri ekle';
    case 'musteri_istek': return v.islem === 'degistir' ? '🎯 Müşteri isteğini değiştir' : '🎯 Müşteri isteği ekle';
    case 'hafiza': return v.islem === 'sil' ? '🧠 Hafızadan sil' : '🧠 Hafızaya ekle';
    case 'gelistirme': return '🛠 Geliştirme notu al';
    case 'bildirim_okundu': return '🔔 Bildirimleri okundu yap';
    case 'kural_kapat': return '⏸ Nöbetçi kuralını kapat';
    case 'ilan_red': return '🚫 İlanı "istemiyor" olarak işaretle';
    case 'ilan_gizle': return v.gizle ? '🙈 İlanı müşterilerden gizle' : '👁 İlanı müşterilere aç';
    case 'satis_kaydet': return '💰 Satış fiyatını kaydet';
    case 'kod_aktar': return "🛠 Kod Modu'na aktar";
    case 'veri_yaz': return '✍️ Kaydı değiştir';
    case 'oneri_kapat': return `🛡 ${v.kural} kartını kapat`;
    default: return ROZET[kart.tur];
  }
}
const TOPLU_KART: KartTur[] = ['not', 'gorev', 'gorev_guncelle', 'musteri_durum', 'ilan_durum', 'ilan_fiyat', 'link_uzat', 'hafiza', 'gelistirme', 'bildirim_okundu', 'kural_kapat', 'ilan_red', 'ilan_gizle', 'satis_kaydet', 'oneri_kapat'];
// Onayda mevcut form dolu açılan kartlar (kurallar formda: etiket, telefon, istek)
const FORM_KART: KartTur[] = ['ilan_gonder', 'musteri_ekle', 'musteri_istek'];
const GOREV_ISLEM: Record<string, string> = { tamamla: 'Tamamlandı yap', ertele: 'Ertele', sil: 'Sil' };

const fiyatYaz = (f: number | null) => (f == null ? '—' : '₺' + Math.round(f).toLocaleString('tr-TR'));
// veri_yaz önizlemesinde eski/yeni değer yazımı
const yazDeger = (x: any) => (x == null || x === '' ? '(boş)' : typeof x === 'object' ? JSON.stringify(x) : String(x));
function istekYaz(i: any) {
  if (!i) return '';
  const butce = (i.butce_min || i.butce_max) ? `${i.butce_min ? fiyatYaz(i.butce_min) : '—'} – ${i.butce_max ? fiyatYaz(i.butce_max) : '—'}` : null;
  return [i.satilik_kiralik, i.tip, butce, i.tercih_konum ? String(i.tercih_konum).split('|').join(', ') : null,
    i.min_oda ? `min ${i.min_oda}` : null,
    Array.isArray(i.ozellik_adlari) ? (i.ozellik_adlari.length ? `şart: ${i.ozellik_adlari.join(', ')}` : 'özellik şartı yok') : null,
    i.ozellik_haric_adlari?.length ? `istemiyor: ${i.ozellik_haric_adlari.join(', ')}` : null].filter(Boolean).join(' · ');
}
// Nöbetçi listesini yenile: Jarvis kartı onaylanınca (oneri_kapat, müşteri İptal, satış, ilan gizle → kartlar kapanır)
const nobetDinleyiciler = new Set<() => void>();
const nobetYenile = () => { nobetDinleyiciler.forEach(f => f()); };
function tarihYaz(iso: string, saatli: boolean) {
  const d = new Date(iso);
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'short' })
    + (saatli ? ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '');
}

// İlan modu (ilan detayındaki 🤖 Jarvis penceresi): sohbet listesi/rapor yok; her mesajın başına [ilan:NO] eklenir;
// her ilanın kendi sohbeti hatırlanır (AsyncStorage jarvis_ilan_sohbet_<id>). Web karşılığı: panel/jarvis/JarvisSohbet.tsx
export type JarvisIlan = { id: string; portfoy_no: string | null; baslik: string };
const ILAN_ONEK_RE = /^\[ilan:\s*#?(\d+)\]\s*/;

// "Jarvis'e yaz" butonunun eklediği [satış önerisi …] [müşteri: …] bloğunu ekranda derli toplu göstermek için ayrıştırır.
// Jarvis'e giden metin DEĞİŞMEZ; sadece balonda çizim. Biçim tanınmazsa null → düz metin.
const SATIS_RE = /^\[satış önerisi\s+([^\s—;]+)(?:\s+—\s+([^:;]+?):\s*([\s\S]*?))?;\s*neden:\s*([\s\S]*?)\]\s*(?:\[müşteri:\s*\S+\s*([^\]]*)\]\s*)?([\s\S]*)$/;
function satisAyir(t: string) {
  const m = t.match(SATIS_RE);
  if (!m) return null;
  const [, kod, kad, acik, neden, musteri, yazi] = m;
  const n = neden.match(/^([\s\S]*?)\s+ilan #\d+:\s([\s\S]*)$/);
  const gerekce = (n ? n[1] : neden).split('\n').map(s => s.trim()).filter(Boolean);
  return { kod, kad: kad?.trim(), acik: acik?.trim(), ozet: n ? n[2].trim() : '', gerekce, musteri: musteri?.trim(), yazi: yazi.trim() };
}
const SOHBET_ONEK_RE = /^🏠 #\d+ · /; // ilan sohbeti başlığı
function BenMetni({ metin, ilanModu }: { metin: string; ilanModu: boolean }) {
  const [detay, setDetay] = useState(false);
  const m = metin.match(ILAN_ONEK_RE);
  const rest = m ? metin.slice(m[0].length) : metin;
  const etiket = m && !ilanModu ? <Text style={{ opacity: 0.7, fontSize: 12 }}>🏠 #{m[1]} · </Text> : null;
  const s = satisAyir(rest);
  if (!s) return <Text style={{ color: '#eafcff', fontSize: 14 }}>{etiket}{rest}</Text>;
  return (
    <View>
      {etiket ? <Text style={{ color: '#eafcff' }}>{etiket}</Text> : null}
      <View style={{ borderWidth: 1, borderColor: 'rgba(251,191,36,0.35)', backgroundColor: 'rgba(251,191,36,0.07)', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 8 }}>
        <Text style={{ fontSize: 11, letterSpacing: 1, fontWeight: '700', color: '#fbbf24' }}>
          💡 SATIŞ ÖNERİSİ · {s.kod}{s.kad ? ` · ${s.kad}` : ''}
        </Text>
        {s.ozet ? <Text style={{ color: '#eafcff', fontSize: 13, fontWeight: '600', marginTop: 4 }}>{s.ozet}</Text> : null}
        <Pressable onPress={() => setDetay(d => !d)} hitSlop={8} style={{ marginTop: 4 }}>
          <Text style={{ color: '#eafcff', fontSize: 12, opacity: 0.7 }}>{detay ? 'Detay ▴' : 'Detay ▾'}</Text>
        </Pressable>
        {detay && (
          <View style={{ marginTop: 4, gap: 3 }}>
            {s.acik ? <Text style={{ color: '#eafcff', fontSize: 12, opacity: 0.8 }}>{s.acik}</Text> : null}
            {s.gerekce.map((g, i) => <Text key={i} style={{ color: '#eafcff', fontSize: 12, opacity: 0.8 }}>{g}</Text>)}
          </View>
        )}
      </View>
      {s.musteri ? <Text style={{ color: '#eafcff', fontSize: 12, opacity: 0.75, marginBottom: 3 }}>👤 {s.musteri}</Text> : null}
      <Text style={{ color: '#eafcff', fontSize: 14 }}>{s.yazi}</Text>
    </View>
  );
}
// 🏠 İlan seç: İlanlarım sekmesine gidip dönülür (jarvisIlan param). Nöbetçi kartından istendiyse seçim o karta gider.
type SecIlan = { id: string; no: string; baslik: string; foto: string | null };
let ilanSecHedefKart: string | null = null;
const ilanSecDinleyici = new Set<(kartId: string, i: SecIlan) => void>();
function ilanSecAc(kartId: string | null) {
  ilanSecHedefKart = kartId;
  router.navigate({ pathname: '/(tabs)/ilanlar', params: { jarvisSec: String(Date.now()) } } as any);
}
const ILAN_ONERI = ['Kimler baktı, ne kadar baktı?', 'Kimlere gönderdim?', 'Eksik ya da tutarsız bilgisi var mı?', 'Fiyatı benzerlerine göre nasıl?'];

export default function JarvisSohbet({ ilan, kapat }: { ilan?: JarvisIlan; kapat?: () => void } = {}) {
  const ilanModu = !!ilan;
  const ilanNoStr = ilan?.portfoy_no ? String(ilan.portfoy_no).replace(/\D/g, '') : '';
  const seciliKey = ilan ? `jarvis_ilan_sohbet_${ilan.id}` : SECILI_KEY;
  // İlan modunda başka ekrana giderken pencere kapanır (Modal üstte kalmasın)
  const cik = () => { if (ilanModu) kapat?.(); };
  const [komutlar, setKomutlar] = useState<Komut[]>([]);
  // ✍️ veri_yaz kartları: onaydan ÖNCE gerçek etkiyi (kaç satır, eski → yeni) sunucuda hesaplatır; hiçbir şey yazmaz
  const [yazSonuc, setYazSonuc] = useState<Record<string, any>>({});
  useEffect(() => {
    const bek = komutlar.flatMap(k => k.jarvis_kartlar ?? []).filter(x => x.tur === 'veri_yaz' && x.durum === 'bekliyor' && !(x.id in yazSonuc));
    if (!bek.length) return;
    setYazSonuc(p => { const n = { ...p }; for (const x of bek) n[x.id] = { yukleniyor: true }; return n; });
    bek.forEach(async x => {
      const { data, error } = await supabase.rpc('jarvis_yaz_onizle', { p_kart: x.id });
      setYazSonuc(p => ({ ...p, [x.id]: error ? { hata: error.message } : data }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [komutlar]);
  const [musNo, setMusNo] = useState<Record<string, string>>({}); // cevaptaki müşteri #etiket → id
  const [musteriler, setMusteriler] = useState<Record<string, string>>({});
  const [ilanlar, setIlanlar] = useState<Record<string, IlanMini>>({});
  const [ilanNo, setIlanNo] = useState<Record<string, string>>({}); // portföy no → ilan id
  const [ilanPopup, setIlanPopup] = useState<{ id: string; veri: any | null } | null>(null);
  const ilanDonus = useRef<(() => void) | null>(null);
  // 🗺 İlan haritası (Jarvis cevabı / Eksik Veri). Düzelt/ilan açınca gizlenir, ekrana dönünce yeniden açılır ve yeniden okur.
  const [harita, setHarita] = useState<HaritaAc | null>(null);
  const [haritaGizli, setHaritaGizli] = useState(false);
  useFocusEffect(useCallback(() => { setHaritaGizli(false); }, []));
  // Verilen ilanları haritada aç (eksik veri varsa satırda hızlı düzeltme butonları)
  function haritaIdler(baslik: string, ids: string[]) {
    setHaritaGizli(false);
    setHarita({ baslik, yukle: async () => ((await supabase.from('ilanlar').select(HARITA_ALAN).in('id', ids)).data ?? []) as unknown as HaritaIlan[] });
  }
  const [metin, setMetin] = useState('');
  const [gonderiyor, setGonderiyor] = useState(false);
  const [claudeAcik, setClaudeAcik] = useState(false);   // ⌨️ Claude Code (sadece kayıtlı telefon)
  const [kodAcik, setKodAcik] = useState(false);   // 🛠 Kod modu (sadece kayıtlı telefon)
  const [duzenle, setDuzenle] = useState<Record<string, any>>({});
  const [iptalSecim, setIptalSecim] = useState<Record<string, { sebep?: string; zaman?: string; fiyat?: string; kim?: string }>>({}); // ilan_durum İptal kartı: neden iptal
  const [mesgul, setMesgul] = useState<string | null>(null);
  const [yuklendi, setYuklendi] = useState(false);
  const [popup, setPopup] = useState<any | null>(null);
  const [sohbetler, setSohbetler] = useState<Sohbet[]>([]);
  const [secili, setSecili] = useState<string | null>(null); // null = yeni sohbet
  const [hazir, setHazir] = useState(false); // kayıtlı seçili sohbet okundu mu
  const [yanAcik, setYanAcik] = useState(false);
  const [adDegis, setAdDegis] = useState<{ id: string; baslik: string } | null>(null);
  const [hafizaAcik, setHafizaAcik] = useState(false);
  const [acikIsAcik, setAcikIsAcik] = useState(false);
  const [acikIsSayi, setAcikIsSayi] = useState<number | null>(null);
  const { acikIsler, rapor, jarvisIlan } = useLocalSearchParams<{ acikIsler?: string; rapor?: string; jarvisIlan?: string }>();
  // 🏠 İlan seç: İlanlarım (harita, filtreler) seçim modunda açılır; seçilen ilan buraya param ile döner → mesajın başına [ilan:NO]
  const [secIlan, setSecIlan] = useState<SecIlan | null>(null);
  useEffect(() => {
    if (!jarvisIlan || ilanModu) return;
    router.setParams({ jarvisIlan: undefined });
    let v: SecIlan | null = null;
    try { v = JSON.parse(jarvisIlan); } catch {}
    const hedef = ilanSecHedefKart; ilanSecHedefKart = null;
    if (!v?.no) return;
    if (hedef) ilanSecDinleyici.forEach(f => f(hedef, v!)); else setSecIlan(v);
  }, [jarvisIlan]);
  const raporRef = useRef(!!rapor); // ilk açılışta son sohbeti geri yükleme
  useEffect(() => {  // Nöbetçi/satış bildiriminden gelindiyse rapor (ana sayfa) ekranı
    if (!rapor || ilanModu) return;
    raporRef.current = true;
    router.setParams({ rapor: undefined });
    setSecili(null);
  }, [rapor]);
  useEffect(() => {  // bildirimden gelindiyse Açık İşler'i aç
    if (!acikIsler || ilanModu) return;
    router.setParams({ acikIsler: undefined });
    setAcikIsAcik(true);
  }, [acikIsler]);
  useFocusEffect(useCallback(() => {
    supabase.from('musteri_gorevler').select('id', { count: 'exact', head: true }).eq('tamamlandi', false)
      .then(({ count }) => setAcikIsSayi(count ?? 0));
  }, []));
  const [hafiza, setHafiza] = useState<{ id: string; metin: string }[]>([]);
  const [hafizaYeni, setHafizaYeni] = useState('');
  // Geliştirme defteri: Jarvis'in fark ettiği kural çakışması / yapamadığı iş (PC'de Claude Code okur, çözer). Web: page.tsx gelAcik
  const [gelAcik, setGelAcik] = useState(false);
  const [gelListe, setGelListe] = useState<{ id: string; tur: string; metin: string; komut: string | null; durum: string; cozum: string | null; created_at: string }[]>([]);
  const gelYukle = useCallback(async () => {
    const { data } = await supabase.from('jarvis_gelistirme').select('id, tur, metin, komut, durum, cozum, created_at')
      .order('created_at', { ascending: false }).limit(100);
    setGelListe(data ?? []);
  }, []);
  useFocusEffect(useCallback(() => { gelYukle(); }, [gelYukle]));
  const gelSayi = gelListe.filter(g => g.durum === 'acik').length;
  function gelSil(id: string) {
    Alert.alert('Not silinsin mi?', undefined, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => { await supabase.from('jarvis_gelistirme').delete().eq('id', id); gelYukle(); } },
    ]);
  }
  const scrollRef = useRef<ScrollViewRef>(null);
  const [alanH, setAlanH] = useState(0);
  const [alanW, setAlanW] = useState(0);
  const [altta, setAltta] = useState(true);
  const [odak, setOdak] = useState(false);
  const insets = useSafeAreaInsets();
  const kokRef = useRef<ViewRef>(null);
  const [kbPad, setKbPad] = useState(0);
  // Klavye: alttaki boşluk = ekranın altı ile klavyenin üstü arası (tab bar payı ölçümle düşer)
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const ac = Keyboard.addListener('keyboardWillChangeFrame', e => {
      const ust = e.endCoordinates.screenY;
      kokRef.current?.measureInWindow((_x, y, _w, h) => setKbPad(Math.max(0, y + h - ust)));
    });
    const kapa = Keyboard.addListener('keyboardWillHide', () => setKbPad(0));
    const kapa2 = Keyboard.addListener('keyboardDidHide', () => setKbPad(0));
    return () => { ac.remove(); kapa.remove(); kapa2.remove(); };
  }, []);
  // Panel/pencere açılınca ya da ekrana dönünce boşluğu sıfırla
  useEffect(() => { if (yanAcik || hafizaAcik || popup) { Keyboard.dismiss(); setKbPad(0); } }, [yanAcik, hafizaAcik, popup]);
  useFocusEffect(useCallback(() => { setKbPad(0); }, []));

  const sohbetleriYukle = useCallback(async () => {
    if (ilanModu && !ilanNoStr) return []; // portföy numarası yoksa sohbet ilana bağlanamaz
    let q = supabase.from('jarvis_sohbetler').select('id, baslik, guncelleme_at');
    if (ilanModu) q = q.like('baslik', `🏠 #${ilanNoStr} ·%`); // ilan penceresi: sadece bu ilanın sohbetleri
    const { data } = await q.order('guncelleme_at', { ascending: false }).limit(100);
    if (data) setSohbetler(data as Sohbet[]);
    return (data ?? []) as Sohbet[];
  }, [ilanModu, ilanNoStr]);

  // İlk açılış: son seçili sohbet (varsa), yoksa yeni sohbet
  useEffect(() => {
    (async () => {
      const [liste, kayitli] = await Promise.all([
        sohbetleriYukle(),
        AsyncStorage.getItem(seciliKey).catch(() => null),
      ]);
      if (ilanModu) { // ilanın son sohbeti (web/app ortak); arada yeni mesaj yazıldıysa onu bozma
        if (liste.length) setSecili(p => p ?? liste[0].id);
        else if (kayitli) {
          const { data } = await supabase.from('jarvis_sohbetler').select('id').eq('id', kayitli).maybeSingle();
          if (data) setSecili(p => p ?? kayitli);
        }
      } else if (kayitli && liste.some(s => s.id === kayitli) && !raporRef.current) setSecili(kayitli);
      setHazir(true);
    })();
  }, [sohbetleriYukle]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!hazir) return;
    (secili ? AsyncStorage.setItem(seciliKey, secili) : AsyncStorage.removeItem(seciliKey)).catch(() => {});
  }, [secili, hazir, seciliKey]);

  // Jarvis'in hafızası: danışmanın kalıcı tercihleri (her komutta Jarvis'e gider)
  async function hafizaYukle() {
    const { data } = await supabase.from('jarvis_hafiza').select('id, metin').order('created_at');
    setHafiza(data ?? []);
  }
  async function hafizaEkle() {
    const m = hafizaYeni.trim();
    if (!m) return;
    const { error } = await supabase.from('jarvis_hafiza').insert({ metin: m.slice(0, 300) });
    if (error) { Alert.alert('Eklenemedi', error.message); return; }
    setHafizaYeni('');
    hafizaYukle();
  }
  function hafizaSil(id: string) {
    Alert.alert('Hafızadan silinsin mi?', undefined, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => { await supabase.from('jarvis_hafiza').delete().eq('id', id); hafizaYukle(); } },
    ]);
  }

  // Soru kartı seçeneğindeki / karttaki müşterinin kısa detayı (web'deki popup ile aynı veri)
  // ── İlan: kapak + başlık; basınca özet pencere ──
  // Müşteri penceresindeki notta geçen ilan numarası → ilan penceresi (iOS iki Modal'ı üst üste açmaz: müşteri kapanır, ilan kapanınca geri gelir)
  async function notIlanAc(no: string) {
    const { data } = await supabase.from('ilanlar').select('id').eq('portfoy_no', no).maybeSingle();
    if (!data?.id) { Alert.alert('Bulunamadı', `#${no} numaralı ilan yok.`); return; }
    const onceki = popup;
    setPopup(null);
    setTimeout(() => ilanAc(data.id, () => setPopup(onceki)), 350);
  }
  async function ilanAc(id: string, donus?: () => void) {
    Keyboard.dismiss();
    ilanDonus.current = donus ?? null; // ilan penceresi kapanınca geri açılacak pencere (ör. Bakış akışı)
    setIlanPopup({ id, veri: null });
    const { data } = await supabase.from('ilanlar')
      .select('id, portfoy_no, baslik, fiyat, tip, kategori, oda_sayisi, metrekare, bulundugu_kat, kat_sayisi, bina_yasi, banyo_sayisi, konum, ilce, mahalle, aciklama, fotograflar, durum, musteri_gizle, denize_mesafe_m, ilan_ozellikler(ozellikler(ad))')
      .eq('id', id).single();
    setIlanPopup(p => (p && p.id === id ? { ...p, veri: data ?? { hata: true } } : p));
  }
  function ilanSatir(id: string, ek?: ReactNode, sag?: ReactNode) {
    const il = ilanlar[id];
    return (
      <Pressable key={id} onPress={() => ilanAc(id)} style={styles.ilanSatir}>
        {il?.fotograflar?.[0]
          ? <R2Image source={il.fotograflar[0]} style={styles.ilanSatirFoto} resizeMode="cover" size="sm" />
          : <View style={[styles.ilanSatirFoto, styles.ilanBos]}><Text>🏠</Text></View>}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.ilanBaslik} numberOfLines={2}>{il?.baslik ?? '…'}</Text>
          <Text style={[styles.soluk, { fontSize: 12 }]} numberOfLines={1}>
            {il?.fiyat ? <Text style={{ color: J.cyan, fontWeight: '700' }}>{fiyatYaz(il.fiyat)}</Text> : null}{ek ? <> · {ek}</> : null}
          </Text>
        </View>
        {sag}
      </Pressable>
    );
  }
  // "Ad Soyad #472" → tıklanınca müşteri penceresi
  function musteriLinkle(yazi: string, key: string) {
    const p: ReactNode[] = [];
    let son = 0;
    for (const m of yazi.matchAll(/(?:[A-ZÇĞİÖŞÜ][A-Za-zÇĞİÖŞÜçğıöşüâîû'’.]*[ /]+){0,4}#(\d+)/g)) {
      const id = musNo[m[1]];
      if (!id) continue;
      const bas = m.index ?? 0;
      p.push(yazi.slice(son, bas), <Text key={`${key}-${bas}`} onPress={() => musteriAc(id)} style={{ color: J.mavi, fontWeight: '700', textDecorationLine: 'underline' }}>{m[0]}</Text>);
      son = bas + m[0].length;
    }
    p.push(yazi.slice(son));
    return p;
  }
  function cevapGoster(t0: string, hata: boolean) {
    const parca: ReactNode[] = [];
    const ids: string[] = [];
    // Sadece [ilan:X] dizisinden oluşan satırlar yazıda gösterilmez (ilanlar alttaki fotolu şeritte/haritada)
    const t = t0.split('\n').filter(l => !(/\[ilan:/.test(l) && !l.replace(ILAN_RE, '').replace(/[\s,;.·\-–]/g, ''))).join('\n').replace(/\n{3,}/g, '\n\n');
    for (const m of t0.matchAll(ILAN_RE)) { const id = ilanNo[m[1]]; if (id && !ids.includes(id)) ids.push(id); }
    let son = 0;
    for (const m of t.matchAll(ILAN_RE)) {
      const bas = m.index ?? 0;
      parca.push(...musteriLinkle(t.slice(son, bas), `m${bas}`));
      const id = ilanNo[m[1]];
      if (id) {
        if (!ids.includes(id)) ids.push(id);
        parca.push(<Text key={bas} onPress={() => ilanAc(id)} style={{ color: J.mavi, fontWeight: '700', textDecorationLine: 'underline' }}>{ilanlar[id]?.baslik ?? `#${m[1]}`}</Text>);
      } else parca.push(`#${m[1]}`);
      son = bas + m[0].length;
    }
    parca.push(...musteriLinkle(t.slice(son), 'son'));
    return (
      <>
        <Text style={[styles.govde, hata && { color: '#f87171' }]}>{parca}</Text>
        {ids.length >= 2 && (
          <Text style={[styles.rkLink, { marginTop: 8, fontSize: 13 }]} onPress={() => {
            const liste = [...ids];
            setHaritaGizli(false);
            haritaIdler(`🗺 ${liste.length} ilan`, liste);
          }}>🗺 Haritada göster ({ids.length})</Text>
        )}
        {ids.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 10 }}>
            {ids.map(id => {
              const il = ilanlar[id];
              return (
                <Pressable key={id} onPress={() => ilanAc(id)} style={styles.ilanKart}>
                  {il?.fotograflar?.[0]
                    ? <R2Image source={il.fotograflar[0]} style={styles.ilanKartFoto} resizeMode="cover" size="sm" />
                    : <View style={[styles.ilanKartFoto, styles.ilanBos]}><Text>🏠</Text></View>}
                  <Text style={[styles.ilanBaslik, { paddingHorizontal: 8, paddingTop: 6 }]} numberOfLines={2}>{il?.baslik}</Text>
                  <Text style={{ color: J.cyan, fontWeight: '700', fontSize: 12, paddingHorizontal: 8, paddingBottom: 8 }}>{il?.fiyat ? fiyatYaz(il.fiyat) : ''}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </>
    );
  }

  async function musteriAc(id: string) {
    setPopup({ id, _yukleniyor: true });
    const [{ data: m }, { data: rpc }, { data: istekler }] = await Promise.all([
      supabase.from('musteriler').select('id, ad, soyad, etiketler, durum, musteri_tipi, telefon').eq('id', id).maybeSingle(),
      supabase.rpc('get_musteri_detay', { mid: id }),
      supabase.from('musteri_istekler').select('*').eq('musteri_id', id),
    ]);
    if (!m) { setPopup(null); Alert.alert('Müşteri bulunamadı'); return; }
    setPopup({
      ...m,
      notlar: (((rpc as any)?.notlar ?? []) as any[]).slice(0, 5),
      iletisim: (((rpc as any)?.iletisim ?? []) as any[]),
      istekler: (istekler ?? []) as any[],
    });
  }

  const yukle = useCallback(async () => {
    if (!secili) { setKomutlar([]); setYuklendi(true); return; }
    const { data } = await supabase.from('jarvis_komutlar')
      .select('id, metin, durum, cevap, hata, sure_ms, giris_token, cikis_token, created_at, adimlar, jarvis_kartlar(id, tur, musteri_id, veri, durum, duzenlendi)')
      .eq('sohbet_id', secili)
      .order('created_at', { ascending: true }).limit(200);
    setYuklendi(true);
    if (!data) return;
    const liste = data as unknown as Komut[];
    setKomutlar(liste);
    const kartlar = liste.flatMap(k => k.jarvis_kartlar ?? []);
    const mIds = [...new Set(kartlar.map(k => k.musteri_id).filter(Boolean) as string[])];
    const iIds = [...new Set([
      ...kartlar.filter(k => k.tur === 'ilan_gonder').flatMap(k => k.veri?.ilan_ids ?? []),
      ...kartlar.filter(k => k.tur === 'ilan_goster').flatMap(k => (k.veri?.eksik ?? []).map((e: any) => e.id)),
      ...kartlar.filter(k => k.tur === 'ilan_durum' || k.tur === 'ilan_fiyat' || k.tur === 'ilan_red' || k.tur === 'ilan_gizle' || k.tur === 'satis_kaydet').map(k => k.veri?.ilan_id),
    ].filter(Boolean))] as string[];
    const nolar = [...new Set(liste.flatMap(k => cevapIlanNolari(k.cevap)))];
    if (mIds.length) {
      const { data: m } = await supabase.from('musteriler').select('id, ad, soyad').in('id', mIds);
      if (m) setMusteriler(p => ({ ...p, ...Object.fromEntries(m.map(x => [x.id, [x.ad, x.soyad].filter(Boolean).join(' ')])) }));
    }
    const etiketler = [...new Set(liste.flatMap(k => [...(k.cevap ?? '').replace(ILAN_RE, '').matchAll(/#(\d+)/g)].map(m => m[1])))];
    if (etiketler.length) {
      const { data: me } = await supabase.from('musteriler').select('id, etiketler').in('etiketler', etiketler);
      if (me) setMusNo(p => ({ ...p, ...Object.fromEntries(me.map(x => [String(x.etiketler), x.id])) }));
    }
    const ilanEkle = (il: IlanMini[] | null) => {
      if (!il?.length) return;
      setIlanlar(p => ({ ...p, ...Object.fromEntries(il.map(x => [x.id, x])) }));
      setIlanNo(p => ({ ...p, ...Object.fromEntries(il.filter(x => x.portfoy_no).map(x => [String(x.portfoy_no), x.id])) }));
    };
    if (iIds.length) ilanEkle((await supabase.from('ilanlar').select(ILAN_ALAN).in('id', iIds)).data as IlanMini[] | null);
    if (nolar.length) ilanEkle((await supabase.from('ilanlar').select(ILAN_ALAN).in('portfoy_no', nolar)).data as IlanMini[] | null);
  }, [secili]);

  useFocusEffect(useCallback(() => {
    if (!hazir) return;
    yukle();
    sohbetleriYukle();
  }, [hazir, yukle, sohbetleriYukle]));

  // Anlık: web'den gelen mesaj, cevap ve sohbetler (açık sohbet değişmez, yazılan metne dokunmaz)
  const tazeleRef = useRef<() => void>(() => {});
  useEffect(() => { tazeleRef.current = () => { if (hazir) { yukle(); sohbetleriYukle(); } }; }, [hazir, yukle, sohbetleriYukle]);
  useFocusEffect(useCallback(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    let kanal: ReturnType<typeof supabase.channel> | null = null;
    const tazele = () => { clearTimeout(t); t = setTimeout(() => tazeleRef.current(), 300); }; // art arda gelen değişiklikler tek yenileme
    const kanalKapat = () => { if (kanal) { supabase.removeChannel(kanal); kanal = null; } };
    const kanalAc = () => {
      kanalKapat();
      kanal = supabase.channel(`jarvis-sohbet-${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'jarvis_komutlar' }, tazele)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'jarvis_sohbetler' }, tazele)
        .subscribe();
    };
    kanalAc();
    // Arka planda bağlantı düşer: ön plana gelince oturum tazelenir, kanal yeniden açılır
    let kapandi = false;
    const sub = AppState.addEventListener('change', async (durum) => {
      if (durum !== 'active') return;
      await supabase.auth.getSession();
      if (kapandi) return;
      kanalAc();
      tazele();
    });
    return () => { kapandi = true; clearTimeout(t); sub.remove(); kanalKapat(); };
  }, []));

  // Yeni mesaj / cevap gelince alta kay
  const imza = komutlar.map(k => k.id + k.durum).join('|');
  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(t);
  }, [imza]);

  const calisiyor = komutlar.some(k => k.durum === 'bekliyor' || k.durum === 'isleniyor');
  useEffect(() => {
    if (!calisiyor) return;
    const t = setInterval(yukle, 1500);
    return () => clearInterval(t);
  }, [calisiyor, yukle]);

  // ■ Durdur: çalışan + sırada bekleyen komutlar; yapılmış kayıtlar kalır, Jarvis cevabında söyler
  const [durduruluyor, setDurduruluyor] = useState(false);
  useEffect(() => { if (!calisiyor) setDurduruluyor(false); }, [calisiyor]);
  async function durdur() {
    setDurduruluyor(true);
    for (const k of komutlar.filter(x => x.durum === 'bekliyor' || x.durum === 'isleniyor').reverse()) {
      const { error } = await supabase.rpc('jarvis_durdur', { p_id: k.id });
      if (error) { setDurduruluyor(false); Alert.alert('Durdurulamadı', error.message); return; }
    }
    await yukle();
  }

  async function komutGonder(yazi: string) {
    let t = yazi.trim();
    if (!t || gonderiyor) return;
    // İlan modu: Jarvis hangi ilandan bahsedildiğini bilsin
    const ilanOnek = ILAN_ONEK_RE.test(t) ? ''
      : ilanModu && ilanNoStr ? `[ilan:${ilanNoStr}] ` : !ilanModu && secIlan ? `[ilan:${secIlan.no}] ` : '';
    const sohbetBaslik = ilanModu && ilanNoStr ? `🏠 #${ilanNoStr} · ${baslikUret(t)}` : secIlan ? `🏠 #${secIlan.no} · ${baslikUret(t)}` : baslikUret(t);
    t = ilanOnek + t;
    setGonderiyor(true);
    try {
      let sid = secili;
      if (!sid) {
        const { data: s, error: e1 } = await supabase.from('jarvis_sohbetler').insert({ baslik: sohbetBaslik }).select('id').single();
        if (e1 || !s) { Alert.alert('Sohbet açılamadı', e1?.message ?? ''); return; }
        sid = s.id as string;
      }
      const { error } = await supabase.from('jarvis_komutlar').insert({ metin: t, sohbet_id: sid });
      if (error) { Alert.alert('Gönderilemedi', error.message); return; }
      setMetin('');
      setSecIlan(null);
      if (sid !== secili) setSecili(sid); else await yukle();
      sohbetleriYukle();
    } finally {
      setGonderiyor(false);
    }
  }

  function yeniSohbet() {
    setSecili(null);
    setYanAcik(false);
    setMetin('');
  }

  function sohbetIslem(s: Sohbet) {
    Alert.alert(s.baslik, undefined, [
      { text: 'Yeniden adlandır', onPress: () => setAdDegis({ id: s.id, baslik: ilanModu ? s.baslik.replace(SOHBET_ONEK_RE, '') : s.baslik }) },
      {
        text: 'Sil', style: 'destructive', onPress: () => Alert.alert('Sohbet silinsin mi?', s.baslik, [
          { text: 'Vazgeç', style: 'cancel' },
          {
            text: 'Sil', style: 'destructive', onPress: async () => {
              const { error } = await supabase.from('jarvis_sohbetler').delete().eq('id', s.id);
              if (error) { Alert.alert('Silinemedi', error.message); return; }
              if (secili === s.id) setSecili(null);
              sohbetleriYukle();
            },
          },
        ]),
      },
      { text: 'Vazgeç', style: 'cancel' },
    ]);
  }

  async function adKaydet() {
    if (!adDegis) return;
    let b = adDegis.baslik.trim();
    // İlan sohbeti "🏠 #NO ·" önekiyle bulunur; ad değişince önek korunur
    const onek = sohbetler.find(s => s.id === adDegis.id)?.baslik.match(SOHBET_ONEK_RE)?.[0];
    if (b && onek && !SOHBET_ONEK_RE.test(b)) b = onek + b;
    if (b) await supabase.from('jarvis_sohbetler').update({ baslik: b.slice(0, 120) }).eq('id', adDegis.id);
    setAdDegis(null);
    sohbetleriYukle();
  }

  async function kartKarar(kart: Kart, durum: 'onaylandi' | 'reddedildi', duzenlendi = false) {
    await supabase.from('jarvis_kartlar').update({ durum, duzenlendi, karar_at: new Date().toISOString() }).eq('id', kart.id);
    if (durum === 'onaylandi') nobetYenile(); // onay Nöbetçi kartlarını kapatmış olabilir (oneri_kapat / DB tetikleyicileri)
  }

  async function onayla(kart: Kart) {
    if (FORM_KART.includes(kart.tur)) cik();
    if (kart.tur === 'ilan_gonder') {
      // Mevcut paylaş penceresi kartın ilanları + müşterisiyle açılır; link oluşunca kart onaylanır
      router.navigate({ pathname: '/(tabs)/ilanlar', params: { jarvisKart: kart.id } });
      return;
    }
    if (kart.tur === 'musteri_ekle') {
      // Yeni müşteri formu dolu açılır; kaydedilince kart onaylanır
      router.push({ pathname: '/musteri/ekle', params: { jarvisKart: kart.id } } as any);
      return;
    }
    if (kart.tur === 'musteri_istek') {
      router.push({ pathname: '/musteri/[id]', params: { id: kart.musteri_id!, jarvisKart: kart.id } } as any);
      return;
    }
    setMesgul(kart.id);
    try {
      const d = duzenle[kart.id];
      if (kart.tur === 'not') {
        const icerik = (d?.metin ?? kart.veri.metin ?? '').trim();
        if (!icerik || !kart.musteri_id) return;
        const { error } = await supabase.from('musteri_notlar').insert({ musteri_id: kart.musteri_id, icerik, tarih: new Date().toISOString() });
        if (error) { Alert.alert('Not eklenemedi', error.message); return; }
      } else if (kart.tur === 'gorev') {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const baslik = (d?.baslik ?? kart.veri.baslik ?? '').trim();
        if (!baslik) return;
        const { error } = await supabase.from('musteri_gorevler').insert({
          baslik, hedef_tarih: d?.hedef_tarih ?? kart.veri.hedef_tarih, user_id: session.user.id, tamamlandi: false, kaynak: 'jarvis',
          ...(kart.musteri_id ? { musteri_id: kart.musteri_id } : {}),
        });
        if (error) { Alert.alert('Görev eklenemedi', error.message); return; }
        yerelBildirimleriYenile();
      } else {
        const hata = await tekDokunus(kart);
        if (hata) { Alert.alert('Yapılamadı', hata); return; }
        if (kart.tur === 'gorev_guncelle') yerelBildirimleriYenile();
      }
      await kartKarar(kart, 'onaylandi', !!d);
      setDuzenle(p => { const n = { ...p }; delete n[kart.id]; return n; });
      await yukle();
    } finally {
      setMesgul(null);
    }
  }

  // ✅ Hepsini onayla: sırayla tek tek onay (düzenlenmiş metinler dahil). Web: page.tsx hepsiniOnayla
  const [toplu, setToplu] = useState<string | null>(null);
  async function hepsiniOnayla(komutId: string, kartlar: Kart[]) {
    setToplu(komutId);
    try {
      for (const k of kartlar) await onayla(k);
    } finally {
      setToplu(null);
    }
  }

  // A grubu: tek dokunuşla kayıt (kurallar DB tetikleyicilerinde: pasif→gizle, fiyat düştü bildirimi, tamamlanma tarihi)
  async function tekDokunus(kart: Kart): Promise<string | null> {
    const v = kart.veri;
    if (kart.tur === 'gorev_guncelle') {
      const q = supabase.from('musteri_gorevler');
      const { error } = v.islem === 'sil' ? await q.delete().eq('id', v.gorev_id)
        : v.islem === 'tamamla' ? await q.update({ tamamlandi: true }).eq('id', v.gorev_id)
        : await q.update({ hedef_tarih: v.hedef_tarih }).eq('id', v.gorev_id);
      return error?.message ?? null;
    }
    if (kart.tur === 'musteri_durum') {
      const { error } = await supabase.from('musteriler').update({ durum: v.durum }).eq('id', kart.musteri_id!);
      return error?.message ?? null;
    }
    if (kart.tur === 'ilan_durum' || kart.tur === 'ilan_fiyat') {
      const alan = kart.tur === 'ilan_durum' ? { durum: v.durum } : { fiyat: v.fiyat };
      let iptal: IptalSecim | null = null;
      if (kart.tur === 'ilan_durum' && v.durum === 'İptal') {
        const c = iptalSecim[kart.id];
        const sebep = c?.sebep ?? v.iptal_sebep;
        if (!sebep) return 'önce neden iptal edildiğini seç (Satıldı / Satıştan kaldırıldı / Bilmiyorum)';
        const fiyatTxt = c?.fiyat ?? (v.iptal_fiyat ? String(v.iptal_fiyat) : '');
        iptal = { sebep, zaman: c?.zaman ?? v.iptal_zaman ?? null, fiyat: fiyatTxt ? parseFloat(fiyatTxt.replace(/\./g, '')) : null, kim: (c?.kim ?? v.iptal_kim ?? '').trim() };
      }
      const { error } = await supabase.from('ilanlar').update(alan).eq('id', v.ilan_id);
      if (!error && iptal) await iptalSebepKaydetHepsi({ [v.ilan_id]: iptal });
      return error?.message ?? null;
    }
    if (kart.tur === 'ilan_gizle') {
      if (!v.gizle) { // ilan formundaki kural: müşteriye görünür ilanda müşteri konumu şart
        const { data: il } = await supabase.from('ilanlar').select('musteri_lat, musteri_lng').eq('id', v.ilan_id).single();
        if (!il?.musteri_lat || !il?.musteri_lng) return 'ilanda müşteri konumu yok; ilan formundan ekleyip aç';
      }
      const { error } = await supabase.from('ilanlar').update({ musteri_gizle: !!v.gizle }).eq('id', v.ilan_id);
      return error?.message ?? null;
    }
    if (kart.tur === 'link_uzat') {
      // Müşteri detayındaki "Süreyi Uzat" ile aynı: token + o token'ın paketleri
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return 'oturum yok';
      const yeniIso = new Date(Date.now() + Number(v.sure_saat) * 3600 * 1000).toISOString();
      const { data: tk } = await supabase.from('musteri_tokenler').select('token')
        .eq('user_id', session.user.id).eq('musteri_id', kart.musteri_id!).maybeSingle();
      if (!tk) return 'müşterinin linki yok';
      const { error } = await supabase.from('musteri_tokenler').update({ expires_at: yeniIso })
        .eq('user_id', session.user.id).eq('musteri_id', kart.musteri_id!);
      if (error) return error.message;
      await supabase.from('paylasim_paketleri').update({ expires_at: yeniIso })
        .eq('emlakci_id', session.user.id).eq('musteri_token', tk.token);
      return null;
    }
    if (kart.tur === 'hafiza') {
      const { error } = v.islem === 'sil'
        ? await supabase.from('jarvis_hafiza').delete().eq('id', v.hafiza_id)
        : await supabase.from('jarvis_hafiza').insert({ metin: String(v.metin).slice(0, 300) });
      return error?.message ?? null;
    }
    if (kart.tur === 'ilan_red') {
      // Fiyat + emsal o anki haliyle sunucuda yazılır; K16 bu fiyatın altına inince hatırlatır
      const { error } = await supabase.rpc('ilan_red_kaydet', { p_musteri: kart.musteri_id, p_ilan: v.ilan_id, p_sebep: v.sebep ?? '' });
      return error?.message ?? null;
    }
    if (kart.tur === 'oneri_kapat') {
      // Aynı müşterinin cevapla gereksizleşen Nöbetçi kartı (istatistikte "atlandı" sayılmaz)
      const { error } = await supabase.rpc('satis_oneri_karar', { p_id: v.oneri_id, p_durum: 'kapandi' });
      return error?.message ?? null;
    }
    if (kart.tur === 'satis_kaydet') {
      // Satış kaydı (pazarlık payı / emsal satış için). İlan fiyatı o anki haliyle sunucuda yazılır.
      const { error } = await supabase.rpc('ilan_satis_kaydet', { p_ilan: v.ilan_id, p_musteri: kart.musteri_id, p_fiyat: v.fiyat, p_aciklama: '' });
      return error?.message ?? null;
    }
    if (kart.tur === 'veri_yaz') {
      // Önizlemedeki satır sayısı sunucuya onay olarak gider; arada sayı değişirse sunucu reddeder
      const s = yazSonuc[kart.id];
      if (!s || s.yukleniyor) return 'Etki hesaplanıyor, bir saniye bekle';
      if (s.hata) return s.hata;
      if (s.adet > 10) {
        const ok = await new Promise<boolean>(r => Alert.alert('Çok satır', `${s.adet} satır değişecek. Emin misin?`, [{ text: 'Vazgeç', style: 'cancel', onPress: () => r(false) }, { text: `Evet, ${s.adet} satır`, onPress: () => r(true) }]));
        if (!ok) return 'Vazgeçildi';
      }
      const { error } = await supabase.rpc('jarvis_yaz_uygula', { p_kart: kart.id, p_onay_adet: s.adet });
      return error?.message ?? null;
    }
    if (kart.tur === 'kod_aktar') {
      // Haiku Jarvis'in çözemediği iş → Kod Modu'na (Sonnet, VPS) özetle aktar; planı yazıp onay bekler
      const a = await kodAnahtari();
      const { error } = await supabase.rpc('kod_istek_ekle', { p_anahtar: a, p_metin: `[Haiku Jarvis'ten aktarıldı] ${String(v.ozet)}`.slice(0, 7800), p_yeni_konu: true });
      if (error) return error.message;
      setKodAcik(true);
      return null;
    }
    if (kart.tur === 'kural_kapat') {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return 'oturum yok';
      const { error } = await supabase.from('nobet_kural_ayar').upsert({ user_id: session.user.id, kod: v.kod, aktif: false, updated_at: new Date().toISOString() }, { onConflict: 'user_id,kod' });
      return error?.message ?? null;
    }
    if (kart.tur === 'bildirim_okundu') {
      // Müşterinin tüm okunmamış bildirimleri (filtreyle; büyük id listesi kullanma)
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || !kart.musteri_id) return 'oturum yok';
      const { error } = await supabase.from('bildirimler').update({ okundu_at: new Date().toISOString() })
        .eq('user_id', session.user.id).eq('musteri_id', kart.musteri_id).is('okundu_at', null).is('silindi_at', null);
      return error?.message ?? null;
    }
    if (kart.tur === 'gelistirme') {
      const { error } = await supabase.from('jarvis_gelistirme').insert({
        tur: ['cakisma', 'kural'].includes(v.tur) ? v.tur : 'eksik', metin: String(v.metin).slice(0, 1000), komut: v.komut ? String(v.komut).slice(0, 1000) : null,
      });
      if (!error) gelYukle();
      return error?.message ?? null;
    }
    return 'bilinmeyen kart';
  }

  async function reddet(kart: Kart) {
    setMesgul(kart.id);
    await kartKarar(kart, 'reddedildi');
    await yukle();
    setMesgul(null);
  }

  const [secEk, setSecEk] = useState<{ kart: string; i: number; yazi: string } | null>(null); // soru seçeneğinin ek bilgi kutusu (s.ek)
  const ekliKomut = (komut: string, yazi: string) => komut + (yazi.trim() ? ` Ek bilgi: ${yazi.trim().slice(0, 500)}` : ' (başka ayrıntı yok)');
  async function secenekSec(kart: Kart, komut: string) {
    setMesgul(kart.id);
    await kartKarar(kart, 'onaylandi');
    await komutGonder(komut);
    setMesgul(null);
  }

  function kartGovde(kart: Kart) {
    const d = duzenle[kart.id];
    if (kart.tur === 'not') {
      return d ? (
        <TextInput value={d.metin} onChangeText={t => setDuzenle(p => ({ ...p, [kart.id]: { metin: t } }))}
          multiline style={styles.input} placeholderTextColor={Colors.outline} />
      ) : <Text style={styles.govde}>“{kart.veri.metin}”</Text>;
    }
    if (kart.tur === 'gorev') {
      if (d) {
        return (
          <View style={{ gap: 6 }}>
            <TextInput value={d.baslik} onChangeText={t => setDuzenle(p => ({ ...p, [kart.id]: { ...d, baslik: t } }))} style={styles.input} />
            <DateTimePicker value={new Date(d.hedef_tarih)} mode="datetime" locale="tr-TR" themeVariant="dark"
              onChange={(_, t) => { if (t) setDuzenle(p => ({ ...p, [kart.id]: { ...d, hedef_tarih: t.toISOString() } })); }} />
          </View>
        );
      }
      return (
        <View>
          <Text style={[styles.govde, { fontWeight: '700' }]}>{kart.veri.baslik}</Text>
          <Text style={styles.soluk}>🗓 {tarihYaz(kart.veri.hedef_tarih, !!kart.veri.saatli)}</Text>
        </View>
      );
    }
    if (kart.tur === 'gorev_guncelle') {
      return (
        <View>
          <Text style={[styles.govde, { fontWeight: '700' }]}>{kart.veri.baslik}</Text>
          <Text style={styles.soluk}>
            {GOREV_ISLEM[kart.veri.islem]}
            {kart.veri.eski_tarih ? ` · şu an ${tarihYaz(kart.veri.eski_tarih, true)}` : ''}
            {kart.veri.islem === 'ertele' ? ` → ${tarihYaz(kart.veri.hedef_tarih, !!kart.veri.saatli)}` : ''}
          </Text>
        </View>
      );
    }
    if (kart.tur === 'musteri_durum') {
      return <Text style={styles.govde}>{kart.veri.eski_durum ?? '—'} → <Text style={{ fontWeight: '700' }}>{kart.veri.durum}</Text></Text>;
    }
    if (kart.tur === 'ilan_durum' || kart.tur === 'ilan_fiyat') {
      const v = kart.veri;
      return (
        <View>
          {ilanlar[v.ilan_id] ? ilanSatir(v.ilan_id) : <Text style={styles.soluk}>{v.baslik} · {v.oda ?? ''} · {v.yer}</Text>}
          <Text style={[styles.govde, { marginTop: 4 }]}>
            {kart.tur === 'ilan_durum' ? `${v.eski_durum ?? '—'} → ` : `${fiyatYaz(v.eski_fiyat)} → `}
            <Text style={{ fontWeight: '700' }}>{kart.tur === 'ilan_durum' ? v.durum : fiyatYaz(v.fiyat)}</Text>
          </Text>
          {kart.tur === 'ilan_durum' && v.durum === 'İptal' && (() => {
            const c = iptalSecim[kart.id] ?? {};
            const sebep = c.sebep ?? v.iptal_sebep;
            const zaman = c.zaman ?? v.iptal_zaman;
            const fiyat = c.fiyat ?? (v.iptal_fiyat ? fiyatYaz(v.iptal_fiyat).replace(/[^\d.]/g, '') : '');
            const kim = c.kim ?? v.iptal_kim ?? '';
            const set = (patch: any) => setIptalSecim(p => ({ ...p, [kart.id]: { ...(p[kart.id] ?? {}), ...patch } }));
            const chip = (k: string, l: string, aktif: boolean, onPress: () => void) => (
              <Pressable key={k} onPress={onPress} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: aktif ? '#E53935' : Colors.outline, backgroundColor: aktif ? 'rgba(229,57,53,0.2)' : 'transparent' }}>
                <Text style={{ fontSize: 12, color: Colors.onSurface }}>{l}</Text>
              </Pressable>
            );
            return (
              <View style={{ marginTop: 8 }}>
                <Text style={[styles.soluk, { fontSize: 12, marginBottom: 4 }]}>Neden iptal? 🔒</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {SEBEPLER.map(([k, l]) => chip(k, l, sebep === k, () => set({ sebep: k })))}
                </View>
                {sebep === 'satildi' && (
                  <>
                    <Text style={[styles.soluk, { fontSize: 12, marginTop: 8, marginBottom: 4 }]}>Ne zaman satıldı? (yaklaşık)</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {ZAMANLAR.map(([k, l]) => chip(k, l, zaman === k, () => set({ zaman: zaman === k ? '' : k })))}
                    </View>
                    <TextInput value={fiyat} keyboardType="numeric" placeholder="Gerçek satış fiyatı (opsiyonel) örn. 6.350.000" placeholderTextColor="#4d6a80"
                      onChangeText={t => set({ fiyat: t.replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.') })}
                      style={{ marginTop: 8, borderWidth: 1, borderColor: Colors.outline, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: Colors.onSurface }} />
                  </>
                )}
                {!!sebep && (
                  <TextInput value={kim} maxLength={300} placeholder="Kim sattı / not (opsiyonel) örn. Tuğçe sattı" placeholderTextColor="#4d6a80"
                    onChangeText={t => set({ kim: t })}
                    style={{ marginTop: 8, borderWidth: 1, borderColor: Colors.outline, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: Colors.onSurface }} />
                )}
              </View>
            );
          })()}
        </View>
      );
    }
    if (kart.tur === 'ilan_gizle') {
      const v = kart.veri;
      return (
        <View>
          {ilanlar[v.ilan_id] ? ilanSatir(v.ilan_id) : <Text style={styles.soluk}>{v.baslik} · {v.oda ?? ''} · {v.yer}</Text>}
          <Text style={[styles.govde, { marginTop: 4 }]}>
            {v.gizle ? <>İlan <Text style={{ fontWeight: '700' }}>Aktif</Text> kalır, müşteriler göremez (linklerde çıkmaz).</>
              : <>İlan müşterilere <Text style={{ fontWeight: '700' }}>tekrar görünür</Text> olur.</>}
          </Text>
          {!!v.ilgilenenler?.length && (
            <Text style={[styles.govde, { marginTop: 6, fontSize: 13 }]}>
              <Text style={styles.soluk}>Bu evle ilgilenen başka müşteriler (yedek alıcı): </Text>
              {v.ilgilenenler.map((m: any, i: number) => (
                <Text key={m.id}>{i > 0 ? ', ' : ''}<Text onPress={() => musteriAc(m.id)} style={{ color: '#38bdf8' }}>{m.ad}</Text>
                  <Text style={styles.soluk}>{` (${m.n} kez${m.dk ? `, ${m.dk} dk` : ''})`}</Text></Text>
              ))}
            </Text>
          )}
        </View>
      );
    }
    if (kart.tur === 'link_uzat') {
      const s = Number(kart.veri.sure_saat);
      return (
        <Text style={styles.govde}>
          {s % 24 === 0 ? `${s / 24} gün` : `${s} saat`} uzat
          {kart.veri.eski_bitis ? <Text style={styles.soluk}>{` · şu an bitiş ${tarihYaz(kart.veri.eski_bitis, true)}`}</Text> : null}
        </Text>
      );
    }
    if (kart.tur === 'musteri_ekle') {
      const v = kart.veri;
      return (
        <View>
          <Text style={[styles.govde, { fontWeight: '700' }]}>{[v.ad, v.soyad].filter(Boolean).join(' ')}{v.telefon ? <Text style={styles.soluk}>{` · ${v.telefon}`}</Text> : null}</Text>
          {!!v.istek && <Text style={styles.soluk}>🎯 {istekYaz(v.istek)}</Text>}
          {!!v.not && <Text style={styles.soluk}>📝 {v.not}</Text>}
          {v.benzer?.length > 0 && <Text style={{ color: '#f59e0b', fontSize: 12, marginTop: 4 }}>⚠️ Benzer isim var: {v.benzer.join(', ')}</Text>}
        </View>
      );
    }
    if (kart.tur === 'hafiza') {
      return (
        <Text style={styles.govde}>
          {kart.veri.islem === 'sil' ? 'Unut: ' : 'Hatırla: '}<Text style={{ fontWeight: '700' }}>“{kart.veri.metin}”</Text>
        </Text>
      );
    }
    if (kart.tur === 'oneri_kapat') {
      const v = kart.veri;
      return (
        <View>
          <Text style={styles.govde}><Text style={{ fontWeight: '700' }}>{v.kural}</Text>{` · ${v.baslik}`}{v.tarih ? <Text style={styles.soluk}>{` · ${tarihYaz(v.tarih, false)}`}</Text> : null}</Text>
          <Text style={[styles.soluk, { fontSize: 12, marginTop: 3 }]}>Bu cevapla gereksiz kaldı; Nöbetçi listesinden kalkar.</Text>
        </View>
      );
    }
    if (kart.tur === 'satis_kaydet') {
      const v = kart.veri;
      return (
        <View>
          {ilanlar[v.ilan_id] ? ilanSatir(v.ilan_id) : <Text style={styles.soluk}>#{v.portfoy_no} · {v.baslik} · {v.oda ?? ''} · {v.yer}</Text>}
          <Text style={[styles.govde, { marginTop: 4 }]}>
            <Text style={styles.soluk}>{v.ilan_fiyati != null ? fiyatYaz(v.ilan_fiyati) : '—'}</Text>{' → '}<Text style={{ fontWeight: '700' }}>{fiyatYaz(v.fiyat)}</Text>
            <Text style={styles.soluk}>{v.pazarlik != null ? ` · %${String(v.pazarlik).replace('.', ',')} pazarlık` : ''}</Text>
          </Text>
          {v.onceki_fiyat != null && <Text style={[styles.soluk, { fontSize: 12, marginTop: 2 }]}>{`Zaten kayıtlı (${fiyatYaz(v.onceki_fiyat)}) → güncellenir.`}</Text>}
          <Text style={[styles.soluk, { fontSize: 12, marginTop: 3 }]}>Sadece sende kalır; Jarvis pazarlık payı ve emsal satış için kullanır.</Text>
        </View>
      );
    }
    if (kart.tur === 'ilan_red') {
      const v = kart.veri;
      return (
        <View>
          {ilanlar[v.ilan_id] ? ilanSatir(v.ilan_id) : <Text style={styles.soluk}>#{v.portfoy_no} · {v.baslik} · {v.oda ?? ''} · {v.yer}</Text>}
          <Text style={[styles.govde, { marginTop: 4 }]}>Sebep: <Text style={{ fontWeight: '700' }}>{v.sebep || 'yazılmadı'}</Text></Text>
          {!!v.onceki_tarih && <Text style={[styles.soluk, { fontSize: 12, marginTop: 2 }]}>
            {`Zaten kayıtlı (${tarihYaz(v.onceki_tarih, false)}${v.onceki_fiyat != null ? `, ${fiyatYaz(v.onceki_fiyat)}` : ''}${v.onceki_sebep ? `: “${v.onceki_sebep}”` : ''}) → bugünkü fiyatla yenilenir.`}
          </Text>}
          <Text style={[styles.soluk, { fontSize: 12, marginTop: 3 }]}>
            {`Bu ilan ona önerilmez. Fiyatı ${v.fiyat != null ? fiyatYaz(v.fiyat) : 'bugünkü fiyatın'} altına inerse ya da benzerlerinin en ucuzu olursa Nöbetçi (K16) hatırlatır.`}
          </Text>
        </View>
      );
    }
    if (kart.tur === 'veri_yaz') {
      const s = yazSonuc[kart.id];
      const cok = s && s.adet > 1;
      return (
        <View>
          <Text style={[styles.govde, { fontWeight: '700' }]}>{kart.veri.ozet}</Text>
          {kart.durum === 'bekliyor' && (!s || s.yukleniyor) && <Text style={[styles.soluk, { fontSize: 12, marginTop: 4 }]}>Etki hesaplanıyor…</Text>}
          {kart.durum === 'bekliyor' && s?.hata && <Text style={{ color: '#f87171', marginTop: 4, fontSize: 13 }}>⚠️ {s.hata}</Text>}
          {kart.durum === 'bekliyor' && s && !s.hata && !s.yukleniyor && (
            <View style={{ marginTop: 6 }}>
              <Text style={{ color: cok ? '#f87171' : '#34d399', fontWeight: '700', fontSize: 13 }}>{cok ? '⚠️ ' : ''}{s.adet} {s.tablo} satırı {s.islem === 'ekle' ? 'eklenecek' : 'değişecek'}</Text>
              {(s.ornek ?? []).slice(0, 5).map((o: any, i: number) => (
                <Text key={i} style={[styles.govde, { fontSize: 13, marginTop: 2 }]}>{o.etiket}: {Object.entries(o.degisen ?? {}).map(([k, d]: any) => `${k}: ${yazDeger(d.eski)} → ${yazDeger(d.yeni)}`).join(' · ')}</Text>
              ))}
              {s.adet > 5 && <Text style={styles.soluk}>… ve {s.adet - 5} satır daha</Text>}
            </View>
          )}
        </View>
      );
    }
    if (kart.tur === 'kod_aktar') {
      return (
        <View>
          <Text style={[styles.govde, { fontWeight: '700' }]}>Bunu ben yapamıyorum, Kod Modu yapabilir.</Text>
          <Text style={[styles.govde, { marginTop: 3 }]}>{kart.veri.ozet}</Text>
          <Text style={[styles.soluk, { fontSize: 12, marginTop: 3 }]}>Aktarınca Kod Modu açılır; önce planı yazar, sen onaylayınca yapar.</Text>
        </View>
      );
    }
    if (kart.tur === 'kural_kapat') {
      return <Text style={styles.govde}><Text style={{ fontWeight: '700', color: J.cyan }}>{kart.veri.kod}</Text> kuralı öneri üretmesin. Ana sayfa → Nöbetçi → Kurallar'dan tekrar açılır.</Text>;
    }
    if (kart.tur === 'bildirim_okundu') {
      return <Text style={styles.govde}><Text style={{ fontWeight: '700', color: '#fbbf24' }}>{kart.veri.adet}</Text> okunmamış bildirimi var. Not/görev eklendiyse okundu yapalım.</Text>;
    }
    if (kart.tur === 'gelistirme') {
      return (
        <View>
          <Text style={{ color: kart.veri.tur === 'eksik' ? '#38bdf8' : '#fbbf24', fontWeight: '700', fontSize: 13 }}>
            {kart.veri.tur === 'cakisma' ? '⚠️ Kural çakışması' : kart.veri.tur === 'kural' ? '📏 Kural itirazı' : '🧩 Eksik yetenek'}
          </Text>
          <Text style={[styles.govde, { marginTop: 3 }]}>{kart.veri.metin}</Text>
          <Text style={[styles.soluk, { fontSize: 12, marginTop: 3 }]}>Onaylarsan Geliştirme Defteri'ne yazılır; PC'de Claude Code'a "geliştirme notlarına bak" de.</Text>
        </View>
      );
    }
    if (kart.tur === 'musteri_istek') {
      return (
        <Text style={styles.govde}>
          {kart.veri.islem === 'degistir' ? 'İsteği değiştir: ' : 'İstek ekle: '}<Text style={{ fontWeight: '700' }}>{istekYaz(kart.veri.istek)}</Text>
        </Text>
      );
    }
    if (kart.tur === 'ilan_goster') {
      const v = kart.veri;
      const L: any[] = v.ilanlar ?? [];
      const nt = L.filter(x => x.grup === 'tam').length;
      const nb = L.filter(x => x.grup === 'belki').length;
      const ng = L.filter(x => x.grup === 'gonderildi').length;
      const nz = L.filter(x => x.grup === 'benzer').length;
      const pay: string[] = v.paylasilan ?? [];
      return (
        <View style={{ gap: 3 }}>
          <Text style={styles.govde}>
            <Text style={{ fontWeight: '700', color: J.cyan }}>{L.length} ilan</Text>{nz ? ` · 🔁 ${nz} baktığına benzer` : ''} · {nt} tam uygun{nb ? ` · ${nb} belki beğenir` : ''}{ng ? ` · ${ng} daha önce gönderilmiş` : ''}
          </Text>
          {((v.gonderilmis > 0 && !ng) || !!v.kural) && (
            <Text style={[styles.soluk, { fontSize: 12 }]}>
              {[v.gonderilmis > 0 && !ng ? `${v.gonderilmis} gönderilmiş çıkarıldı` : '', v.kural ? `Kural: ${v.kural}` : ''].filter(Boolean).join(' · ')}
            </Text>
          )}
          {pay.length > 0 && <Text style={{ color: '#34d399', fontSize: 13 }}>✓ {pay.length} ilan paylaşıldı</Text>}
          {(v.eksik ?? []).length > 0 && (
            <View style={{ marginTop: 6 }}>
              <Text style={{ color: '#fbbf24', fontWeight: '700', fontSize: 12, marginBottom: 2 }}>⚠️ Eksik / tutarsız veri ({v.eksik_sayi ?? v.eksik.length})
                {'  '}<Text style={{ color: J.mavi }} onPress={() => haritaIdler('⚠️ Eksik veri', (v.eksik as any[]).map(e => e.id))}>Hepsini düzelt →</Text></Text>
              {(v.eksik as any[]).slice(0, 6).map(e => ilanSatir(e.id,
                <Text style={{ color: '#fbbf24' }}>{(e.sorun ?? []).join(', ')}</Text>,
                <Pressable onPress={() => haritaIdler('⚠️ Eksik veri', [e.id])} hitSlop={8}>
                  <Text style={{ color: J.mavi, fontWeight: '700', fontSize: 12 }}>Düzelt →</Text>
                </Pressable>))}
            </View>
          )}
        </View>
      );
    }
    if (kart.tur === 'ilan_gonder') {
      const ids: string[] = kart.veri.ilan_ids ?? [];
      return (
        <View>
          {!!kart.veri.aciklama && <Text style={styles.soluk}>{kart.veri.aciklama}</Text>}
          {ids.map(id => {
            const il = ilanlar[id];
            return ilanSatir(id, il ? [il.oda_sayisi, il.mahalle].filter(Boolean).join(' · ') : null);
          })}
        </View>
      );
    }
    return (
      <View>
        <Text style={[styles.govde, { marginBottom: 8 }]}>{kart.veri.soru}</Text>
        {kart.durum === 'bekliyor' && secEk?.kart === kart.id && !!kart.veri.secenekler?.[secEk.i] && (
          <View style={{ gap: 6, marginBottom: 8 }}>
            <Text style={[styles.govde, { fontSize: 13 }]}><Text style={{ fontWeight: '700' }}>{kart.veri.secenekler[secEk.i].etiket}:</Text> {kart.veri.secenekler[secEk.i].ek}</Text>
            <TextInput autoFocus maxLength={500} value={secEk.yazi} onChangeText={yazi => setSecEk({ ...secEk, yazi })} style={styles.input} />
            <Pressable disabled={mesgul === kart.id || gonderiyor} onPress={() => secenekSec(kart, ekliKomut(kart.veri.secenekler[secEk.i].komut, secEk.yazi))}
              style={[styles.btn, { backgroundColor: J.mavi, borderColor: J.mavi, alignSelf: 'flex-start' }]}>
              <Text style={[styles.btnYazi, { color: '#03121a' }]}>Gönder</Text>
            </Pressable>
          </View>
        )}
        {kart.durum === 'bekliyor' && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(kart.veri.secenekler ?? []).map((s: any, i: number) => (
              <View key={i} style={{ flexDirection: 'row', gap: 2 }}>
                <Pressable disabled={mesgul === kart.id} onPress={() => s.ek ? setSecEk({ kart: kart.id, i, yazi: '' }) : secenekSec(kart, s.komut)}
                  style={[styles.btn, { borderColor: J.mavi }, secEk?.kart === kart.id && secEk.i === i && { backgroundColor: 'rgba(56,189,248,0.25)' }]}>
                  <Text style={[styles.btnYazi, { color: J.mavi }]}>{s.etiket}</Text>
                </Pressable>
                {!!s.musteri_id && (
                  <Pressable onPress={() => musteriAc(s.musteri_id)} hitSlop={6} style={[styles.btn, { borderColor: J.mavi, paddingHorizontal: 10 }]}>
                    <Text style={styles.btnYazi}>👁</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        )}
      </View>
    );
  }

  const sonKomut = komutlar[komutlar.length - 1];
  const sonHata = !calisiyor && sonKomut?.durum === 'hata';

  let sonGrup = '';

  return (
    <View style={[styles.ekran, { paddingTop: insets.top }]}>
      {/* Klavye boşluğu elle: KeyboardAvoidingView Modal açılıp kapanınca iPhone'da takılı kalıyordu */}
      <View ref={kokRef} style={{ flex: 1, paddingBottom: kbPad }}>
        {/* Üst şerit */}
        <LinearGradient colors={['rgba(34,211,238,0.09)', 'rgba(34,211,238,0)']} style={styles.ust}>
          {!ilanModu && !!secili && (
            <Pressable onPress={() => { Keyboard.dismiss(); yeniSohbet(); }} hitSlop={8} style={styles.ustBtn}>
              <Text style={{ fontSize: 17 }}>🏠</Text>
            </Pressable>
          )}
          <Pressable onPress={() => { Keyboard.dismiss(); sohbetleriYukle(); setYanAcik(true); }} hitSlop={8} style={styles.ustBtn}>
            <Text style={{ fontSize: 18, color: J.cyan }}>☰</Text>
          </Pressable>
          <Orb boyut={30} durum={calisiyor ? 'dusun' : sonHata ? 'hata' : 'bos'} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.logo}>J.A.R.V.I.S</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={[styles.nokta, { backgroundColor: calisiyor ? '#f97316' : sonHata ? '#ef4444' : '#34d399', shadowColor: calisiyor ? '#f97316' : sonHata ? '#ef4444' : '#34d399' }]} />
              <Text style={[styles.mono, { fontSize: 10.5, color: J.soluk }]}>{calisiyor ? 'İŞLENİYOR' : sonHata ? 'SORUN VAR' : 'ÇEVRİMİÇİ'}</Text>
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 11.5, color: J.soluk }}>
                · {ilanModu ? `🏠 #${ilan!.portfoy_no ?? ''} ${ilan!.baslik}` : secili ? (sohbetler.find(s => s.id === secili)?.baslik ?? 'Jarvis') : 'Yeni sohbet'}
              </Text>
              {komutlar.some(k => k.giris_token != null) && (
                <Text style={[styles.mono, { fontSize: 10, color: J.soluk }]}>
                  ↑{tokenYaz(komutlar.reduce((t, k) => t + (k.giris_token ?? 0), 0))} ↓{tokenYaz(komutlar.reduce((t, k) => t + (k.cikis_token ?? 0), 0))}
                </Text>
              )}
            </View>
          </View>
          {!ilanModu && (
            <Pressable onPress={() => { Keyboard.dismiss(); setAcikIsAcik(true); }} hitSlop={8} style={[styles.ustBtn, { flexDirection: 'row', gap: 3, paddingHorizontal: 8, width: undefined }]}>
              <Text style={{ fontSize: 16 }}>📋</Text>
              {!!acikIsSayi && <Text style={[styles.mono, { fontSize: 11, color: '#fbbf24', fontWeight: '700' }]}>{acikIsSayi}</Text>}
            </Pressable>
          )}
          {!ilanModu && (
            <Pressable onPress={() => { Keyboard.dismiss(); setKodAcik(true); }} hitSlop={8} style={styles.ustBtn}>
              <Text style={{ fontSize: 16 }}>🛠</Text>
            </Pressable>
          )}
          {(!ilanModu || !!secili) && (
            <Pressable onPress={yeniSohbet} hitSlop={8} style={styles.ustBtn}>
              <Text style={{ fontSize: 20, color: J.cyan, fontWeight: '700' }}>＋</Text>
            </Pressable>
          )}
          {ilanModu && !!kapat && (
            <Pressable onPress={() => { Keyboard.dismiss(); kapat(); }} hitSlop={8} style={styles.ustBtn}>
              <Text style={{ fontSize: 18, color: J.soluk, fontWeight: '700' }}>✕</Text>
            </Pressable>
          )}
        </LinearGradient>

        {/* Mesajlar: HUD ızgara zemin + büyük halka arkada */}
        <View style={{ flex: 1, backgroundColor: J.zemin, overflow: 'hidden' }}
          onLayout={e => { setAlanH(e.nativeEvent.layout.height); setAlanW(e.nativeEvent.layout.width); }}>
          <Izgara w={alanW} h={alanH} />
          <LinearGradient pointerEvents="none" colors={['rgba(34,211,238,0.10)', 'rgba(34,211,238,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 220 }} />

          <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 16, gap: 16 }}
            keyboardShouldPersistTaps="handled" scrollEventThrottle={32}
            onScroll={e => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const a = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
              if (a !== altta) setAltta(a);
            }}
            onContentSizeChange={() => { if (secili) scrollRef.current?.scrollToEnd({ animated: false }); }}>
            {!!secili && yuklendi && !komutlar.length && <Text style={styles.soluk}>Bu sohbette mesaj yok.</Text>}
            {ilanModu && !secili && !gonderiyor && (
              <View style={{ alignItems: 'center', paddingTop: 24, gap: 6 }}>
                <Orb boyut={56} durum="bos" />
                <Text style={[styles.govde, { fontSize: 15, fontWeight: '700', marginTop: 6 }]}>Bu ilan hakkında sor ya da söyle</Text>
                <Text style={[styles.soluk, { fontSize: 13, textAlign: 'center' }]}>“Fiyatı 6,5 ml yap”, “Beklemeye al” gibi yazabilirsin.</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginTop: 10 }}>
                  {ILAN_ONERI.map(o => (
                    <Pressable key={o} onPress={() => komutGonder(o)} style={[styles.btn, { borderColor: J.mavi }]}>
                      <Text style={[styles.btnYazi, { color: J.mavi }]}>{o}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            {!ilanModu && !secili && !gonderiyor && (
              <JarvisRapor musteriAc={musteriAc} ilanAc={ilanAc} acikIsAc={() => setAcikIsAcik(true)} komut={komutGonder}
                haritaAc={h => { setHaritaGizli(false); setHarita(h); }} />
            )}

            {komutlar.map(k => {
              const isliyor = k.durum === 'bekliyor' || k.durum === 'isleniyor';
              return (
                <View key={k.id} style={{ gap: 6 }}>
                  {/* Kullanıcı */}
                  <View style={styles.balonBen}>
                    <BenMetni metin={k.metin} ilanModu={!!ilanModu} />
                  </View>
                  {/* Jarvis */}
                  <View style={[{ alignSelf: 'flex-start', maxWidth: '92%' }, (k.jarvis_kartlar ?? []).length ? { width: '92%' } : null]}>
                    <View style={styles.jEtiket}>
                      <Orb boyut={14} durum={isliyor ? 'dusun' : k.durum === 'hata' ? 'hata' : 'bos'} />
                      <Text style={[styles.mono, { fontSize: 10, fontWeight: '700', letterSpacing: 2, color: J.cyan }]}>JARVIS</Text>
                    </View>
                    <View style={styles.balonJarvis}>
                      {(k.adimlar ?? []).map((a, i) => <Text key={i} style={[styles.govde, { fontSize: 11.5, opacity: 0.6 }]}>{a}</Text>)}
                      {isliyor ? <Nabiz><Text style={[styles.govde, { color: '#fb923c', fontWeight: '600' }]}>Analiz ediyorum…</Text></Nabiz>
                        : k.durum === 'hata' ? <Text style={[styles.govde, { color: '#f87171' }]}>⚠️ Yapamadım: {k.hata ?? ''}</Text>
                        : cevapGoster(k.cevap ?? '', false)}
                      {(k.jarvis_kartlar ?? []).map(kart => {
                        const renk = kart.durum === 'onaylandi' ? '#34d399' : kart.durum === 'reddedildi' ? '#64748b' : '#fbbf24';
                        return (
                          <HudKart key={kart.id} renk={renk} tara={kart.durum === 'bekliyor'} soluk={kart.durum === 'reddedildi'}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 7 }}>
                              <Text style={[styles.govde, { flex: 1, fontSize: 12, fontWeight: '700', color: '#cfe3ee' }]}
                                onPress={kart.musteri_id ? () => musteriAc(kart.musteri_id!) : undefined}>
                                {kartBaslik(kart)}{kart.musteri_id ? ` — ${musteriler[kart.musteri_id] ?? '…'} 👁` : ''}
                              </Text>
                              <Text style={[styles.mono, styles.kartDurum, { color: renk, borderColor: renk + '77' }]}>
                                {kart.tur === 'ilan_goster'
                                  ? (kart.durum === 'onaylandi' ? '✓ PAYLAŞILDI' : kart.durum === 'reddedildi' ? 'KAPATILDI' : 'BAKILACAK')
                                  : kart.durum === 'onaylandi' ? '✓ YAPILDI' : kart.durum === 'reddedildi' ? 'REDDEDİLDİ' : 'ONAY BEKLİYOR'}
                              </Text>
                            </View>
                            {kartGovde(kart)}
                            {kart.tur === 'ilan_goster' && (
                              <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                                <Pressable onPress={() => { cik(); router.navigate({ pathname: '/(tabs)/ilanlar', params: { jarvisGoster: kart.id } }); }}
                                  style={[styles.btn, { backgroundColor: '#34d399', borderColor: '#34d399' }]}>
                                  <Text style={[styles.btnYazi, { color: '#03121a' }]}>📋 İlanları Gör</Text>
                                </Pressable>
                                {kart.durum === 'bekliyor' && (
                                  <Pressable disabled={mesgul === kart.id} onPress={() => reddet(kart)} style={[styles.btn, { borderColor: J.soluk }]}>
                                    <Text style={[styles.btnYazi, { color: J.soluk }]}>Kapat</Text>
                                  </Pressable>
                                )}
                              </View>
                            )}
                            {kart.durum === 'bekliyor' && kart.tur !== 'soru' && kart.tur !== 'ilan_goster' && (
                              <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                                <Pressable disabled={mesgul === kart.id || (kart.tur === 'veri_yaz' && (!yazSonuc[kart.id] || !!yazSonuc[kart.id].yukleniyor || !!yazSonuc[kart.id].hata))} onPress={() => onayla(kart)} style={[styles.btn, { backgroundColor: '#34d399', borderColor: '#34d399' }]}>
                                  <Text style={[styles.btnYazi, { color: '#03121a' }]}>{kart.tur === 'ilan_gonder' ? 'Gönder…' : FORM_KART.includes(kart.tur) ? 'Formu aç…' : kart.tur === 'kod_aktar' ? "Kod Modu'na aktar" : kart.tur === 'gelistirme' ? 'Not al' : kart.tur === 'veri_yaz' && yazSonuc[kart.id]?.adet > 1 ? `Evet, ${yazSonuc[kart.id].adet} satırı değiştir` : 'Onayla'}</Text>
                                </Pressable>
                                {(kart.tur === 'not' || kart.tur === 'gorev') && !duzenle[kart.id] && (
                                  <Pressable disabled={mesgul === kart.id} style={[styles.btn, { borderColor: J.mavi }]}
                                    onPress={() => setDuzenle(p => ({ ...p, [kart.id]: kart.tur === 'not' ? { metin: kart.veri.metin } : { baslik: kart.veri.baslik, hedef_tarih: kart.veri.hedef_tarih } }))}>
                                    <Text style={[styles.btnYazi, { color: J.mavi }]}>Düzenle</Text>
                                  </Pressable>
                                )}
                                <Pressable disabled={mesgul === kart.id} onPress={() => reddet(kart)} style={[styles.btn, { borderColor: J.soluk }]}>
                                  <Text style={[styles.btnYazi, { color: J.soluk }]}>Reddet</Text>
                                </Pressable>
                              </View>
                            )}
                            {kart.durum === 'bekliyor' && kart.tur === 'soru' && (
                              <Pressable disabled={mesgul === kart.id} onPress={() => reddet(kart)} style={[styles.btn, { borderColor: J.soluk, marginTop: 8, alignSelf: 'flex-start' }]}>
                                <Text style={[styles.btnYazi, { color: J.soluk }]}>Vazgeç</Text>
                              </Pressable>
                            )}
                          </HudKart>
                        );
                      })}
                      {(() => {
                        const tk = (k.jarvis_kartlar ?? []).filter(x => x.durum === 'bekliyor' && TOPLU_KART.includes(x.tur));
                        return tk.length >= 2 ? (
                          <Pressable disabled={toplu === k.id} onPress={() => hepsiniOnayla(k.id, tk)}
                            style={[styles.btn, { backgroundColor: '#34d399', borderColor: '#34d399', marginTop: 10, alignItems: 'center', opacity: toplu === k.id ? 0.6 : 1 }]}>
                            <Text style={[styles.btnYazi, { color: '#03121a' }]}>{toplu === k.id ? 'Kaydediliyor…' : `✅ Hepsini onayla (${tk.length})`}</Text>
                          </Pressable>
                        ) : null;
                      })()}
                    </View>
                    <Text style={[styles.mono, styles.saat]}>
                      {new Date(k.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                      {k.sure_ms != null ? ` · ⚡ ${(k.sure_ms / 1000).toFixed(1)} sn` : ''}
                      {k.giris_token != null ? ` · ↑ ${tokenYaz(k.giris_token)} giden · ↓ ${tokenYaz(k.cikis_token ?? 0)} gelen` : ''}
                    </Text>
                  </View>
                </View>
              );
            })}
          </ScrollView>


          {!altta && (
            <Pressable onPress={() => scrollRef.current?.scrollToEnd({ animated: true })} style={styles.asagi}>
              <Text style={{ color: J.cyan, fontSize: 16 }}>↓</Text>
            </Pressable>
          )}
        </View>

        {/* Yazma kutusu */}
        <View style={styles.yazAlan}>
          {!ilanModu && secIlan && (
            <View style={styles.secIlan}>
              {secIlan.foto ? <R2Image source={secIlan.foto} style={{ width: 44, height: 32, borderRadius: 6 }} resizeMode="cover" size="sm" /> : <Text>🏠</Text>}
              <Text numberOfLines={1} style={{ flex: 1, color: J.yazi, fontSize: 13 }}>
                <Text style={{ fontWeight: '700' }}>#{secIlan.no}</Text> <Text style={{ color: J.soluk }}>{secIlan.baslik}</Text>
              </Text>
              <Pressable onPress={() => setSecIlan(null)} hitSlop={8}><Text style={{ color: J.soluk, fontSize: 16 }}>✕</Text></Pressable>
            </View>
          )}
          <View style={[styles.yaz, odak && { borderColor: 'rgba(34,211,238,0.6)', shadowOpacity: 0.35 }]}>
            {!ilanModu && (
              <Pressable onPress={() => ilanSecAc(null)}
                hitSlop={6} style={styles.ilanBtn}>
                <Text style={{ fontSize: 17 }}>🏠</Text>
              </Pressable>
            )}
            <TextInput value={metin} onChangeText={setMetin} placeholderTextColor="#4d6a80"
              placeholder={ilanModu ? `#${ilan!.portfoy_no ?? ''} hakkında yaz…` : secIlan ? `#${secIlan.no} hakkında yaz…` : "Jarvis'e yaz…"}
              onFocus={() => setOdak(true)} onBlur={() => setOdak(false)}
              multiline style={{ flex: 1, minHeight: 40, maxHeight: 120, color: J.yazi, fontSize: 15, paddingVertical: 8 }} />
            {calisiyor && (
              <Pressable onPress={durdur} disabled={durduruluyor} hitSlop={6}
                style={{ height: 40, justifyContent: 'center', paddingHorizontal: 10, marginRight: 6, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(248,113,113,0.5)', backgroundColor: 'rgba(248,113,113,0.12)', opacity: durduruluyor ? 0.6 : 1 }}>
                <Text style={{ color: '#fca5a5', fontSize: 13, fontWeight: '700' }}>{durduruluyor ? 'Duruyor…' : '■ Durdur'}</Text>
              </Pressable>
            )}
            <GonderBtn aktif={!!metin.trim() && !gonderiyor} yukleniyor={gonderiyor} onPress={() => komutGonder(metin)} />
          </View>
        </View>
      </View>

      {/* Sohbet listesi (soldan açılan panel) */}
      <Modal visible={yanAcik} transparent animationType="fade" onRequestClose={() => setYanAcik(false)}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <SafeAreaView style={styles.yan} edges={['top', 'bottom']}>
            <View style={{ flexDirection: 'row', gap: 6, padding: 12 }}>
              <Pressable onPress={yeniSohbet} style={[styles.yeniBtn, { flex: 1 }]}>
                <Text style={[styles.btnYazi, { color: J.cyan }]}>＋ Yeni sohbet</Text>
              </Pressable>
              <Pressable onPress={() => setYanAcik(false)} style={[styles.btn, { borderColor: J.soluk }]}>
                <Text style={[styles.btnYazi, { color: J.soluk }]}>✕</Text>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 8 }}>
              {!sohbetler.length && <Text style={[styles.soluk, { padding: 12 }]}>Henüz sohbet yok.</Text>}
              {sohbetler.map(s => {
                const aktif = s.id === secili;
                const grup = grupAdi(s.guncelleme_at);
                const baslikGoster = grup !== sonGrup;
                sonGrup = grup;
                return (
                  <View key={s.id}>
                    {baslikGoster && <Text style={[styles.mono, styles.grup]}>{grup.toLocaleUpperCase('tr-TR')}</Text>}
                    <Pressable onPress={() => { setSecili(s.id); setYanAcik(false); }} onLongPress={() => sohbetIslem(s)}
                      style={[styles.sohbetSatir, aktif && { backgroundColor: 'rgba(34,211,238,0.13)' }]}>
                      {aktif && <View style={styles.aktifCizgi} />}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: aktif ? '700' : '500', color: aktif ? '#fff' : '#b9d3e3' }}>{ilanModu ? s.baslik.replace(SOHBET_ONEK_RE, '') : s.baslik}</Text>
                        <Text style={[styles.mono, { fontSize: 10.5, color: J.soluk }]}>{kisaTarih(s.guncelleme_at)}</Text>
                      </View>
                      <Pressable onPress={() => sohbetIslem(s)} hitSlop={8} style={{ padding: 4 }}>
                        <Text style={{ color: J.soluk, fontSize: 16 }}>⋯</Text>
                      </Pressable>
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
            {!ilanModu && <>
            <LimitKutu yenile={calisiyor || yanAcik} />
            <Pressable onPress={() => { setYanAcik(false); hafizaYukle(); setTimeout(() => setHafizaAcik(true), 350); }}
              style={[styles.btn, { borderColor: J.mavi, margin: 10, alignItems: 'center' }]}>
              <Text style={[styles.btnYazi, { color: J.mavi }]}>🧠 Hafıza</Text>
            </Pressable>
            <Pressable onPress={() => { setYanAcik(false); gelYukle(); setTimeout(() => setGelAcik(true), 350); }}
              style={[styles.btn, { borderColor: '#a78bfa', marginHorizontal: 10, marginBottom: 10, alignItems: 'center' }]}>
              <Text style={[styles.btnYazi, { color: '#a78bfa' }]}>🛠 Geliştirme notları{gelSayi ? ` (${gelSayi})` : ''}</Text>
            </Pressable>
            <Pressable onPress={() => { Keyboard.dismiss(); setYanAcik(false); setTimeout(() => setClaudeAcik(true), 350); }}
              style={[styles.btn, { borderColor: '#d97757', marginHorizontal: 10, marginBottom: 10, alignItems: 'center' }]}>
              <Text style={[styles.btnYazi, { color: '#d97757' }]}>⌨️ Claude Code</Text>
            </Pressable>
            </>}
          </SafeAreaView>
          <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,4,10,0.7)' }} onPress={() => setYanAcik(false)} />
        </View>
        {/* Yeniden adlandır (panelin içinde, iç içe Modal açmamak için) */}
        {!!adDegis && (
          <View style={[StyleSheet.absoluteFill, styles.perde]}>
            <View style={[styles.popup, { padding: 14, gap: 10 }]}>
              <Text style={[styles.govde, { fontWeight: '700' }]}>Sohbetin adı</Text>
              <TextInput autoFocus value={adDegis.baslik} onChangeText={t => setAdDegis({ id: adDegis.id, baslik: t })}
                onSubmitEditing={adKaydet} returnKeyType="done" style={styles.input} />
              <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'flex-end' }}>
                <Pressable onPress={() => setAdDegis(null)} style={[styles.btn, { borderColor: J.soluk }]}>
                  <Text style={[styles.btnYazi, { color: J.soluk }]}>Vazgeç</Text>
                </Pressable>
                <Pressable onPress={adKaydet} style={[styles.btn, { backgroundColor: J.cyan, borderColor: J.cyan }]}>
                  <Text style={[styles.btnYazi, { color: '#03121a' }]}>Kaydet</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      <Modal visible={hafizaAcik} transparent animationType="fade" onRequestClose={() => setHafizaAcik(false)}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={styles.perde} onPress={() => setHafizaAcik(false)}>
            <Pressable style={styles.popup} onPress={() => {}}>
              <View style={styles.popupUst}>
                <Text style={[styles.govde, { flex: 1, fontSize: 16, fontWeight: '800' }]}>🧠 Jarvis'in hafızası</Text>
                <Pressable onPress={() => setHafizaAcik(false)} hitSlop={8}><Text style={[styles.soluk, { fontSize: 20 }]}>✕</Text></Pressable>
              </View>
              <Text style={[styles.soluk, { paddingHorizontal: 14, paddingTop: 10 }]}>
                Senin tercihlerin. Her komutta Jarvis'e gider. Müşteri bilgileri burada değil, notlarda.
              </Text>
              <ScrollView contentContainerStyle={{ padding: 14 }}>
                {!hafiza.length && <Text style={styles.soluk}>Henüz bir şey yok. Jarvis'e “bunu unutma: …” diyebilirsin.</Text>}
                {hafiza.map(h => (
                  <View key={h.id} style={[styles.satir, { marginBottom: 6 }]}>
                    <Text style={{ color: J.cyan }}>▸</Text>
                    <Text style={[styles.govde, { flex: 1 }]}>{h.metin}</Text>
                    <Pressable onPress={() => hafizaSil(h.id)} hitSlop={8}><Text>🗑</Text></Pressable>
                  </View>
                ))}
              </ScrollView>
              <View style={{ flexDirection: 'row', gap: 8, padding: 14, borderTopWidth: 1, borderTopColor: J.cizgi }}>
                <TextInput value={hafizaYeni} onChangeText={setHafizaYeni} placeholder="Yeni madde…" placeholderTextColor="#4d6a80"
                  maxLength={300} onSubmitEditing={hafizaEkle} returnKeyType="done" style={[styles.input, { flex: 1 }]} />
                <Pressable onPress={hafizaEkle} disabled={!hafizaYeni.trim()}
                  style={[styles.btn, { backgroundColor: J.cyan, borderColor: J.cyan, justifyContent: 'center', opacity: hafizaYeni.trim() ? 1 : 0.5 }]}>
                  <Text style={[styles.btnYazi, { color: '#03121a' }]}>Ekle</Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={gelAcik} transparent animationType="fade" onRequestClose={() => setGelAcik(false)}>
        <Pressable style={styles.perde} onPress={() => setGelAcik(false)}>
          <Pressable style={styles.popup} onPress={() => {}}>
            <View style={styles.popupUst}>
              <Text style={[styles.govde, { flex: 1, fontSize: 16, fontWeight: '800' }]}>🛠 Geliştirme notları</Text>
              <Pressable onPress={() => setGelAcik(false)} hitSlop={8}><Text style={[styles.soluk, { fontSize: 20 }]}>✕</Text></Pressable>
            </View>
            <Text style={[styles.soluk, { paddingHorizontal: 14, paddingTop: 10 }]}>
              Jarvis'in fark ettiği kural çakışmaları ve yapamadığı işler. PC'de Claude Code'a “geliştirme notlarına bak” de; çözülenler ✅ olur.
            </Text>
            <ScrollView contentContainerStyle={{ padding: 14 }}>
              {!gelListe.length && <Text style={styles.soluk}>Henüz not yok.</Text>}
              {gelListe.map(g => (
                <View key={g.id} style={[styles.satir, { marginBottom: 8, alignItems: 'flex-start', opacity: g.durum === 'cozuldu' ? 0.6 : 1 }]}>
                  <Text>{g.durum === 'cozuldu' ? '✅' : g.tur === 'cakisma' ? '⚠️' : g.tur === 'kural' ? '📏' : '🧩'}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.govde}>{g.metin}</Text>
                    {!!g.komut && <Text style={[styles.soluk, { fontSize: 12, marginTop: 2 }]}>“{g.komut.replace(/\[[^\]]*\]\s*/g, '').slice(0, 160)}”</Text>}
                    {!!g.cozum && <Text style={{ fontSize: 12, marginTop: 3, color: '#34d399' }}>Çözüm: {g.cozum}</Text>}
                    <Text style={[styles.mono, { fontSize: 10.5, color: J.soluk, marginTop: 2 }]}>{kisaTarih(g.created_at)}</Text>
                  </View>
                  <Pressable onPress={() => gelSil(g.id)} hitSlop={8}><Text>🗑</Text></Pressable>
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <AcikIslerModal acik={acikIsAcik} kapat={() => setAcikIsAcik(false)} musteriAc={musteriAc} sayiDegisti={setAcikIsSayi} />
      <KodModu acik={kodAcik} kapat={() => setKodAcik(false)} />
      <ClaudeTerminal acik={claudeAcik} kapat={() => setClaudeAcik(false)} />

      <IlanHaritaModal visible={!!harita && !haritaGizli} baslik={harita?.baslik ?? ''} yukle={harita?.yukle ?? (async () => [])} canli={harita?.canli} eksik={harita?.eksik}
        onClose={() => setHarita(null)}
        onIlanAc={id => { setHaritaGizli(true); setTimeout(() => ilanAc(id), 350); }}
        onDuzelt={id => { setHaritaGizli(true); cik(); router.push(`/ilan/duzenle/${id}` as any); }} />

      <IlanOzetModal acik={ilanPopup} kapat={() => { setIlanPopup(null); if (harita) setTimeout(() => setHaritaGizli(false), 350); const d = ilanDonus.current; ilanDonus.current = null; if (d) setTimeout(d, 350); }}
        detay={id => { setIlanPopup(null); ilanDonus.current = null; cik(); router.push(`/ilan/${id}` as any); }} />

      <Modal visible={!!popup} transparent animationType="fade" onRequestClose={() => setPopup(null)}>
        <Pressable style={styles.perde} onPress={() => setPopup(null)}>
          <Pressable style={styles.popup} onPress={() => {}}>
            {popup?._yukleniyor ? (
              <View style={{ padding: 30, alignItems: 'center' }}><Orb boyut={60} durum="dusun" /></View>
            ) : popup && (
              <>
                <View style={styles.popupUst}>
                  <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.govde, { fontSize: 16, fontWeight: '800' }]}>{popup.ad} {popup.soyad ?? ''}</Text>
                    {!!popup.etiketler && <Text style={[styles.mono, styles.soluk]}>#{popup.etiketler}</Text>}
                    {!!popup.durum && <Text style={[styles.etiket, popup.durum === 'Aktif' && { color: '#34d399', backgroundColor: 'rgba(52,211,153,0.15)' }]}>{popup.durum}</Text>}
                    {!!popup.telefon && <View style={{ width: '100%', alignItems: 'flex-start' }}><WpNumara tel={popup.telefon} /></View>}
                  </View>
                  {!!popup.telefon && (
                    <Pressable onPress={() => Linking.openURL(`tel:${popup.telefon}`)} style={styles.ikonBtn}><Text>📞</Text></Pressable>
                  )}
                  <Pressable onPress={() => { const id = popup.id; setPopup(null); cik(); router.push(`/musteri/${id}` as any); }}
                    style={[styles.btn, { backgroundColor: J.cyan, borderColor: J.cyan, paddingVertical: 6 }]}>
                    <Text style={[styles.btnYazi, { color: '#03121a' }]}>Detay →</Text>
                  </Pressable>
                  <Pressable onPress={() => setPopup(null)} hitSlop={8}><Text style={[styles.soluk, { fontSize: 20 }]}>✕</Text></Pressable>
                </View>
                <ScrollView contentContainerStyle={{ padding: 14, gap: 16 }}>
                  {popup.iletisim.length > 0 && (
                    <View>
                      <Text style={[styles.mono, styles.bolum]}>EK KİŞİLER</Text>
                      {popup.iletisim.map((k: any) => (
                        <View key={k.id} style={styles.satir}>
                          <Text style={[styles.govde, { flex: 1, fontWeight: '600' }]}>{k.ad}{k.tip ? `  · ${k.tip}` : ''}</Text>
                          {!!k.telefon && <WpNumara tel={k.telefon} />}
                          {!!k.telefon && (
                            <Pressable onPress={() => Linking.openURL(`tel:${k.telefon}`)} style={styles.ikonBtn}><Text>📞</Text></Pressable>
                          )}
                        </View>
                      ))}
                    </View>
                  )}
                  {popup.istekler.length > 0 && (
                    <View>
                      <Text style={[styles.mono, styles.bolum]}>İSTEKLER</Text>
                      {popup.istekler.map((i: any, idx: number) => (
                        <View key={i.id} style={styles.istek}>
                          <Text style={[styles.govde, { fontSize: 13 }]}>
                            <Text style={{ color: J.cyan, fontWeight: '700' }}>{`#${idx + 1}  `}</Text>
                            {[i.satilik_kiralik,
                              (i.butce_min || i.butce_max) ? `${i.butce_min ? fiyatYaz(i.butce_min) : '—'} – ${i.butce_max ? fiyatYaz(i.butce_max) : '—'}` : null,
                              i.tip, i.tercih_konum ? String(i.tercih_konum).split('|').join(', ') : null,
                              i.min_oda ? `Min ${i.min_oda}` : null].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                  <View>
                    <Text style={[styles.mono, styles.bolum]}>SON NOTLAR</Text>
                    {popup.notlar.length === 0 ? <Text style={styles.soluk}>Not yok.</Text> : popup.notlar.map((n: any) => (
                      <View key={n.id} style={styles.not}>
                        {!!n.tarih && <Text style={[styles.mono, { fontSize: 11, fontWeight: '600', color: '#fbbf24', marginBottom: 3 }]}>{tarihYaz(n.tarih, true)}</Text>}
                        <Text style={{ fontSize: 13, lineHeight: 19, color: '#fde68a' }}>{notParcala(n.icerik ?? '').map((p, i) => p.no
                          ? <Text key={i} style={styles.rkLink} onPress={() => notIlanAc(p.no!)}>{p.t}</Text> : p.t)}</Text>
                      </View>
                    ))}
                  </View>
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

// ───────── Jarvis HUD parçaları (web: ilan-web/app/panel/jarvis/page.tsx JV_CSS) ─────────
const J = {
  zemin: '#060a12', panel: 'rgba(10,18,32,0.88)', cyan: '#22d3ee', mavi: '#38bdf8',
  yazi: '#d7f2ff', soluk: '#7f97ad', cizgi: 'rgba(125,211,252,0.12)',
};
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

type OrbDurum = 'bos' | 'dusun' | 'hata';
// Renk: boşta mavi, düşünürken turuncu, sorun varsa kırmızı
const ORB_RENK: Record<OrbDurum, { o: string; o2: string; o3: string; oc: string }> = {
  bos: { o: '#22d3ee', o2: '#38bdf8', o3: '#67e8f9', oc: '#cffafe' },
  dusun: { o: '#f97316', o2: '#fb923c', o3: '#fdba74', oc: '#ffedd5' },
  hata: { o: '#ef4444', o2: '#f87171', o3: '#fca5a5', oc: '#fee2e2' },
};

function donen(val: Animated.Value, sure: number) {
  val.setValue(0);
  return Animated.loop(Animated.timing(val, { toValue: 1, duration: sure, easing: Easing.linear, useNativeDriver: true }));
}

// Ark reaktör halkası: boşta yavaş döner, düşünürken hızlanır + sonar dalgası
function Orb({ boyut, durum }: { boyut: number; durum: OrbDurum }) {
  const r1 = useRef(new Animated.Value(0)).current;
  const r2 = useRef(new Animated.Value(0)).current;
  const r3 = useRef(new Animated.Value(0)).current;
  const nefes = useRef(new Animated.Value(0)).current;
  const p1 = useRef(new Animated.Value(0)).current;
  const p2 = useRef(new Animated.Value(0)).current;
  const dusun = durum === 'dusun';
  const yavas = durum === 'hata' ? 3 : 1;

  useEffect(() => {
    const anim = [
      donen(r1, (dusun ? 1300 : 7000) * yavas),
      donen(r2, (dusun ? 2200 : 12000) * yavas),
      donen(r3, (dusun ? 800 : 3500) * yavas),
      Animated.loop(Animated.sequence([
        Animated.timing(nefes, { toValue: 1, duration: dusun ? 450 : 1600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(nefes, { toValue: 0, duration: dusun ? 450 : 1600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])),
    ];
    if (dusun) {
      anim.push(donen(p1, 1600));
      anim.push(Animated.sequence([Animated.delay(800), donen(p2, 1600)]));
    } else { p1.setValue(0); p2.setValue(0); }
    anim.forEach(a => a.start());
    return () => anim.forEach(a => a.stop());
  }, [dusun, yavas, r1, r2, r3, nefes, p1, p2]);

  const c = ORB_RENK[durum];
  const s = boyut;
  const don = (v: Animated.Value, ters = false) => ({ transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ters ? ['360deg', '0deg'] : ['0deg', '360deg'] }) }] });
  const ping = (v: Animated.Value) => ({
    opacity: v.interpolate({ inputRange: [0, 1], outputRange: [dusun ? 0.8 : 0, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.9] }) }],
  });
  const halka = (oran: number) => ({ position: 'absolute' as const, left: s * oran, top: s * oran, width: s * (1 - 2 * oran), height: s * (1 - 2 * oran), borderRadius: s });
  const ince = Math.max(1, s / 90);

  return (
    <View style={{ width: s, height: s }} pointerEvents="none">
      <Animated.View style={[halka(0), { borderWidth: ince, borderColor: c.o }, ping(p1)]} />
      <Animated.View style={[halka(0), { borderWidth: ince, borderColor: c.o }, ping(p2)]} />
      <Animated.View style={[halka(0), { borderWidth: Math.max(1, s / 70), borderColor: c.o + '44', borderTopColor: c.o, borderBottomColor: c.o }, don(r1)]} />
      <Animated.View style={[halka(0.15), { borderWidth: Math.max(1, s / 60), borderColor: c.o2 + '99', borderStyle: s >= 40 ? 'dashed' : 'solid' }, don(r2, true)]} />
      <Animated.View style={[halka(0.28), { borderWidth: Math.max(1, s / 55), borderColor: 'transparent', borderLeftColor: c.o3, borderRightColor: c.o3 }, don(r3)]} />
      <Animated.View style={[halka(0.36), {
        backgroundColor: c.o, alignItems: 'center', justifyContent: 'center',
        shadowColor: c.o, shadowOpacity: 0.95, shadowRadius: s * 0.22, shadowOffset: { width: 0, height: 0 }, elevation: 8,
        transform: [{ scale: nefes.interpolate({ inputRange: [0, 1], outputRange: dusun ? [0.88, 1.15] : [0.94, 1.04] }) }],
        opacity: nefes.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }),
      }]}>
        <View style={{ width: '62%', height: '62%', borderRadius: s, backgroundColor: c.oc, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: '50%', height: '50%', borderRadius: s, backgroundColor: '#fff' }} />
        </View>
      </Animated.View>
    </View>
  );
}

// ── 🛠 KOD MODU ── Jarvis'e (VPS, Sonnet, tam yetki) kod değişikliği yaptırma. Sadece bu telefondan:
// anahtar Keychain'de (bu cihaza özel), sunucuda sha256'sı; kayıt bir kez PC'den onaylanır.
function KodModu({ acik, kapat }: { acik: boolean; kapat: () => void }) {
  const insets = useSafeAreaInsets();
  const [durum, setDurum] = useState<'yukleniyor' | 'yok' | 'bekliyor' | 'aktif' | 'hata'>('yukleniyor');
  const [kod, setKod] = useState('');
  const [veri, setVeri] = useState<{ istekler: any[]; notlar: any[] }>({ istekler: [], notlar: [] });
  const [sekme, setSekme] = useState<'istek' | 'not'>('istek');
  const [metin, setMetin] = useState('');
  const [yeniKonu, setYeniKonu] = useState(false);
  const [gonderiyor, setGonderiyor] = useState(false);
  const [acikAdim, setAcikAdim] = useState<Record<string, boolean>>({});
  const anahtar = useRef('');
  const scrollRef = useRef<ScrollViewRef>(null);

  const liste = useCallback(async () => {
    const { data, error } = await supabase.rpc('kod_liste', { p_anahtar: anahtar.current });
    if (!error && data) setVeri({ istekler: data.istekler ?? [], notlar: data.notlar ?? [] });
  }, []);
  const kontrol = useCallback(async () => {
    try {
      anahtar.current = await kodAnahtari();
      const { data, error } = await supabase.rpc('kod_cihaz_durum', { p_anahtar: anahtar.current });
      if (error) { setDurum('hata'); return; }
      setDurum(data?.durum ?? 'yok'); setKod(data?.kod ?? '');
      if (data?.durum === 'aktif') liste();
    } catch { setDurum('hata'); }
  }, [liste]);
  useEffect(() => { if (acik) kontrol(); }, [acik, kontrol]);
  const calisan = veri.istekler.some(i => i.durum === 'bekliyor' || i.durum === 'calisiyor');
  useEffect(() => {
    if (!acik || durum !== 'aktif') return;
    const t = setInterval(liste, calisan ? 2000 : 15000);
    return () => clearInterval(t);
  }, [acik, durum, calisan, liste]);

  const kaydet = async () => {
    const { data, error } = await supabase.rpc('kod_cihaz_kaydet', { p_anahtar: anahtar.current, p_ad: `${Platform.OS} telefon` });
    if (error) { Alert.alert('Kaydedilemedi', error.message); return; }
    setDurum(data?.durum ?? 'bekliyor'); setKod(data?.kod ?? '');
  };
  const gonder = async () => {
    const t = metin.trim();
    if (!t || gonderiyor) return;
    setGonderiyor(true);
    const { error } = await supabase.rpc('kod_istek_ekle', { p_anahtar: anahtar.current, p_metin: t, p_yeni_konu: yeniKonu });
    setGonderiyor(false);
    if (error) { Alert.alert('Gönderilemedi', error.message); return; }
    setMetin(''); setYeniKonu(false); Keyboard.dismiss();
    await liste();
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 200);
  };
  const notKapat = async (id: string) => {
    setVeri(v => ({ ...v, notlar: v.notlar.map(n => (n.id === id ? { ...n, durum: 'yapildi' } : n)) }));
    await supabase.rpc('kod_not_durum', { p_anahtar: anahtar.current, p_id: id, p_durum: 'yapildi' });
  };
  const acikNot = veri.notlar.filter(n => n.durum === 'acik').length;
  const durumYazi: Record<string, [string, string]> = {
    bekliyor: ['SIRADA', '#fbbf24'], calisiyor: ['ÇALIŞIYOR', '#f97316'], bitti: ['BİTTİ', '#34d399'], hata: ['HATA', '#ef4444'],
  };

  return (
    <Modal visible={acik} animationType="slide" onRequestClose={kapat} presentationStyle="fullScreen">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: J.zemin, paddingTop: insets.top }}>
        <View style={[styles.ust, { gap: 10 }]}>
          <Text style={{ fontSize: 18 }}>🛠</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.logo}>KOD MODU</Text>
            <Text style={[styles.mono, { fontSize: 10.5, color: J.soluk }]}>Sonnet · tam yetki · sadece bu telefon</Text>
          </View>
          <Pressable onPress={kapat} hitSlop={10} style={styles.ustBtn}><Text style={{ fontSize: 18, color: J.cyan }}>✕</Text></Pressable>
        </View>

        {durum === 'yukleniyor' && <ActivityIndicator color={J.cyan} style={{ marginTop: 40 }} />}
        {durum === 'hata' && <Text style={[styles.soluk, { padding: 20 }]} onPress={kontrol}>Bağlanamadı. Tekrar denemek için dokun.</Text>}
        {durum === 'yok' && (
          <View style={{ padding: 20, gap: 14 }}>
            <Text style={styles.govde}>Kod modu sadece kayıtlı telefondan çalışır. Bu telefonu kaydet; bilgisayardan bir kez onaylanınca açılır.</Text>
            <Pressable onPress={kaydet} style={[styles.yeniBtn, { paddingVertical: 12 }]}><Text style={{ color: J.cyan, fontWeight: '800' }}>Bu telefonu kaydet</Text></Pressable>
          </View>
        )}
        {durum === 'bekliyor' && (
          <View style={{ padding: 20, gap: 14 }}>
            <Text style={styles.govde}>Telefon kaydedildi, onay bekliyor.</Text>
            <Text style={[styles.mono, { fontSize: 28, fontWeight: '800', color: '#fbbf24', letterSpacing: 6 }]}>{kod}</Text>
            <Text style={styles.soluk}>Bilgisayarda Claude'a: "Jarvis kod telefonunu onayla {kod}" de.</Text>
            <Pressable onPress={kontrol} style={styles.yeniBtn}><Text style={{ color: J.cyan, fontWeight: '700' }}>↻ Yenile</Text></Pressable>
          </View>
        )}
        {durum === 'aktif' && (
          <>
            <View style={{ flexDirection: 'row', gap: 8, padding: 10 }}>
              {(['istek', 'not'] as const).map(k => (
                <Pressable key={k} onPress={() => setSekme(k)} style={[styles.satisBtn, sekme === k && { borderColor: J.cyan, backgroundColor: 'rgba(34,211,238,0.15)' }]}>
                  <Text style={styles.satisBtnYazi}>{k === 'istek' ? 'İstekler' : `📱 App notları${acikNot ? ` (${acikNot})` : ''}`}</Text>
                </Pressable>
              ))}
            </View>
            {sekme === 'istek' ? (
              <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 14 }}
                onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}>
                {!veri.istekler.length && <Text style={styles.soluk}>Henüz istek yok. Ör: "İlan detay sayfasında fiyatın altına m² fiyatını da yaz."</Text>}
                {veri.istekler.map(i => {
                  const [dy, dr] = durumYazi[i.durum] ?? ['', J.soluk];
                  const olay: any[] = i.olaylar ?? [];
                  const hepsi = acikAdim[i.id] || i.durum === 'calisiyor';
                  const gos = hepsi ? olay : olay.filter(o => o.tur === 'arac').slice(-3);
                  return (
                    <View key={i.id} style={{ gap: 6 }}>
                      {i.yeni_konu && <Text style={[styles.mono, { fontSize: 10, color: J.soluk, textAlign: 'center' }]}>— yeni konu —</Text>}
                      <View style={styles.balonBen}><Text style={{ color: '#eafcff', fontSize: 14 }}>{i.metin}</Text></View>
                      <View style={styles.balonJarvis}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                          {i.durum === 'calisiyor' && <ActivityIndicator size="small" color="#f97316" />}
                          <Text style={[styles.mono, { fontSize: 10, fontWeight: '800', letterSpacing: 1.5, color: dr }]}>{dy}</Text>
                          {!!olay.length && i.durum !== 'calisiyor' && (
                            <Text style={[styles.rkLink, { fontSize: 11, marginLeft: 'auto' }]} onPress={() => setAcikAdim(a => ({ ...a, [i.id]: !a[i.id] }))}>
                              {acikAdim[i.id] ? 'adımları gizle' : `${olay.length} adım`}
                            </Text>
                          )}
                        </View>
                        {gos.map((o, n) => (
                          <Text key={n} style={[styles.mono, { fontSize: 11, color: o.tur === 'hata' ? '#f87171' : o.tur === 'arac' ? '#7dd3fc' : J.soluk }]} numberOfLines={hepsi ? 6 : 1}>
                            {o.metin}
                          </Text>
                        ))}
                        {!!i.sonuc && i.durum !== 'calisiyor' && <Text style={[styles.govde, { marginTop: 6 }]} selectable>{i.sonuc}</Text>}
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            ) : (
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 10 }}>
                {!veri.notlar.length && <Text style={styles.soluk}>App'e uygulanacak not yok. Web'de yapılan değişiklik app'te de gerekirse Jarvis buraya yazar; bilgisayarda Claude'a "app notlarına bak" dersin.</Text>}
                {veri.notlar.map(n => (
                  <View key={n.id} style={[styles.rk, n.durum === 'yapildi' && { opacity: 0.5 }]}>
                    <Text style={styles.govde} selectable>{n.metin}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Text style={[styles.soluk, { fontSize: 11, flex: 1 }]}>{new Date(n.created_at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
                      {n.durum === 'acik' ? (
                        <Pressable onPress={() => notKapat(n.id)} style={styles.satisBtn}><Text style={styles.satisBtnYazi}>✓ Yapıldı</Text></Pressable>
                      ) : <Text style={[styles.mono, { fontSize: 11, color: '#34d399' }]}>YAPILDI</Text>}
                    </View>
                  </View>
                ))}
              </ScrollView>
            )}
            {sekme === 'istek' && (
              <View style={[styles.yazAlan, { paddingBottom: Math.max(insets.bottom, 10) }]}>
                <Pressable onPress={() => setYeniKonu(v => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <Text style={{ color: yeniKonu ? J.cyan : J.soluk, fontSize: 13 }}>{yeniKonu ? '☑' : '☐'} Yeni konu (öncekini unut)</Text>
                </Pressable>
                <View style={styles.yaz}>
                  <TextInput value={metin} onChangeText={setMetin} multiline placeholder="Ne değişsin? (web, sunucu, veritabanı…)" placeholderTextColor={J.soluk}
                    style={{ flex: 1, color: J.yazi, fontSize: 15, maxHeight: 140, paddingVertical: 8 }} />
                  <GonderBtn aktif={!!metin.trim() && !gonderiyor} yukleniyor={gonderiyor} onPress={gonder} />
                </View>
                {calisan && <Text style={[styles.soluk, { fontSize: 11, marginTop: 4 }]}>Önceki iş bitmeden gönderilen istek sıraya girer.</Text>}
              </View>
            )}
          </>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

// HUD ızgara çizgileri
function Izgara({ w, h }: { w: number; h: number }) {
  const ad = 34;
  if (!w || !h) return null;
  const yatay = Math.ceil(h / ad), dikey = Math.ceil(w / ad);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: yatay }, (_, i) => <View key={'y' + i} style={{ position: 'absolute', left: 0, right: 0, top: i * ad, height: 1, backgroundColor: 'rgba(34,211,238,0.05)' }} />)}
      {Array.from({ length: dikey }, (_, i) => <View key={'d' + i} style={{ position: 'absolute', top: 0, bottom: 0, left: i * ad, width: 1, backgroundColor: 'rgba(34,211,238,0.05)' }} />)}
    </View>
  );
}

// Onay kartı: HUD köşe çizgileri + bekliyorken tarama ışığı
// İlan özet penceresi: kaydırmalı fotoğraflar + bilgiler + "Tam detaya git"
function IlanOzetModal({ acik, kapat, detay }: { acik: { id: string; veri: any | null } | null; kapat: () => void; detay: (id: string) => void }) {
  const [genislik, setGenislik] = useState(0);
  const [fi, setFi] = useState(0);
  useEffect(() => { setFi(0); }, [acik?.id]);
  const v = acik?.veri;
  const fotolar: string[] = v?.fotograflar ?? [];
  const bilgi = v && !v.hata ? [
    v.tip, v.kategori, v.oda_sayisi, v.metrekare ? `${v.metrekare} m²` : null,
    v.bulundugu_kat ? `Kat: ${v.bulundugu_kat}` : null, v.kat_sayisi ? `${v.kat_sayisi} katlı` : null,
    v.bina_yasi ? `Bina yaşı: ${v.bina_yasi}` : null, v.banyo_sayisi ? `${v.banyo_sayisi} banyo` : null,
  ].filter(Boolean) : [];
  const ozellikler: string[] = (v?.ilan_ozellikler ?? []).map((x: any) => x.ozellikler?.ad).filter(Boolean);
  return (
    <Modal visible={!!acik} transparent animationType="fade" onRequestClose={kapat}>
      <Pressable style={styles.perde} onPress={kapat}>
        <Pressable style={[styles.popup, { padding: 0, overflow: 'hidden' }]} onPress={() => {}}>
          {!v ? (
            <View style={{ padding: 30, alignItems: 'center' }}><Orb boyut={60} durum="dusun" /></View>
          ) : v.hata ? (
            <Text style={[styles.govde, { padding: 20 }]}>İlan açılamadı.</Text>
          ) : (
            <ScrollView>
              <View onLayout={e => setGenislik(e.nativeEvent.layout.width)} style={{ backgroundColor: '#000' }}>
                {genislik > 0 && (fotolar.length ? (
                  <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}
                    onMomentumScrollEnd={e => setFi(Math.round(e.nativeEvent.contentOffset.x / genislik))}>
                    {fotolar.map((f, i) => (
                      <R2Image key={i} source={f} style={{ width: genislik, height: genislik * 0.72 }} resizeMode="cover" size="md" />
                    ))}
                  </ScrollView>
                ) : <View style={[styles.ilanBos, { width: genislik, height: genislik * 0.5 }]}><Text style={{ fontSize: 30 }}>🏠</Text></View>)}
                {fotolar.length > 1 && (
                  <Text style={[styles.mono, { position: 'absolute', bottom: 8, right: 10, fontSize: 11, color: '#fff', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' }]}>
                    {fi + 1}/{fotolar.length}
                  </Text>
                )}
                <Pressable onPress={kapat} hitSlop={10} style={{ position: 'absolute', top: 8, right: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontSize: 15 }}>✕</Text>
                </Pressable>
              </View>
              <View style={{ padding: 14, gap: 7 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Text style={[styles.mono, styles.soluk, { fontSize: 12 }]}>#{v.portfoy_no}</Text>
                  {v.durum !== 'Aktif' && <Text style={{ fontSize: 11, color: '#f87171', fontWeight: '700' }}>{v.durum}</Text>}
                  {v.musteri_gizle && <Text style={{ fontSize: 11, color: '#fbbf24', fontWeight: '700' }}>👁 Müşteriden gizli</Text>}
                </View>
                <Text style={[styles.govde, { fontSize: 17, fontWeight: '800', lineHeight: 22 }]}>{v.baslik}</Text>
                <Text style={{ color: J.cyan, fontSize: 20, fontWeight: '800' }}>{fiyatYaz(v.fiyat)}</Text>
                <Text style={styles.soluk}>📍 {[v.mahalle, v.ilce, v.konum].filter(Boolean).join(', ')}</Text>
                {v.denize_mesafe_m != null && <Text style={[styles.govde, { fontSize: 13 }]}>🌊 Denize ~{v.denize_mesafe_m} m <Text style={styles.soluk}>(kuş uçuşu)</Text></Text>}
                {bilgi.length > 0 && <Text style={[styles.govde, { fontSize: 13 }]}>{bilgi.join(' · ')}</Text>}
                {ozellikler.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                    {ozellikler.map(o => <Text key={o} style={styles.ozellik}>{o}</Text>)}
                  </View>
                )}
                {!!v.aciklama && <Text style={[styles.soluk, { lineHeight: 19 }]} numberOfLines={8}>{v.aciklama}</Text>}
                <Pressable onPress={() => detay(v.id)} style={[styles.btn, { backgroundColor: '#34d399', borderColor: '#34d399', alignItems: 'center', marginTop: 6, paddingVertical: 11 }]}>
                  <Text style={[styles.btnYazi, { color: '#03121a' }]}>Tam detaya git →</Text>
                </Pressable>
              </View>
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function HudKart({ renk, tara, soluk, children }: { renk: string; tara: boolean; soluk: boolean; children: ReactNode }) {
  const [h, setH] = useState(0);
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!tara || !h) return;
    const a = donen(v, 3200);
    a.start();
    return () => a.stop();
  }, [tara, h, v]);
  const k = 12, t = 2;
  const kose = (pos: any) => <View style={[{ position: 'absolute', backgroundColor: renk }, pos]} />;
  return (
    <View onLayout={e => setH(e.nativeEvent.layout.height)}
      style={{ marginTop: 10, padding: 12, borderRadius: 6, borderWidth: 1, borderColor: renk + '4d', backgroundColor: renk + '14', overflow: 'hidden', opacity: soluk ? 0.55 : 1 }}>
      {tara && h > 0 && (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: 0, right: 0, top: 0, height: h * 0.4,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-h * 0.4, h] }) }],
        }}>
          <LinearGradient colors={['transparent', renk + '22', 'transparent']} style={{ flex: 1 }} />
        </Animated.View>
      )}
      {kose({ left: 0, top: 0, width: k, height: t })}{kose({ left: 0, top: 0, width: t, height: k })}
      {kose({ right: 0, top: 0, width: k, height: t })}{kose({ right: 0, top: 0, width: t, height: k })}
      {kose({ left: 0, bottom: 0, width: k, height: t })}{kose({ left: 0, bottom: 0, width: t, height: k })}
      {kose({ right: 0, bottom: 0, width: k, height: t })}{kose({ right: 0, bottom: 0, width: t, height: k })}
      {children}
    </View>
  );
}

// "Analiz ediyorum…" nabız
function Nabiz({ children }: { children: ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 700, useNativeDriver: true }),
    ]));
    a.start();
    return () => a.stop();
  }, [v]);
  return <Animated.View style={{ opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }}>{children}</Animated.View>;
}

// Gönder: yazı varken nefes alan cyan buton
function GonderBtn({ aktif, yukleniyor, onPress }: { aktif: boolean; yukleniyor: boolean; onPress: () => void }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!aktif) { v.setValue(0); return; }
    const a = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 1000, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 1000, useNativeDriver: true }),
    ]));
    a.start();
    return () => a.stop();
  }, [aktif, v]);
  return (
    <Pressable onPress={onPress} disabled={!aktif}>
      <Animated.View style={{ opacity: aktif || yukleniyor ? 1 : 0.4, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] }}>
        <LinearGradient colors={['#67e8f9', '#22d3ee', '#0ea5e9']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={{ width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
          {yukleniyor ? <ActivityIndicator color="#03121a" /> : <Text style={{ color: '#03121a', fontSize: 16, fontWeight: '800' }}>➤</Text>}
        </LinearGradient>
      </Animated.View>
    </Pressable>
  );
}

// Harfleri karıştırıp yerine oturtan başlık
function Karistir({ metin }: { metin: string }) {
  const [g, setG] = useState(metin);
  useEffect(() => {
    const harf = 'ABCDEFGHIJKLMNOPRSTUVYZ0123456789#%&';
    let i = 0;
    const t = setInterval(() => {
      i += Math.max(1, metin.length / 14);
      setG(metin.split('').map((c, j) => (j < i || c === ' ' || c === ',') ? c : harf[Math.floor(Math.random() * harf.length)]).join(''));
      if (i >= metin.length) clearInterval(t);
    }, 40);
    return () => clearInterval(t);
  }, [metin]);
  return <>{g}</>;
}

function grupAdi(iso: string) {
  const d = new Date(iso);
  const b = new Date(); b.setHours(0, 0, 0, 0);
  const fark = Math.round((b.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
  return fark <= 0 ? 'Bugün' : fark === 1 ? 'Dün' : fark < 7 ? 'Son 7 gün' : 'Daha eski';
}

const styles = StyleSheet.create({
  ekran: { flex: 1, backgroundColor: '#05080f' },
  ust: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9,
    borderBottomWidth: 1, borderBottomColor: J.cizgi,
  },
  ustBtn: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(34,211,238,0.08)', borderWidth: 1, borderColor: 'rgba(34,211,238,0.25)' },
  logo: { fontFamily: MONO, fontSize: 13, fontWeight: '800', letterSpacing: 4, color: '#fff', textShadowColor: 'rgba(34,211,238,0.8)', textShadowRadius: 10 },
  nokta: { width: 7, height: 7, borderRadius: 4, shadowOpacity: 0.9, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } },
  mono: { fontFamily: MONO },
  balonBen: {
    alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: 'rgba(8,34,48,0.92)',
    borderWidth: 1, borderColor: 'rgba(34,211,238,0.45)',
    shadowColor: '#000', shadowOpacity: 0.75, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 6,
    paddingVertical: 9, paddingHorizontal: 13, borderRadius: 14, borderBottomRightRadius: 4,
  },
  jEtiket: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4, marginLeft: 2 },
  balonJarvis: {
    backgroundColor: 'rgba(4,9,17,0.9)', borderWidth: 1, borderColor: J.cizgi, borderLeftWidth: 2, borderLeftColor: J.cyan,
    shadowColor: '#000', shadowOpacity: 0.8, shadowRadius: 18, shadowOffset: { width: 0, height: 0 }, elevation: 6,
    paddingVertical: 10, paddingHorizontal: 13, borderRadius: 14, borderTopLeftRadius: 4,
  },
  saat: { fontSize: 10.5, color: '#4d6a80', paddingLeft: 4, marginTop: 4 },
  kartDurum: { fontSize: 9, fontWeight: '700', letterSpacing: 1.2, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1, borderRadius: 4 },
  bos: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 16, alignItems: 'center', gap: 10 },
  bosBaslik: { fontFamily: MONO, fontSize: 17, fontWeight: '800', letterSpacing: 3, color: '#fff', textShadowColor: 'rgba(0,0,0,0.95)', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  ornek: { paddingVertical: 8, paddingHorizontal: 13, borderRadius: 999, backgroundColor: 'rgba(10,22,38,0.8)', borderWidth: 1, borderColor: 'rgba(34,211,238,0.25)' },
  asagi: {
    position: 'absolute', right: 16, bottom: 12, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(7,13,24,0.92)', borderWidth: 1, borderColor: 'rgba(34,211,238,0.45)',
  },
  yazAlan: { padding: 10, borderTopWidth: 1, borderTopColor: J.cizgi, backgroundColor: 'rgba(5,9,16,0.98)' },
  secIlan: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 5, paddingHorizontal: 8, marginBottom: 6, borderRadius: 10,
    borderWidth: 1, borderColor: 'rgba(34,211,238,0.35)', backgroundColor: 'rgba(34,211,238,0.08)' },
  ilanBtn: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginRight: 6,
    borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', backgroundColor: 'rgba(34,211,238,0.08)' },
  yaz: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingVertical: 5, paddingRight: 5, paddingLeft: 14, borderRadius: 16,
    backgroundColor: 'rgba(10,20,34,0.9)', borderWidth: 1, borderColor: 'rgba(34,211,238,0.22)',
    shadowColor: J.cyan, shadowOpacity: 0, shadowRadius: 12, shadowOffset: { width: 0, height: 0 },
  },
  yan: { width: '82%', maxWidth: 340, backgroundColor: 'rgba(7,13,24,0.98)', borderRightWidth: 1, borderRightColor: J.cizgi },
  yeniBtn: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(34,211,238,0.45)', backgroundColor: 'rgba(34,211,238,0.12)', alignItems: 'center' },
  grup: { fontSize: 10, fontWeight: '700', letterSpacing: 1.5, color: '#4d6a80', paddingTop: 12, paddingBottom: 4, paddingHorizontal: 8 },
  sohbetSatir: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 8, marginBottom: 2 },
  aktifCizgi: { position: 'absolute', left: 0, top: 7, bottom: 7, width: 2, borderRadius: 2, backgroundColor: J.cyan },
  soluk: { fontSize: 13, color: J.soluk },
  govde: { fontSize: 14, color: J.yazi, lineHeight: 20 },
  rk: { borderRadius: 12, borderWidth: 1, borderColor: 'rgba(125,211,252,0.16)', backgroundColor: 'rgba(5,11,20,0.9)', padding: 12, gap: 6,
    shadowColor: '#000', shadowOpacity: 0.7, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 5 },
  rkBas: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rkBaslik: { flex: 1, fontSize: 11.5, fontWeight: '800', letterSpacing: 1.3, color: '#7dd3fc' },
  rkSayi: { fontSize: 20, fontWeight: '800', color: '#fff' },
  rkSatir: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, borderTopWidth: 1, borderTopColor: 'rgba(125,211,252,0.08)' },
  rkLink: { color: J.mavi, fontWeight: '700' },
  satisBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', backgroundColor: 'rgba(10,22,38,0.8)' },
  satisBtnYazi: { color: '#bfefff', fontWeight: '600', fontSize: 13 },
  isKart: { padding: 11, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(125,211,252,0.14)', backgroundColor: 'rgba(255,255,255,0.025)', gap: 4 },
  isKartSimdi: { borderColor: 'rgba(251,191,36,0.45)', backgroundColor: 'rgba(251,191,36,0.05)' },
  isGrup: { fontSize: 11, fontWeight: '800', letterSpacing: 1.5, color: J.soluk, marginTop: 12, marginBottom: 2 },
  isRozet: { fontSize: 11, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(251,191,36,0.15)', color: '#fbbf24' },
  ilanSatir: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 6, marginTop: 4, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(125,211,252,0.12)', backgroundColor: 'rgba(255,255,255,0.02)' },
  ilanSatirFoto: { width: 64, height: 46, borderRadius: 6 },
  ilanBos: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.05)' },
  ilanBaslik: { fontSize: 13, fontWeight: '700', color: J.yazi, lineHeight: 17 },
  ilanKart: { width: 150, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(125,211,252,0.18)', backgroundColor: 'rgba(255,255,255,0.03)' },
  ilanKartFoto: { width: 150, height: 96 },
  ozellik: { fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(56,189,248,0.1)', color: '#7dd3fc', borderWidth: 1, borderColor: 'rgba(56,189,248,0.25)' },
  input: {
    borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', borderRadius: Radius.md, padding: 10,
    color: J.yazi, backgroundColor: 'rgba(3,10,20,0.85)', fontSize: 15,
  },
  btn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1 },
  btnYazi: { fontSize: 13, fontWeight: '700' },
  perde: { flex: 1, backgroundColor: 'rgba(0,4,10,0.75)', justifyContent: 'center', padding: 16 },
  popup: {
    backgroundColor: '#08101c', borderRadius: 14, maxHeight: '85%',
    borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', overflow: 'hidden',
  },
  popupUst: {
    flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14,
    borderBottomWidth: 1, borderBottomColor: J.cizgi,
  },
  ikonBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: 'rgba(34,211,238,0.1)', borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', alignItems: 'center', justifyContent: 'center' },
  etiket: { fontSize: 11, fontWeight: '600', color: '#cfe8f5', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  bolum: { fontSize: 11, fontWeight: '800', color: J.cyan, letterSpacing: 1.5, marginBottom: 6 },
  satir: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, backgroundColor: 'rgba(255,255,255,0.03)', borderWidth: 1, borderColor: J.cizgi, borderRadius: 8, marginBottom: 6 },
  istek: { padding: 10, borderRadius: 8, borderWidth: 1, borderColor: J.cizgi, borderLeftWidth: 3, borderLeftColor: J.cyan, backgroundColor: 'rgba(255,255,255,0.03)', marginBottom: 6 },
  not: { padding: 10, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(234,179,8,0.3)', backgroundColor: 'rgba(234,179,8,0.08)', marginBottom: 6 },
});


// ── 📋 Açık İşler Defteri ── (web: ilan-web/app/panel/jarvis/page.tsx AcikIslerPanel)
// Hatırlatmayı DB yapar (pg_cron acik_is_tara; 22-08 sessiz; kapatılmazsa her 1 saat; 19:00 akşam özeti).
type AcikIs = {
  id: string; baslik: string; hedef_tarih: string | null; sonraki_hatirlatma: string | null;
  ertelenme_sayisi: number; son_mesaj: string | null; eski_toplu: boolean; musteri_id: string | null;
  musteriler: { ad: string; soyad: string | null } | null;
};

function acikIsZaman(g: AcikIs): { t: Date | null; saatsiz: boolean } {
  if (g.sonraki_hatirlatma) return { t: new Date(g.sonraki_hatirlatma), saatsiz: false };
  if (!g.hedef_tarih) return { t: null, saatsiz: true };
  const t = new Date(g.hedef_tarih);
  const saatsiz = (t.getHours() === 0 && t.getMinutes() === 0) || (t.getUTCHours() === 0 && t.getUTCMinutes() === 0);
  return { t, saatsiz };
}

function acikIsZamanYaz(g: AcikIs) {
  const { t, saatsiz } = acikIsZaman(g);
  if (!t) return 'Tarihsiz';
  const bugun = new Date();
  const yarin = new Date(Date.now() + 86400000);
  const saat = saatsiz ? '' : ' ' + t.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (t.toDateString() === bugun.toDateString()) return 'Bugün' + saat + (!saatsiz && t < bugun ? ' (geçti)' : '');
  if (t.toDateString() === yarin.toDateString()) return 'Yarın' + saat;
  if (t < bugun) {
    const n = Math.max(1, Math.round((bugun.getTime() - t.getTime()) / 86400000));
    return `${n} gün önce (${t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })})`;
  }
  return t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' }) + saat;
}

// Müşteri penceresindeki numara: basınca WhatsApp sohbeti (boş mesaj)
function WpNumara({ tel }: { tel: string }) {
  const no = tel.replace(/\D/g, '').replace(/^0+/, '');
  return (
    <Pressable hitSlop={8} onPress={() => Linking.openURL(`whatsapp://send?phone=${no}`).catch(() => Linking.openURL(`https://wa.me/${no}`))}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: '#25D366' }}>💬 {tel}</Text>
    </Pressable>
  );
}

function AcikIslerModal({ acik, kapat, musteriAc, sayiDegisti }: {
  acik: boolean; kapat: () => void; musteriAc: (id: string) => void; sayiDegisti: (n: number) => void;
}) {
  const [liste, setListe] = useState<AcikIs[] | null>(null);
  const [eskiAcik, setEskiAcik] = useState(false);
  const [mesgul, setMesgul] = useState<string | null>(null);

  const yukle = useCallback(async () => {
    const { data } = await supabase.from('musteri_gorevler')
      .select('id, baslik, hedef_tarih, sonraki_hatirlatma, ertelenme_sayisi, son_mesaj, eski_toplu, musteri_id, musteriler(ad, soyad)')
      .eq('tamamlandi', false).order('hedef_tarih', { ascending: true, nullsFirst: false }).limit(300);
    const l = (data ?? []) as unknown as AcikIs[];
    setListe(l);
    sayiDegisti(l.length);
  }, [sayiDegisti]);
  useEffect(() => { if (acik) yukle(); }, [acik, yukle]);

  async function islem(id: string, p: string) {
    setMesgul(id);
    const { error } = await supabase.rpc('acik_is_islem', { p_gorev: id, p_islem: p });
    if (error) Alert.alert('Yapılamadı', error.message);
    await yukle();
    setMesgul(null);
  }
  async function toplu(p: 'yarina_al' | 'eski_kapat') {
    setMesgul(p);
    const { error } = await supabase.rpc('acik_is_toplu', { p_islem: p });
    if (error) Alert.alert('Yapılamadı', error.message);
    await yukle();
    setMesgul(null);
  }

  const gunSonu = new Date(); gunSonu.setHours(23, 59, 59, 999);
  const simdi = new Date();
  const l = liste ?? [];
  const eski = l.filter(g => g.eski_toplu);
  const aktif = l.filter(g => !g.eski_toplu);
  const bugun = aktif.filter(g => { const { t } = acikIsZaman(g); return !!t && t <= gunSonu; });
  const ileride = aktif.filter(g => { const { t } = acikIsZaman(g); return !!t && t > gunSonu; });
  const tarihsiz = aktif.filter(g => !acikIsZaman(g).t);

  const btn = (renk: string, dolu = false) => [styles.btn, { borderColor: renk, paddingVertical: 6, paddingHorizontal: 10 }, dolu && { backgroundColor: renk }];
  const satir = (g: AcikIs) => {
    const ad = g.musteriler ? [g.musteriler.ad, g.musteriler.soyad].filter(Boolean).join(' ') : null;
    const ek = (g.son_mesaj ?? '').split('\n').slice(1).map(x => x.replace(/\[ilan:\s*#?(\d+)\]/g, '#$1')).filter(Boolean);
    const { t } = acikIsZaman(g);
    const gecti = !!t && t <= simdi && !g.eski_toplu;
    return (
      <View key={g.id} style={[styles.isKart, gecti && styles.isKartSimdi]}>
        <Text style={[styles.govde, { fontSize: 14 }]}>
          {g.musteri_id && ad ? <Text style={{ color: J.mavi, fontWeight: '700' }} onPress={() => musteriAc(g.musteri_id!)}>{ad} 👁  </Text> : null}
          <Text style={{ fontWeight: '700' }}>{g.baslik}</Text>
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[styles.soluk, { fontSize: 12 }]}>🗓 {acikIsZamanYaz(g)}</Text>
          {g.ertelenme_sayisi > 0 && <Text style={styles.isRozet}>↻ {g.ertelenme_sayisi}</Text>}
        </View>
        {ek.map((x, i) => <Text key={i} style={{ fontSize: 12.5, color: x.includes('vazgeç') ? '#fbbf24' : '#a5f3fc' }}>{x}</Text>)}
        {!ek.length && g.ertelenme_sayisi >= 3 && <Text style={{ fontSize: 12.5, color: '#fbbf24' }}>{g.ertelenme_sayisi} kez erteledin, vazgeçelim mi?</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          <Pressable disabled={mesgul === g.id} onPress={() => islem(g.id, 'yapildi')} style={btn('#34d399', true)}><Text style={[styles.btnYazi, { color: '#03121a' }]}>✓ Yaptım</Text></Pressable>
          <Pressable disabled={mesgul === g.id} onPress={() => islem(g.id, 'saat')} style={btn(J.mavi)}><Text style={[styles.btnYazi, { color: J.mavi }]}>⏰ 1 saat</Text></Pressable>
          <Pressable disabled={mesgul === g.id} onPress={() => islem(g.id, 'aksam')} style={btn(J.mavi)}><Text style={[styles.btnYazi, { color: J.mavi }]}>🌙 Akşam</Text></Pressable>
          <Pressable disabled={mesgul === g.id} onPress={() => islem(g.id, 'vazgec')} style={btn(J.soluk)}><Text style={[styles.btnYazi, { color: J.soluk }]}>✕ Vazgeç</Text></Pressable>
        </View>
      </View>
    );
  };

  return (
    <Modal visible={acik} transparent animationType="fade" onRequestClose={kapat}>
      <Pressable style={styles.perde} onPress={kapat}>
        <Pressable style={[styles.popup, { maxHeight: '88%' }]} onPress={() => {}}>
          <View style={styles.popupUst}>
            <Text style={[styles.govde, { flex: 1, fontSize: 16, fontWeight: '800' }]}>📋 Açık İşler {liste ? `(${l.length})` : ''}</Text>
            {bugun.length > 0 && (
              <Pressable disabled={mesgul === 'yarina_al'} onPress={() => toplu('yarina_al')} style={btn(J.mavi)}>
                <Text style={[styles.btnYazi, { color: J.mavi, fontSize: 12 }]}>Bugünküleri yarına al</Text>
              </Pressable>
            )}
            <Pressable onPress={kapat} hitSlop={8}><Text style={[styles.soluk, { fontSize: 20 }]}>✕</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 14, paddingTop: 2, gap: 8 }}>
            {!liste ? <Text style={styles.soluk}>Yükleniyor…</Text> : !l.length ? <Text style={styles.soluk}>Açık iş yok 🎉</Text> : null}
            {bugun.length > 0 && <Text style={styles.isGrup}>BUGÜN VE GEÇENLER ({bugun.length})</Text>}
            {bugun.map(satir)}
            {ileride.length > 0 && <Text style={styles.isGrup}>İLERİDE ({ileride.length})</Text>}
            {ileride.map(satir)}
            {tarihsiz.length > 0 && <Text style={styles.isGrup}>TARİHSİZ ({tarihsiz.length})</Text>}
            {tarihsiz.map(satir)}
            {eski.length > 0 && (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
                  <Text style={[styles.isGrup, { marginTop: 0, flex: 1 }]} onPress={() => setEskiAcik(v => !v)}>
                    {eskiAcik ? '▾' : '▸'} ESKİ AÇIK İŞLER ({eski.length})
                  </Text>
                  <Pressable disabled={mesgul === 'eski_kapat'} style={btn(J.soluk)}
                    onPress={() => Alert.alert('Eski işler', 'Eski açık işlerin hepsi "vazgeçildi" olarak kapatılsın mı?', [
                      { text: 'İptal', style: 'cancel' }, { text: 'Kapat', style: 'destructive', onPress: () => toplu('eski_kapat') }])}>
                    <Text style={[styles.btnYazi, { color: J.soluk, fontSize: 11 }]}>Hepsini kapat</Text>
                  </Pressable>
                </View>
                {eskiAcik && eski.map(satir)}
              </>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}


// ── 🏠 Jarvis rapor ekranı (yeni sohbet açılışı) ── tek RPC jarvis_ozet(), 0 token
// 🛡 Nöbetçi + 💡 Satış fırsatları (satis_tara K1/K2 + nobet_tara K3/K5/K7/K13/SYS, saatlik, 0 token)
// Web karşılığı: ilan-web/app/panel/jarvis/page.tsx SatisFirsatlari. Taslak gizli ("✍️ Mesaj hazırla"); WhatsApp'ta aç = gönderildi.
// "Jarvis'e yaz": sonucu ya da itirazı kural açıklamasıyla Jarvis'e iletir (öneri listeden kalkar). "ℹ️ Neden?" kuralı açıklar.
// Nöbetçi kart metni: müşteri adları (önünde #etiket) → müşteri popup; "#1620" ilan no'ları → ilan popup (renk/stil değişmez).
// Sayı/harf içindeki eşleşmeler atlanır. Web: ilan-web JarvisSohbet.tsx nobetMetin
function nobetMetin(t: string, list: { id: string; ad: string }[] | undefined, etk: Record<string, string>, ilanNo: Record<string, string>,
  mAc: (id: string) => void, iAc: (id: string) => void, link?: object): ReactNode {
  const ads = (list ?? []).filter(m => m?.ad).sort((a, b) => b.ad.length - a.ad.length);
  const kalip = [...ads.map(m => m.ad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '#\\d{3,6}'];
  const p = t.split(new RegExp('(' + kalip.join('|') + ')', 'g'));
  const harf = (c?: string) => !!c && /[0-9A-Za-zÇĞİÖŞÜçğıöşü]/.test(c);
  return p.map((x, i) => {
    if (i % 2 === 0 || !x) return x;
    if (/^#\d+$/.test(x)) {
      const id = ilanNo[x.slice(1)];
      if (!id || harf(p[i + 1]?.[0])) return x;
      return <Text key={i} onPress={() => iAc(id)} style={link}>{x}</Text>;
    }
    const m = ads.find(y => y.ad === x);
    if (!m || harf(p[i - 1]?.slice(-1)) || harf(p[i + 1]?.[0])) return x;
    const e2 = etk[m.id];
    return <Text key={i} onPress={() => mAc(m.id)} style={link}>{e2 && e2 !== m.ad ? `#${e2} ` : ''}{x}</Text>;
  });
}
type NobetKural = { kod: string; ad: string; aciklama: string; aktif: boolean; oneri30: number; atlandi30: number };
const kuralKod = (k: string) => (k === 'K2' ? 'K1' : k);
const gunAy = (t: string) => new Date(t).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
function SatisFirsatlari({ musteriAc, ilanAc, komut }: { musteriAc: (id: string) => void; ilanAc: (id: string, donus?: () => void) => void; komut: (t: string) => void }) {
  const [liste, setListe] = useState<any[]>([]);
  const [toplam, setToplam] = useState(0); // bekleyen tüm kartlar (ekrandaki değil)
  const [adet, setAdet] = useState(20); // ekrandaki kutu (müşteri) sayısı
  const [atlaSor, setAtlaSor] = useState<string | null>(null); // "Hepsini atla" ikinci dokunuş bekliyor
  const [ertSec, setErtSec] = useState<{ id: string; t: Date } | null>(null); // 🕐 saat seçilen kart
  const [ertHata, setErtHata] = useState<string | null>(null);
  const [kurallar, setKurallar] = useState<Record<string, NobetKural>>({});
  const [metin, setMetin] = useState<Record<string, string>>({});
  const [taslakAcik, setTaslakAcik] = useState<Record<string, boolean>>({});
  const [neden, setNeden] = useState<Record<string, boolean>>({});
  const [jv, setJv] = useState<Record<string, string>>({});
  const [jvIlan, setJvIlan] = useState<Record<string, SecIlan>>({}); // kart → 🏠 seçilen ilan
  useEffect(() => {
    const f = (kartId: string, i: SecIlan) => setJvIlan(m => ({ ...m, [kartId]: i }));
    ilanSecDinleyici.add(f);
    return () => { ilanSecDinleyici.delete(f); };
  }, []);
  const [kuralAcik, setKuralAcik] = useState(false);
  const [ilanNo, setIlanNo] = useState<Record<string, string>>({});
  const [etk, setEtk] = useState<Record<string, string>>({});
  const [akis, setAkis] = useState<{ id: string; ad: string; odak: string[] } | null>(null);
  const [kartAcik, setKartAcik] = useState<string | null>(null);
  const [kartGizli, setKartGizli] = useState(false);
  const odakOf = (o: any): string[] => [...((o.veri?.nolar ?? []) as string[]).map(n => ilanNo[n]).filter(Boolean), o.ilan_id].filter(Boolean);
  const akisAc = (o: any) => setAkis({ id: o.musteri_id, ad: [o.musteriler?.ad, o.musteriler?.soyad].filter(Boolean).join(' '), odak: odakOf(o) });
  // Kart penceresinden: ilan → pencere gizlenir, ilan kapanınca geri gelir (iOS iki Modal açmaz); müşteri → pencere kapanır
  const kartIlan = (id: string) => { setKartGizli(true); setTimeout(() => ilanAc(id, () => setKartGizli(false)), 350); };
  const kartMusteri = (id: string) => { setKartAcik(null); setTimeout(() => musteriAc(id), 350); };
  const yukle = useCallback(async () => {
    const [{ data, count, error }, { data: k }] = await Promise.all([
      supabase.from('satis_onerileri')
        .select('id, kural, baslik, gerekce, taslak, veri, created_at, ertele_at, musteri_id, ilan_id, musteriler(ad, soyad, telefon, etiketler), ilanlar(portfoy_no, fotograflar)', { count: 'exact' })
        .eq('durum', 'bekliyor').or(`ertele_at.is.null,ertele_at.lte."${new Date().toISOString()}"`)
        .order('ertele_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).order('id').limit(1000),
      supabase.rpc('nobet_kural_istatistik'),
    ]);
    if (error) return;
    setListe(data ?? []);
    setToplam(count ?? data?.length ?? 0);
    setKurallar(Object.fromEntries(((k ?? []) as NobetKural[]).map(x => [x.kod, x])));
    // #ilan no → id, müşteri id → #etiket
    const nolar = new Set<string>(); const mids = new Set<string>();
    for (const o of data ?? []) {
      for (const m of `${o.baslik ?? ''} ${o.gerekce ?? ''}`.matchAll(/#(\d{3,6})/g)) nolar.add(m[1]);
      for (const m of o.veri?.musteriler ?? []) if (m?.id) mids.add(m.id);
    }
    const [{ data: il }, { data: mu }] = await Promise.all([
      nolar.size ? supabase.from('ilanlar').select('id, portfoy_no').in('portfoy_no', [...nolar]) : Promise.resolve({ data: [] as any[] }),
      mids.size ? supabase.from('musteriler').select('id, etiketler').in('id', [...mids]) : Promise.resolve({ data: [] as any[] }),
    ]);
    setIlanNo(Object.fromEntries((il ?? []).map((x: any) => [String(x.portfoy_no), x.id])));
    setEtk(Object.fromEntries([...(data ?? []).filter((o: any) => o.musteri_id).map((o: any) => ({ id: o.musteri_id, etiketler: o.musteriler?.etiketler })), ...(mu ?? [])].filter((x: any) => x.etiketler).map((x: any) => [x.id, String(x.etiketler).trim()])));
  }, []);
  useFocusEffect(useCallback(() => { yukle(); }, [yukle]));
  useEffect(() => {
    nobetDinleyiciler.add(yukle);
    return () => { nobetDinleyiciler.delete(yukle); };
  }, [yukle]);
  const jarvisYaz = async (o: any) => {
    const y = (jv[o.id] ?? '').trim();
    if (!y) return;
    const ad = [o.musteriler?.ad, o.musteriler?.soyad].filter(Boolean).join(' ');
    const no = o.ilanlar?.portfoy_no ? ` ilan #${o.ilanlar.portfoy_no}` : '';
    const kr = kurallar[kuralKod(o.kural)];
    const sec = jvIlan[o.id];
    await karar(o.id, 'jarvis');
    komut((sec ? `[ilan:${sec.no}] ` : '') + `[satış önerisi ${o.kural}${kr ? ` — ${kr.ad}: ${kr.aciklama}` : ''}; neden: ${o.gerekce ?? ''}${no}: ${o.baslik}]`
      + (o.musteri_id ? ` [müşteri: ${o.musteri_id} ${ad}]` : '') + ` ${y}`);
  };
  const kararlar = async (ids: string[], durum: 'gonderildi' | 'atlandi' | 'jarvis') => {
    setListe(l => l.filter(x => !ids.includes(x.id)));
    setToplam(t => Math.max(0, t - ids.length));
    const r = await Promise.all(ids.map(id => supabase.rpc('satis_oneri_karar', { p_id: id, p_durum: durum })));
    if (liste.length <= ids.length || r.some(x => x.error)) yukle(); // ekrandakiler bitti ya da yazılamayan var
  };
  const karar = (id: string, durum: 'gonderildi' | 'atlandi' | 'jarvis') => kararlar([id], durum);
  // Müşteri kutusu: bekleyen kartları eskiden yeniye bir arada. Kutular en yeni karta (ya da erteleme vaktine) göre; müşterisiz kart tek durur.
  const gruplar = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const o of liste) { const k = o.musteri_id ?? o.id; m.set(k, [...(m.get(k) ?? []), o]); }
    const son = (o: any) => new Date(o.ertele_at ?? o.created_at).getTime();
    return [...m.entries()].map(([k, l]) => ({ k, son: Math.max(...l.map(son)), l: l.sort((a, b) => a.created_at.localeCompare(b.created_at)) }))
      .sort((a, b) => b.son - a.son);
  }, [liste]);
  // Toplu cevap: tek komut, bütün kartlar içinde; hangisinin kapanacağına Jarvis karar verir (açık diğer kartları sunucu da ekler)
  const topluYaz = async (g: { k: string; l: any[] }) => {
    const y = (jv[g.k] ?? '').trim();
    if (!y) return;
    const o = g.l[g.l.length - 1];
    const ad = [o.musteriler?.ad, o.musteriler?.soyad].filter(Boolean).join(' ');
    const kr = kurallar[kuralKod(o.kural)];
    const sec = jvIlan[g.k];
    const hepsi = g.l.map(x => `${gunAy(x.created_at)} ${x.kural} ${x.baslik}${x.ilanlar?.portfoy_no && !String(x.baslik).includes(x.ilanlar.portfoy_no) ? ` (ilan #${x.ilanlar.portfoy_no})` : ''}`.replace(/[[\]]/g, '')).join('\n');
    setJv(m => ({ ...m, [g.k]: '' }));
    await kararlar(g.l.map(x => x.id), 'jarvis');
    komut((sec ? `[ilan:${sec.no}] ` : '') + `[satış önerisi ${o.kural}${kr ? ` — ${kr.ad}: ${kr.aciklama}` : ''}; neden: danışman ${g.l.length} karta birden cevap veriyor:\n${hepsi}] [müşteri: ${o.musteri_id} ${ad}] ${y}`);
  };
  const topluErtele = async (g: { k: string; l: any[] }) => {
    setErtHata(null);
    const r = await Promise.all(g.l.map(x => supabase.rpc('satis_oneri_ertele', { p_id: x.id, p_zaman: null })));
    if (r.some(x => x.error)) setErtHata(g.k);
    yukle();
  };
  // Ertele: zaman yoksa sunucu 1 saat verir (22-08 → 08:00); vakti gelince bildirim gider, kart en üste döner
  const ertele = async (id: string, t?: Date) => {
    setErtHata(null);
    const { error } = await supabase.rpc('satis_oneri_ertele', { p_id: id, p_zaman: t ? t.toISOString() : null });
    if (error) { setErtHata(id); return; }
    setErtSec(null); setKartAcik(null);
    setListe(l => l.filter(x => x.id !== id));
    setToplam(n => Math.max(0, n - 1));
    if (liste.length <= 1) yukle();
  };
  // Kart gövdesi: ana sayfada (tam=false) ve karta basınca açılan pencerede (tam=true, altta "Ne yapıyor?" yorumu)
  const kart = (o: any, tam: boolean) => {
    const iAc = tam ? kartIlan : (id: string) => ilanAc(id);
    const mAc = tam ? kartMusteri : musteriAc;
        const t = metin[o.id] ?? o.taslak;
        const tel = String(o.musteriler?.telefon ?? '').replace(/\D/g, '').replace(/^0/, '');
        const kapak = o.ilanlar?.fotograflar?.[0];
        const kr = kurallar[kuralKod(o.kural)];
        const sistem = o.kural === 'SYS';
        return (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {kapak ? (
                <Pressable onPress={() => o.ilan_id && iAc(o.ilan_id)}>
                  <R2Image source={kapak} style={{ width: 60, height: 46, borderRadius: 6 }} resizeMode="cover" size="sm" />
                </Pressable>
              ) : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.mono, { fontSize: 10.5, fontWeight: '700', color: sistem ? '#f87171' : '#fbbf24', marginBottom: 2 }]}>
                  {sistem ? '⚙️' : o.kural === 'K1' || o.kural === 'K2' ? '💡' : '🛡'} {o.kural}{kr ? ` · ${kr.ad.toLocaleUpperCase('tr-TR')}` : ''}
                </Text>
                <Text style={[styles.govde, { fontSize: 14, fontWeight: '700' }]}>
                  {o.musteri_id && o.musteriler?.ad && !String(o.baslik).includes(o.musteriler.ad) ? <>
                    <Text style={styles.rkLink} onPress={() => mAc(o.musteri_id)}>{etk[o.musteri_id] && etk[o.musteri_id] !== o.musteriler.ad ? `#${etk[o.musteri_id]} ` : ''}{o.musteriler.ad}</Text> · </> : null}
                  {nobetMetin(o.baslik, [...(o.musteri_id && o.musteriler?.ad ? [{ id: o.musteri_id, ad: o.musteriler.ad }] : []), ...(o.veri?.musteriler ?? [])],
                    etk, ilanNo, mAc, iAc, styles.rkLink)}
                </Text>
                {!!o.gerekce && <Text style={[styles.soluk, { fontSize: 12, marginTop: 2 }]}>
                  {nobetMetin(o.gerekce, o.veri?.musteriler, etk, ilanNo, mAc, iAc)}</Text>}
                {neden[o.id] && kr && (
                  <View style={{ marginTop: 6, padding: 8, borderRadius: 8, backgroundColor: 'rgba(56,189,248,0.08)', borderWidth: 1, borderColor: 'rgba(56,189,248,0.25)' }}>
                    <Text style={[styles.govde, { fontSize: 12 }]}><Text style={{ fontWeight: '700' }}>Kural {kr.kod} — {kr.ad}:</Text> {kr.aciklama}</Text>
                    <Text style={[styles.soluk, { fontSize: 11.5, marginTop: 3 }]}>Son 30 gün: {kr.oneri30} öneri, {kr.atlandi30} atlandı. Katılmıyorsan aşağıya yaz ("bu kural saçma, şunu yap").</Text>
                  </View>
                )}
              </View>
            </View>
            {taslakAcik[o.id] && !sistem && <>
            <TextInput value={t} onChangeText={v => setMetin(m => ({ ...m, [o.id]: v }))} multiline
              style={{ color: J.yazi, fontSize: 14, lineHeight: 20, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', backgroundColor: 'rgba(3,10,20,0.8)', minHeight: 80, textAlignVertical: 'top' }} />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {tel ? (
                <Pressable onPress={() => { Linking.openURL(`whatsapp://send?phone=${tel}&text=${encodeURIComponent(t)}`).catch(() => Linking.openURL(`https://wa.me/${tel}?text=${encodeURIComponent(t)}`)); karar(o.id, 'gonderildi'); }}
                  style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#25D366' }}>
                  <Text style={{ color: '#04140a', fontWeight: '700', fontSize: 13 }}>WhatsApp'ta aç</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => karar(o.id, 'gonderildi')} style={styles.satisBtn}>
                  <Text style={styles.satisBtnYazi}>Gönderdim</Text>
                </Pressable>
              )}
              <Pressable onPress={() => { Clipboard.setStringAsync(t); }} style={styles.satisBtn}>
                <Text style={styles.satisBtnYazi}>Kopyala</Text>
              </Pressable>
            </View>
            </>}
            {jvIlan[o.id] && (
              <View style={[styles.secIlan, { marginBottom: 6 }]}>
                {jvIlan[o.id].foto ? <R2Image source={jvIlan[o.id].foto!} style={{ width: 44, height: 32, borderRadius: 6 }} resizeMode="cover" size="sm" /> : <Text>🏠</Text>}
                <Text numberOfLines={1} style={{ flex: 1, color: J.yazi, fontSize: 13 }}>
                  <Text style={{ fontWeight: '700' }}>#{jvIlan[o.id].no}</Text> <Text style={{ color: J.soluk }}>{jvIlan[o.id].baslik}</Text>
                </Text>
                <Pressable onPress={() => setJvIlan(m => { const n = { ...m }; delete n[o.id]; return n; })} hitSlop={8}><Text style={{ color: J.soluk, fontSize: 16 }}>✕</Text></Pressable>
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              {!sistem && (
                <Pressable onPress={() => { setKartAcik(null); ilanSecAc(o.id); }} hitSlop={6} style={[styles.ilanBtn, { marginRight: 0 }]}>
                  <Text style={{ fontSize: 17 }}>🏠</Text>
                </Pressable>
              )}
              <TextInput value={jv[o.id] ?? ''} onChangeText={v => setJv(m => ({ ...m, [o.id]: v }))}
                placeholder={sistem ? "Jarvis'e yaz…" : "Jarvis'e yaz: aradım, meşgul… / bu öneri yanlış çünkü…"} placeholderTextColor="#4d6a80"
                onSubmitEditing={() => jarvisYaz(o)} returnKeyType="send"
                style={{ flex: 1, color: J.yazi, fontSize: 14, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', backgroundColor: 'rgba(3,10,20,0.8)' }} />
              <Pressable onPress={() => jarvisYaz(o)} disabled={!(jv[o.id] ?? '').trim()} style={[styles.satisBtn, { opacity: (jv[o.id] ?? '').trim() ? 1 : 0.5 }]}>
                <Text style={styles.satisBtnYazi}>➤</Text>
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {!taslakAcik[o.id] && !sistem && !!o.taslak && (
                <Pressable onPress={() => setTaslakAcik(m => ({ ...m, [o.id]: true }))} style={styles.satisBtn}>
                  <Text style={styles.satisBtnYazi}>✍️ Mesaj hazırla</Text>
                </Pressable>
              )}
              {!!o.musteri_id && !sistem && !tam && (
                <Pressable onPress={() => akisAc(o)} style={styles.satisBtn}>
                  <Text style={styles.satisBtnYazi}>📊 Bakış akışı</Text>
                </Pressable>
              )}
              {!!kr && (
                <Pressable onPress={() => setNeden(m => ({ ...m, [o.id]: !m[o.id] }))} style={styles.satisBtn}>
                  <Text style={styles.satisBtnYazi}>ℹ️ Neden?</Text>
                </Pressable>
              )}
              <Pressable onPress={() => ertele(o.id)} style={styles.satisBtn}>
                <Text style={styles.satisBtnYazi}>⏰ 1 saat ertele</Text>
              </Pressable>
              <Pressable onPress={() => setErtSec(s => s?.id === o.id ? null : { id: o.id, t: new Date(Date.now() + 3600000) })} style={styles.satisBtn}>
                <Text style={styles.satisBtnYazi}>🕐 Saat seç</Text>
              </Pressable>
              <Pressable onPress={() => karar(o.id, 'atlandi')} style={[styles.satisBtn, { marginLeft: 'auto' }]}>
                <Text style={styles.satisBtnYazi}>{sistem ? 'Tamam' : 'Atla'}</Text>
              </Pressable>
            </View>
            {ertSec?.id === o.id && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                <DateTimePicker value={ertSec!.t} mode="datetime" locale="tr-TR" themeVariant="dark" minimumDate={new Date()}
                  onChange={(_, t) => { if (t) setErtSec({ id: o.id, t }); }} />
                <Pressable onPress={() => ertele(o.id, ertSec!.t)} style={styles.satisBtn}>
                  <Text style={styles.satisBtnYazi}>Ertele</Text>
                </Pressable>
              </View>
            )}
            {ertHata === o.id && <Text style={{ color: '#fca5a5', fontSize: 12.5 }}>Ertelenemedi. İleri bir saat seçip tekrar dene.</Text>}
            {tam && !!o.musteri_id && !sistem && (
              <View style={{ marginTop: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: J.cizgi }}>
                <Text style={{ fontWeight: '800', fontSize: 13, color: '#7dd3fc', marginBottom: 6 }}>📊 Ne yapıyor?</Text>
                <AkisIcerik musteriId={o.musteri_id} odak={odakOf(o)} ilanBas={kartIlan} />
              </View>
            )}
          </View>
        );
  };
  const acikKart = kartAcik ? liste.find(x => x.id === kartAcik) : null;
  const pencere = <NobetKurallarModal acik={kuralAcik} kapat={() => { setKuralAcik(false); yukle(); }} />;
  if (!liste.length) return (
    <View>
      <Text style={[styles.soluk, { fontSize: 12.5, textAlign: 'center' }]}>
        🛡 Nöbetçi: şu an öneri yok · <Text style={styles.rkLink} onPress={() => setKuralAcik(true)}>Kurallar</Text>
      </Text>
      {pencere}
    </View>
  );
  return (
    <View style={[styles.rk, { borderColor: 'rgba(251,191,36,0.45)' }]}>
      {pencere}
      {akis && <BakisAkisi musteriId={akis.id} ad={akis.ad} etiket={etk[akis.id]} odak={akis.odak} ilanAc={ilanAc}
        musteriAc={id => { setAkis(null); setTimeout(() => musteriAc(id), 350); }} kapat={() => setAkis(null)} />}
      <View style={styles.rkBas}>
        <Text style={{ fontSize: 14 }}>🛡</Text>
        <Text style={[styles.mono, styles.rkBaslik, { color: '#fbbf24' }]}>NÖBETÇİ</Text>
        <Text style={[styles.mono, styles.rkSayi]}>{gruplar.length < toplam ? `${gruplar.length} kutu · ${toplam} kart` : toplam}</Text>
        <Text style={[styles.rkLink, { marginLeft: 'auto', fontSize: 12 }]} onPress={() => setKuralAcik(true)}>Kurallar</Text>
      </View>
      <Modal visible={!!acikKart && !kartGizli} transparent animationType="fade" onRequestClose={() => setKartAcik(null)}>
        <Pressable style={styles.perde} onPress={() => setKartAcik(null)}>
          <Pressable style={styles.popup} onPress={() => {}}>
            <View style={styles.popupUst}>
              <Text style={[styles.soluk, { flex: 1, fontSize: 12 }]}>{acikKart ? new Date(acikKart.created_at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</Text>
              <Pressable onPress={() => setKartAcik(null)} hitSlop={8}><Text style={[styles.soluk, { fontSize: 20 }]}>✕</Text></Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">{acikKart ? kart(acikKart, true) : null}</ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
      {gruplar.slice(0, adet).map(g => { const o = g.l[0]; return g.l.length > 1 ? (
        <View key={g.k} style={{ paddingTop: 12, paddingBottom: 4, marginTop: 4, borderTopWidth: 1, borderTopColor: 'rgba(125,211,252,0.1)', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={[styles.rkLink, { fontSize: 15, fontWeight: '800', flexShrink: 1 }]} onPress={() => musteriAc(o.musteri_id)}>
              {etk[o.musteri_id] && etk[o.musteri_id] !== o.musteriler?.ad ? `#${etk[o.musteri_id]} ` : ''}{[o.musteriler?.ad, o.musteriler?.soyad].filter(Boolean).join(' ')}</Text>
            <Text style={[styles.soluk, { fontSize: 12 }]}>{g.l.length} kart</Text>
          </View>
          <View>
            {g.l.map(x => (
              <Pressable key={x.id} onPress={() => setKartAcik(x.id)}
                style={{ flexDirection: 'row', gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: 'rgba(125,211,252,0.1)' }}>
                <Text style={[styles.mono, styles.soluk, { width: 46, fontSize: 11 }]}>{gunAy(x.created_at)}</Text>
                <Text style={[styles.govde, { flex: 1, fontSize: 13 }]}>
                  <Text style={{ color: '#fbbf24', fontWeight: '700' }}>{kurallar[kuralKod(x.kural)]?.ad ?? x.kural}</Text> · {x.baslik}
                </Text>
                <Text style={styles.soluk}>›</Text>
              </Pressable>
            ))}
          </View>
          {jvIlan[g.k] && (
            <View style={styles.secIlan}>
              {jvIlan[g.k].foto ? <R2Image source={jvIlan[g.k].foto!} style={{ width: 44, height: 32, borderRadius: 6 }} resizeMode="cover" size="sm" /> : <Text>🏠</Text>}
              <Text numberOfLines={1} style={{ flex: 1, color: J.yazi, fontSize: 13 }}>
                <Text style={{ fontWeight: '700' }}>#{jvIlan[g.k].no}</Text> <Text style={{ color: J.soluk }}>{jvIlan[g.k].baslik}</Text>
              </Text>
              <Pressable onPress={() => setJvIlan(m => { const n = { ...m }; delete n[g.k]; return n; })} hitSlop={8}><Text style={{ color: J.soluk, fontSize: 16 }}>✕</Text></Pressable>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Pressable onPress={() => ilanSecAc(g.k)} hitSlop={6} style={[styles.ilanBtn, { marginRight: 0 }]}><Text style={{ fontSize: 17 }}>🏠</Text></Pressable>
            <TextInput value={jv[g.k] ?? ''} onChangeText={v => setJv(m => ({ ...m, [g.k]: v }))}
              placeholder={`${g.l.length} karta birden cevap yaz…`} placeholderTextColor="#4d6a80"
              onSubmitEditing={() => topluYaz(g)} returnKeyType="send"
              style={{ flex: 1, color: J.yazi, fontSize: 14, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(34,211,238,0.3)', backgroundColor: 'rgba(3,10,20,0.8)' }} />
            <Pressable onPress={() => topluYaz(g)} disabled={!(jv[g.k] ?? '').trim()} style={[styles.satisBtn, { opacity: (jv[g.k] ?? '').trim() ? 1 : 0.5 }]}>
              <Text style={styles.satisBtnYazi}>➤</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Pressable onPress={() => akisAc(o)} style={styles.satisBtn}><Text style={styles.satisBtnYazi}>📊 Bakış akışı</Text></Pressable>
            <Pressable onPress={() => topluErtele(g)} style={styles.satisBtn}><Text style={styles.satisBtnYazi}>⏰ Hepsini 1 saat ertele</Text></Pressable>
            <Pressable onPress={() => { if (atlaSor === g.k) { setAtlaSor(null); kararlar(g.l.map(x => x.id), 'atlandi'); } else setAtlaSor(g.k); }} style={[styles.satisBtn, { marginLeft: 'auto' }]}>
              <Text style={styles.satisBtnYazi}>{atlaSor === g.k ? `Emin misin? ${g.l.length} kart` : 'Hepsini atla'}</Text>
            </Pressable>
          </View>
          {ertHata === g.k && <Text style={{ color: '#fca5a5', fontSize: 12.5 }}>Bazı kartlar ertelenemedi, tekrar dene.</Text>}
        </View>
      ) : (
        <Pressable key={g.k} onPress={() => setKartAcik(o.id)}
          style={{ paddingTop: 10, marginTop: 4, borderTopWidth: 1, borderTopColor: 'rgba(125,211,252,0.1)' }}>
          {kart(o, false)}
        </Pressable>
      ); })}
      {adet < gruplar.length && (
        <Pressable onPress={() => setAdet(a => a + 20)} style={{ paddingVertical: 14, alignItems: 'center' }}>
          <Text style={[styles.rkLink, { fontSize: 13.5, fontWeight: '700' }]}>Devamını göster ({gruplar.length - adet} kutu daha)</Text>
        </Pressable>
      )}
    </View>
  );
}

// 📊 Bakış akışı: müşterinin son 14 gündeki ilan bakışlarını Jarvis yorumu gibi anlatır (0 token, kod üretir).
// Kaynak get_musteri_oturumlari. 30 dk boşluk = yeni ziyaret; aynı ilan 2 dk içinde yeniden açılırsa tek bakış (acilis sayılır).
// Odak = kartta adı geçen ilanlar (veri.nolar + ilan_id); yoksa en çok dönülen 3 ilan. Ham liste "Tüm akışı gör"de.
// Web: ilan-web JarvisSohbet.tsx · App: EstateFlow components/JarvisSohbet.tsx — iki dosyada aynı mantık.
type AkisSatir = { ilan_id: string; bas: number; son: number; acilis: number; zi: number };
type AkisZiyaret = { bas: number; son: number; satir: (AkisSatir & { tekrar: boolean; kac: number })[] };
function akisSure(ms: number) {
  const sn = Math.round(ms / 1000);
  if (sn < 60) return `${sn} sn`;
  const dk = Math.round(sn / 60);
  return dk < 60 ? `${dk} dk` : `${Math.floor(dk / 60)} sa${dk % 60 ? ` ${dk % 60} dk` : ''}`;
}
function akisGrupla(rows: { ilan_id: string | null; baslama_at: string; son_aktif_at: string | null }[]) {
  const sinir = Date.now() - 14 * 86400000;
  const l = rows.filter(r => r.ilan_id && new Date(r.baslama_at).getTime() > sinir)
    .map(r => { const bas = new Date(r.baslama_at).getTime(); return { ilan_id: r.ilan_id!, bas, son: Math.max(bas, new Date(r.son_aktif_at ?? r.baslama_at).getTime()) }; })
    .sort((a, b) => a.bas - b.bas);
  const bakis: AkisSatir[] = [];
  for (const r of l) {
    const s = bakis[bakis.length - 1];
    if (s && s.ilan_id === r.ilan_id && r.bas - s.son < 2 * 60000) { s.son = Math.max(s.son, r.son); s.acilis++; }
    else bakis.push({ ...r, acilis: 1, zi: 0 });
  }
  const ziyaret: AkisZiyaret[] = [];
  const sayac: Record<string, number> = {};
  for (const r of bakis) {
    let z = ziyaret[ziyaret.length - 1];
    if (!z || r.bas - z.son > 30 * 60000) { z = { bas: r.bas, son: r.son, satir: [] }; ziyaret.push(z); }
    z.son = Math.max(z.son, r.son);
    r.zi = ziyaret.length - 1;
    sayac[r.ilan_id] = (sayac[r.ilan_id] ?? 0) + 1;
    z.satir.push({ ...r, tekrar: z.satir.some(x => x.ilan_id === r.ilan_id), kac: sayac[r.ilan_id] });
  }
  return { bakis, ziyaret };
}
const AKIS_AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const AKIS_GUN = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const akisSaat = (t: number) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
function akisGunFark(t: number) {
  const b = new Date(); b.setHours(0, 0, 0, 0);
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - d.getTime()) / 86400000);
}
function akisGun(t: number) {
  const g = akisGunFark(t), d = new Date(t);
  return g === 0 ? 'bugün' : g === 1 ? 'dün' : `${d.getDate()} ${AKIS_AY[d.getMonth()]} ${AKIS_GUN[d.getDay()]}`;
}
// "dün akşam" / "4 Ara Perşembe akşamı"
function akisGunDonem(t: number) {
  const h = new Date(t).getHours();
  const yalin = akisGunFark(t) <= 1;
  const dn = h < 5 ? (yalin ? 'gece' : 'gecesi') : h < 11 ? (yalin ? 'sabah' : 'sabahı') : h < 17 ? 'öğlen' : h < 21 ? (yalin ? 'akşam' : 'akşamı') : (yalin ? 'gece' : 'gecesi');
  return `${akisGun(t)} ${dn}`;
}
type AkisOdak = { id: string; ust: string; zincir: string; adet: number; toplam: number };
function akisYorumu(bakis: AkisSatir[], ziyaret: AkisZiyaret[], odakIds: string[]): { ozet: string; odak: AkisOdak[] } | null {
  if (!bakis.length) return null;
  const ilanSay = (z: AkisZiyaret) => new Set(z.satir.map(s => s.ilan_id)).size;
  const zs = (z: AkisZiyaret) => `${akisGunDonem(z.bas)}: ${akisSaat(z.bas)}–${akisSaat(z.son)} arası ${akisSure(z.son - z.bas)}${z.son - z.bas >= 30 * 60000 ? ' aralıksız' : ''}, ${ilanSay(z)} ilana baktı.`;
  const yog = ziyaret.reduce((a, b) => (ilanSay(b) > ilanSay(a) ? b : a));
  let ozet = ziyaret.length === 1 ? `Son 14 günde 1 kez geldi, ${zs(ziyaret[0])}` : `Son 14 günde ${ziyaret.length} kez geldi. En yoğunu ${zs(yog)}`;
  const son = ziyaret[ziyaret.length - 1];
  if (ziyaret.length > 1 && son !== yog) ozet += ` Son gelişi ${akisGun(son.bas)} ${akisSaat(son.bas)}.`;

  const enUzun = Math.max(...bakis.map(b => b.son - b.bas));
  let ids = [...new Set(odakIds)].filter(id => bakis.some(b => b.ilan_id === id));
  if (!ids.length) {
    const p: Record<string, { n: number; t: number }> = {};
    for (const b of bakis) { const x = (p[b.ilan_id] ??= { n: 0, t: 0 }); x.n++; x.t += b.son - b.bas; }
    ids = Object.entries(p).sort((a, b) => b[1].n - a[1].n || b[1].t - a[1].t).slice(0, 3).map(x => x[0]);
  }
  const odak = ids.slice(0, 4).map(id => {
    const idx = bakis.map((b, i) => (b.ilan_id === id ? i : -1)).filter(i => i >= 0);
    const B = idx.map(i => bakis[i]);
    const toplam = B.reduce((s, b) => s + b.son - b.bas, 0);
    let ust = B.length >= 2 ? `${B.length} kez baktı, toplam ${akisSure(toplam)}`
      : B[0].acilis >= 3 ? `${B[0].acilis} kez açıp kapattı, ${akisSure(toplam)}` : `tek seferde ${akisSure(toplam)}`;
    if (bakis.length > 1 && B.some(b => b.son - b.bas === enUzun)) ust += ' · en uzun bakışı';
    const cokGun = new Set(B.map(b => b.zi)).size > 1;
    const adim = B.slice(0, 4).map((b, j) => {
      const s = `${akisSaat(b.bas)} · ${akisSure(b.son - b.bas)}${b.acilis >= 3 ? ` (${b.acilis} kez açtı)` : ''}`;
      if (j === 0) return (cokGun || B.length === 1 ? `${akisGun(b.bas)} ` : '') + s;
      if (b.zi !== B[j - 1].zi) return `${akisGun(b.bas)} yine geldi, ${s}`;
      const arada = new Set(bakis.slice(idx[j - 1] + 1, idx[j]).map(x => x.ilan_id)).size;
      return arada ? `arada ${arada} ilana baktı, geri döndü: ${s}` : s;
    });
    return { id, ust, zincir: adim.join(' → ') + (B.length > 4 ? ` … +${B.length - 4} kez daha` : ''), adet: B.length, toplam };
  });
  return { ozet, odak };
}
function akisSonuc(odak: AkisOdak[], no: (id: string) => string) {
  const s = [...odak].sort((a, b) => b.adet - a.adet || b.toplam - a.toplam);
  if (!s.length) return '';
  const [a, b] = s;
  let t = a.adet >= 2 ? `En çok #${no(a.id)} ilanına dönüyor (${a.adet} kez).` : `En uzun #${no(a.id)} ilanına baktı (${akisSure(a.toplam)}).`;
  if (b && b.adet >= 2) t += ` #${no(b.id)} de aklında.`;
  return t + ' Ara, bu ilanı konuş.';
}
// App: ilana basınca bu pencere gizlenir (iOS iki Modal'ı üst üste açmaz), ilan penceresi kapanınca geri gelir (ilanAc donus).
// Yorum gövdesi: "📊 Bakış akışı" penceresinde ve kart penceresinde (tam hali). ilanBas: içinde bulunduğu Modal'ı gizleyip ilanı açar.
function AkisIcerik({ musteriId, odak: odakIds, ilanBas }: { musteriId: string; odak: string[]; ilanBas: (id: string) => void }) {
  const [g, setG] = useState<ReturnType<typeof akisGrupla> | null>(null);
  const [il, setIl] = useState<Record<string, any>>({});
  const [tum, setTum] = useState(false);
  useEffect(() => {
    (async () => {
      const { data } = await supabase.rpc('get_musteri_oturumlari', { p_musteri_id: musteriId });
      const x = akisGrupla((data ?? []) as any[]);
      const ids = [...new Set(x.bakis.map(s => s.ilan_id))];
      if (ids.length) {
        const { data: d } = await supabase.from('ilanlar').select('id, portfoy_no, baslik, fiyat, fotograflar').in('id', ids);
        setIl(Object.fromEntries((d ?? []).map((y: any) => [y.id, y])));
      }
      setG(x);
    })();
  }, [musteriId]);
  const y = g ? akisYorumu(g.bakis, g.ziyaret, odakIds) : null;
  const no = (id: string) => il[id]?.portfoy_no ?? '?';
  const foto = (id: string, w: number, h: number) => il[id]?.fotograflar?.[0]
    ? <R2Image source={il[id].fotograflar[0]} style={{ width: w, height: h, borderRadius: 6 }} resizeMode="cover" size="sm" />
    : <View style={{ width: w, height: h, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.05)', alignItems: 'center', justifyContent: 'center' }}><Text>🏠</Text></View>;
  return (
    <View>
            {!g && <Text style={styles.soluk}>Yükleniyor…</Text>}
            {g && !y && <Text style={styles.soluk}>Son 14 günde ilan bakışı yok.</Text>}
            {y && <>
              <Text style={[styles.govde, { fontSize: 14, lineHeight: 21 }]}>{y.ozet}</Text>
              <Text style={[styles.govde, { fontWeight: '700', marginTop: 12 }]}>{y.odak.length === 1 ? 'Gözü bu ilanda:' : `Gözü ${y.odak.length} ilanda:`}</Text>
              {y.odak.map(o => (
                <Pressable key={o.id} onPress={() => ilanBas(o.id)} style={[styles.ilanSatir, { alignItems: 'flex-start' }]}>
                  {foto(o.id, 60, 44)}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.govde, { fontSize: 13.5 }]}><Text style={{ fontWeight: '700' }}>#{no(o.id)}</Text> · {o.ust}</Text>
                    <Text style={[styles.soluk, { fontSize: 12, marginTop: 2, lineHeight: 17 }]}>{o.zincir}</Text>
                  </View>
                </Pressable>
              ))}
              <View style={{ marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: 'rgba(56,189,248,0.08)', borderWidth: 1, borderColor: 'rgba(56,189,248,0.25)' }}>
                <Text style={[styles.govde, { fontSize: 13.5, lineHeight: 20 }]}>💬 {akisSonuc(y.odak, no)}</Text>
              </View>
              <Text style={[styles.rkLink, { marginTop: 12, fontSize: 13 }]} onPress={() => setTum(v => !v)}>{tum ? 'Tüm akışı gizle ‹' : 'Tüm akışı gör ›'}</Text>
              {tum && [...g!.ziyaret].reverse().map((v, vi) => (
                <View key={vi} style={{ marginTop: 10 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#7dd3fc', paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: J.cizgi }}>
                    {akisGun(v.bas)} · {akisSaat(v.bas)}–{akisSaat(v.son)} · {akisSure(v.son - v.bas)} · {new Set(v.satir.map(s => s.ilan_id)).size} ilan
                  </Text>
                  {v.satir.map((s, si) => (
                    <Pressable key={si} onPress={() => ilanBas(s.ilan_id)}
                      style={[styles.ilanSatir, s.tekrar && { borderColor: 'rgba(251,191,36,0.45)', backgroundColor: 'rgba(251,191,36,0.06)' }]}>
                      <Text style={[styles.mono, { fontSize: 12, width: 40, color: '#9fb3c4' }]}>{akisSaat(s.bas)}</Text>
                      {foto(s.ilan_id, 44, 32)}
                      <Text style={[styles.govde, { flex: 1, fontSize: 12.5 }]}><Text style={{ fontWeight: '700' }}>#{no(s.ilan_id)}</Text> <Text style={styles.soluk}>{il[s.ilan_id]?.fiyat ? fiyatYaz(il[s.ilan_id].fiyat) : ''}</Text></Text>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.govde, { fontSize: 12 }]}>{akisSure(s.son - s.bas)}</Text>
                        {s.tekrar ? <Text style={{ fontSize: 10.5, color: '#fbbf24', fontWeight: '700' }}>↩ tekrar</Text>
                          : s.kac > 1 ? <Text style={[styles.soluk, { fontSize: 10.5 }]}>↺ {s.kac}. kez</Text> : null}
                      </View>
                    </Pressable>
                  ))}
                </View>
              ))}
            </>}
    </View>
  );
}

function BakisAkisi({ musteriId, ad, etiket, odak, ilanAc, musteriAc, kapat }: {
  musteriId: string; ad: string; etiket?: string; odak: string[]; ilanAc: (id: string, donus?: () => void) => void; musteriAc: (id: string) => void; kapat: () => void;
}) {
  const [gizli, setGizli] = useState(false);
  const kim = `${etiket && etiket !== ad ? `#${etiket} ` : ''}${ad || 'Müşteri'}`;
  const ilanBas = (id: string) => { setGizli(true); setTimeout(() => ilanAc(id, () => setGizli(false)), 350); };
  return (
    <Modal visible={!gizli} transparent animationType="fade" onRequestClose={kapat}>
      <Pressable style={styles.perde} onPress={kapat}>
        <Pressable style={styles.popup} onPress={() => {}}>
          <View style={styles.popupUst}>
            <Text style={[styles.govde, { flex: 1, fontSize: 16, fontWeight: '800' }]}>📊 <Text style={styles.rkLink} onPress={() => musteriAc(musteriId)}>{kim}</Text> ne yapıyor?</Text>
            <Pressable onPress={kapat} hitSlop={8}><Text style={[styles.soluk, { fontSize: 20 }]}>✕</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 14 }}>
            <AkisIcerik musteriId={musteriId} odak={odak} ilanBas={ilanBas} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// 🛡 Nöbetçi kuralları: aç/kapat + son 30 gün öneri/atlanan. Web karşılığı: page.tsx NobetKurallarPanel
function NobetKurallarModal({ acik, kapat }: { acik: boolean; kapat: () => void }) {
  const [l, setL] = useState<NobetKural[] | null>(null);
  const yukle = useCallback(async () => {
    const { data } = await supabase.rpc('nobet_kural_istatistik');
    setL((data ?? []) as NobetKural[]);
  }, []);
  useEffect(() => { if (acik) yukle(); }, [acik, yukle]);
  async function degistir(k: NobetKural) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    setL(x => x && x.map(y => (y.kod === k.kod ? { ...y, aktif: !k.aktif } : y)));
    const { error } = await supabase.from('nobet_kural_ayar').upsert({ user_id: session.user.id, kod: k.kod, aktif: !k.aktif, updated_at: new Date().toISOString() }, { onConflict: 'user_id,kod' });
    if (error) { Alert.alert('Kaydedilemedi', error.message); yukle(); }
  }
  return (
    <Modal visible={acik} transparent animationType="fade" onRequestClose={kapat}>
      <Pressable style={styles.perde} onPress={kapat}>
        <Pressable style={styles.popup} onPress={() => {}}>
          <View style={styles.popupUst}>
            <Text style={[styles.govde, { flex: 1, fontSize: 16, fontWeight: '800' }]}>🛡 Nöbetçi kuralları</Text>
            <Pressable onPress={kapat} hitSlop={8}><Text style={[styles.soluk, { fontSize: 20 }]}>✕</Text></Pressable>
          </View>
          <Text style={[styles.soluk, { paddingHorizontal: 14, paddingTop: 10, fontSize: 12 }]}>
            Her saat başı (08-22) kod tarar, token harcamaz. Saçma bulduğun kuralı kapat ya da öneri kartından Jarvis'e itiraz yaz.
          </Text>
          <ScrollView contentContainerStyle={{ padding: 14 }}>
            {!l && <Text style={styles.soluk}>Yükleniyor…</Text>}
            {l?.map(k => (
              <View key={k.kod} style={{ flexDirection: 'row', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: J.cizgi, opacity: k.aktif ? 1 : 0.55 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.govde, { fontWeight: '700' }]}><Text style={[styles.mono, { color: '#fbbf24' }]}>{k.kod}</Text> {k.ad}</Text>
                  <Text style={[styles.soluk, { fontSize: 12, marginTop: 2 }]}>{k.aciklama}</Text>
                  <Text style={[styles.mono, styles.soluk, { fontSize: 11, marginTop: 3 }]}>
                    30 gün: {k.oneri30} öneri · {k.atlandi30} atlandı{k.oneri30 >= 3 && k.atlandi30 / k.oneri30 >= 0.7 ? ' · ⚠️ çoğu atlanıyor' : ''}
                  </Text>
                </View>
                <Pressable onPress={() => degistir(k)} style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: k.aktif ? 'rgba(52,211,153,0.18)' : 'rgba(255,255,255,0.08)' }}>
                  <Text style={{ fontWeight: '700', fontSize: 12, color: k.aktif ? '#34d399' : '#9fb3c4' }}>{k.aktif ? 'Açık' : 'Kapalı'}</Text>
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// Web karşılığı: ilan-web/app/panel/jarvis/page.tsx JarvisRapor
function JarvisRapor({ musteriAc, ilanAc, acikIsAc, komut, haritaAc }: {
  musteriAc: (id: string) => void; ilanAc: (id: string, donus?: () => void) => void; acikIsAc: () => void; komut: (t: string) => void; haritaAc: (h: HaritaAc) => void;
}) {
  const [o, setO] = useState<any | null>(null);
  const [hata, setHata] = useState(false);
  const yukle = useCallback(async () => {
    const { data, error } = await supabase.rpc('jarvis_ozet');
    if (error) { setHata(true); return; }
    setHata(false);
    setO(data);
  }, []);
  useFocusEffect(useCallback(() => { yukle(); }, [yukle]));

  const simdi = new Date();
  const saat = simdi.getHours();
  const selam = saat < 12 ? 'GÜNAYDIN' : saat < 18 ? 'İYİ GÜNLER' : 'İYİ AKŞAMLAR';
  const tarih = simdi.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
  const dk = (sn: number) => (sn >= 60 ? `${Math.round(sn / 60)} dk` : `${sn} sn`);
  const once = (iso: string) => `${Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 86400000))} gün önce`;
  const saatYaz = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '');
  const uygunIlan = (id: string, ad: string) => komut(`${ad} için uygun ilanları göster [müşteri: ${id} ${ad}]`);

  if (hata) return <Text style={styles.soluk} onPress={yukle}>Rapor yüklenemedi. Tekrar denemek için dokun.</Text>;
  if (!o) return <Text style={styles.soluk}>Rapor hazırlanıyor…</Text>;

  const ai = o.acik_isler ?? {};
  const acan: any[] = o.bugun_acanlar ?? [];
  const sicak: any[] = o.sicak ?? [];
  const acmayan: any[] = o.acmayanlar ?? [];
  const ilanlar: any[] = o.ilanlar ?? [];
  const ev = o.eksik_veri ?? {};
  const Bas = ({ ikon, baslik, sayi }: { ikon: string; baslik: string; sayi?: number }) => (
    <View style={styles.rkBas}>
      <Text style={{ fontSize: 14 }}>{ikon}</Text>
      <Text style={[styles.mono, styles.rkBaslik]}>{baslik}</Text>
      {sayi != null && <Text style={[styles.mono, styles.rkSayi]}>{sayi}</Text>}
    </View>
  );

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <Text style={[styles.bosBaslik, { fontSize: 17 }]}><Karistir metin={selam} /></Text>
        <Text style={[styles.soluk, { flex: 1, fontSize: 12 }]} numberOfLines={1}>{tarih}</Text>
        <Text style={[styles.rkLink, { fontSize: 12 }]} onPress={yukle}>↻</Text>
      </View>

      <SatisFirsatlari musteriAc={musteriAc} ilanAc={ilanAc} komut={komut} />

      <View style={styles.rk}>
        <Bas ikon="📋" baslik="AÇIK İŞLER" sayi={ai.toplam ?? 0} />
        <Text style={[styles.soluk, { fontSize: 12 }]}>
          {[ai.gecikmis ? `${ai.gecikmis} gecikmiş` : '', ai.bugun ? `${ai.bugun} bugün` : '', ai.eski ? `${ai.eski} eski` : ''].filter(Boolean).join(' · ') || 'Bugün için bekleyen iş yok'}
        </Text>
        {(ai.ilk ?? []).map((g: any) => (
          <View key={g.id} style={styles.rkSatir}>
            <Text style={[styles.govde, { flex: 1, fontSize: 13.5 }]} numberOfLines={1}>
              {g.musteri ? <Text style={[{ fontWeight: '700' }, g.musteri_id && { color: J.mavi }]} onPress={g.musteri_id ? () => musteriAc(g.musteri_id) : undefined}>{g.musteri}: </Text> : null}{g.baslik}
            </Text>
            <Text style={[styles.soluk, { fontSize: 12 }]}>{saatYaz(g.zaman)}</Text>
          </View>
        ))}
        {(ai.toplam ?? 0) > 0 && <Text style={[styles.rkLink, { fontSize: 12.5 }]} onPress={acikIsAc}>Listeyi aç →</Text>}
      </View>

      <View style={styles.rk}>
        <Bas ikon="👀" baslik="BUGÜN LİNKİ AÇANLAR" sayi={acan.length} />
        {!acan.length && <Text style={styles.soluk}>Bugün henüz kimse açmadı.</Text>}
        {acan.map(a => (
          <View key={a.musteri_id} style={styles.rkSatir}>
            <Text style={styles.rkLink} onPress={() => musteriAc(a.musteri_id)}>{a.musteri ?? '—'}</Text>
            <Text style={[styles.soluk, { flex: 1, fontSize: 12.5 }]} numberOfLines={1}>
              {a.ilan_adet ? `${a.ilan_adet} ilana baktı` : 'listeyi açtı'}
              {a.en_cok ? <> · en çok <Text style={styles.rkLink} onPress={() => ilanAc(a.en_cok.id)}>#{a.en_cok.no}</Text> ({dk(a.en_cok.sn)})</> : null}
            </Text>
            <Text style={[styles.soluk, { fontSize: 12 }]}>{saatYaz(a.son)}</Text>
          </View>
        ))}
      </View>

      <View style={styles.rk}>
        <Bas ikon="🔥" baslik="SICAK MÜŞTERİLER" sayi={sicak.length} />
        <Text style={[styles.soluk, { fontSize: 12 }]}>Son 3 günde ilanlarına en çok bakanlar</Text>
        {!sicak.length && <Text style={styles.soluk}>Son 3 günde yoğun bakan yok.</Text>}
        {sicak.map(m => (
          <View key={m.musteri_id} style={styles.rkSatir}>
            <Text style={styles.rkLink} onPress={() => musteriAc(m.musteri_id)}>{m.musteri ?? '—'}</Text>
            <Text style={[styles.soluk, { flex: 1, fontSize: 12.5 }]}>{dk(m.sn)} · {m.ilan_adet} ilan</Text>
            <Pressable onPress={() => uygunIlan(m.musteri_id, m.musteri ?? '')} style={[styles.btn, { borderColor: J.mavi, paddingVertical: 4, paddingHorizontal: 8 }]}>
              <Text style={[styles.btnYazi, { color: J.mavi, fontSize: 11.5 }]}>Uygun ilanlar</Text>
            </Pressable>
          </View>
        ))}
      </View>

      <View style={styles.rk}>
        <Bas ikon="🔕" baslik="LİNKİ AÇMAYANLAR" sayi={acmayan.length} />
        <Text style={[styles.soluk, { fontSize: 12 }]}>Liste attın, o günden beri hiç bakmadı</Text>
        {!acmayan.length && <Text style={styles.soluk}>Herkes attığın linklere bakmış 👍</Text>}
        {acmayan.map(m => (
          <View key={m.musteri_id} style={styles.rkSatir}>
            <Text style={styles.rkLink} onPress={() => musteriAc(m.musteri_id)}>{m.musteri ?? '—'}</Text>
            <Text style={[styles.soluk, { flex: 1, fontSize: 12.5 }]}>{once(m.son)} attın{m.adet > 1 ? ` (${m.adet} liste)` : ''}</Text>
          </View>
        ))}
      </View>

      <View style={styles.rk}>
        <Bas ikon="🆕" baslik="YENİ VE FİYATI DÜŞEN" sayi={ilanlar.length} />
        <Text style={[styles.soluk, { fontSize: 12 }]}>Son 3 gün · kaç müşterinin isteğine uyuyor</Text>
        {!ilanlar.length && <Text style={styles.soluk}>Son 3 günde yeni ya da fiyatı düşen ilan yok.</Text>}
        {ilanlar.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
            {ilanlar.map(il => (
              <Pressable key={il.id} onPress={() => ilanAc(il.id)} style={styles.ilanKart}>
                {il.kapak
                  ? <R2Image source={il.kapak} style={styles.ilanKartFoto} resizeMode="cover" size="sm" />
                  : <View style={[styles.ilanKartFoto, styles.ilanBos]}><Text>🏠</Text></View>}
                <View style={{ padding: 8, gap: 2 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: il.neden === 'yeni' ? '#34d399' : '#fb923c' }}>
                    {il.neden === 'yeni' ? 'YENİ' : 'FİYATI DÜŞTÜ'}
                  </Text>
                  <Text style={styles.ilanBaslik} numberOfLines={2}>{il.baslik}</Text>
                  <Text style={{ color: J.cyan, fontWeight: '700', fontSize: 12 }}>{fiyatYaz(il.fiyat)}</Text>
                  <Text style={[styles.soluk, { fontSize: 11.5 }]}>{il.uyan?.adet ? `${il.uyan.adet} müşteriye uyuyor` : 'Uyan müşteri yok'}</Text>
                  {(il.uyan?.kimler ?? []).length > 0 && (
                    <Text style={{ fontSize: 11.5 }} numberOfLines={2}>
                      {(il.uyan.kimler as any[]).slice(0, 3).map((m: any, i: number) => (
                        <Text key={m.id}>{i > 0 ? ', ' : ''}<Text onPress={() => musteriAc(m.id)}>{m.ad}</Text></Text>
                      ))}
                      {il.uyan.adet > 3 ? <Text style={styles.soluk}> +{il.uyan.adet - 3}</Text> : null}
                    </Text>
                  )}
                </View>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>

      {(ev.deniz_kara > 0 || ev.oda > 0) && (
        <View style={[styles.rk, { borderColor: 'rgba(251,191,36,0.35)' }]}>
          <View style={styles.rkBas}>
            <Text style={{ fontSize: 14 }}>⚠️</Text>
            <Text style={[styles.mono, styles.rkBaslik, { color: '#fbbf24' }]}>EKSİK VERİ</Text>
          </View>
          {ev.deniz_kara > 0 && (
            <View style={styles.rkSatir}>
              <Text style={[styles.govde, { flex: 1, fontSize: 13 }]}>{ev.deniz_kara} aktif ilanda deniz/kara tarafı işaretli değil</Text>
              <Text style={styles.rkLink} onPress={() => haritaAc({ baslik: '⚠️ Deniz/kara tarafı işaretli değil', yukle: () => eksikIlanlar('deniz_kara'), canli: true, eksik: 'deniz_kara' })}>Haritada gör →</Text>
            </View>
          )}
          {ev.oda > 0 && (
            <View style={styles.rkSatir}>
              <Text style={[styles.govde, { flex: 1, fontSize: 13 }]}>{ev.oda} konut ilanında oda sayısı boş</Text>
              <Text style={styles.rkLink} onPress={() => haritaAc({ baslik: '⚠️ Oda sayısı boş', yukle: () => eksikIlanlar('oda'), canli: true, eksik: 'oda' })}>Haritada gör →</Text>
            </View>
          )}
        </View>
      )}

      <Text style={[styles.soluk, { textAlign: 'center', fontSize: 12 }]}>Aşağıya yaz, ben hazırlayayım. Sen onaylamadan hiçbir şey kaydedilmez.</Text>
    </View>
  );
}
