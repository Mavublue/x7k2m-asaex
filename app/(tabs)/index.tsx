import type { ScrollViewRef, TextInputRef, ViewRef } from '../../lib/refTipleri';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, ActivityIndicator, Alert, Image, Modal, FlatList, RefreshControl, TextInput, AppState, Keyboard, Platform,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import R2Image from '../../components/R2Image';
import FiligranDurumKarti from '../../components/FiligranDurumKarti';
import DateTimePicker from '@react-native-community/datetimepicker';
import { supabase } from '../../lib/supabase';
import { yerelBildirimleriYenile } from '../../lib/yerelBildirim';
import { cacheGet, cacheSet } from '../../lib/cache';
import { Colors, Radius, Spacing } from '../../constants/theme';
import { Eslesme } from '../../types';

const DASH_CACHE = 'app_dash';
const GOREV_CACHE = 'app_dash_gorev';
const FILTRE_SIRA = ['eslesme-ilan', 'eslesme-musteri', 'fiyat-indi', 'takip', 'gorev-gecikti', 'sessiz', 'asistan'];
const FILTRE_BASLIK: Record<string, { baslik: string; ico: string }> = {
  'eslesme-ilan': { baslik: 'Eşleşen Müşteriler', ico: '🏠' },
  'eslesme-musteri': { baslik: 'Eşleşen İlanlar', ico: '👤' },
  'fiyat-indi': { baslik: 'Fiyat İndirimleri', ico: '💸' },
  'takip': { baslik: 'Takip Tarihleri', ico: '⚠️' },
  'gorev-gecikti': { baslik: 'Gecikmiş Görevler', ico: '📋' },
  'sessiz': { baslik: 'Hareketsiz', ico: '🔕' },
  'asistan': { baslik: 'Asistan', ico: '🤖' },
};

function goreciZaman(iso: string): string {
  if (!iso) return '';
  const fark = Date.now() - new Date(iso).getTime();
  const dk = Math.floor(fark / 60000);
  if (dk < 1) return 'Az önce';
  if (dk < 60) return `${dk} dk önce`;
  const saat = Math.floor(dk / 60);
  if (saat < 24) return `${saat} saat önce`;
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const BILDIRIM_SAYFA = 40;
const BILDIRIM_SELECT ='id, tip, ilan_id, musteri_id, gorev_id, asistan_oneri_id, veri, okundu_at, silindi_at, created_at, ilan:ilanlar(id, baslik, fotograflar, fiyat), musteri:musteriler(id, ad, soyad, etiketler, telefon, durum, musteri_tipi, musteri_istekler(tip, butce_min, butce_max, tercih_konum, min_oda)), gorev:musteri_gorevler(id, baslik, hedef_tarih)';

export default function DashboardScreen() {
  const [userName, setUserName] = useState('');
  const [ilanSayisi, setIlanSayisi] = useState(0);
  const [musteriSayisi, setMusteriSayisi] = useState(0);
  const [eslesmeSayisi, setEslesmeSayisi] = useState(0);
  const [yeniEslesmeler, setYeniEslesmeler] = useState<Eslesme[]>([]);
  const [takipMusteriler, setTakipMusteriler] = useState<any[]>([]);
  const [gorevDashboard, setGorevDashboard] = useState<any[]>([]);
  const [gorevFiltre, setGorevFiltre] = useState<'gecmis' | 'bugun' | 'yarin' | '7gun' | 'tumu'>('bugun');
  const [gecmisCount, setGecmisCount] = useState(0);
  const [silOnayId, setSilOnayId] = useState<string | null>(null);
  const [editGorev, setEditGorev] = useState<any | null>(null);
  const [editBaslik, setEditBaslik] = useState('');
  const [editTarihDate, setEditTarihDate] = useState<Date>(new Date());
  const [editSaatDate, setEditSaatDate] = useState<Date | null>(null);
  const [showEditTarihPicker, setShowEditTarihPicker] = useState(false);
  const [showEditSaatPicker, setShowEditSaatPicker] = useState(false);
  const [gorevPanel, setGorevPanel] = useState(false);
  const [genelGorevModal, setGenelGorevModal] = useState(false);
  const [genelBaslik, setGenelBaslik] = useState('');
  const [genelTarihDate, setGenelTarihDate] = useState<Date>(new Date());
  const [genelSaatDate, setGenelSaatDate] = useState<Date | null>(null);
  const [showGenelTarihPicker, setShowGenelTarihPicker] = useState(false);
  const [showGenelSaatPicker, setShowGenelSaatPicker] = useState(false);
  const [genelMusteriId, setGenelMusteriId] = useState<string | null>(null);
  const [genelMusteriArama, setGenelMusteriArama] = useState('');
  const [musteriListesi, setMusteriListesi] = useState<{id:string;ad:string;soyad:string|null;etiketler:string|null}[]>([]);
  const [gorevYuklendi, setGorevYuklendi] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [bildirimModal, setBildirimModal] = useState(false);
  const [bildirimler, setBildirimler] = useState<{id:string;tip:string;baslik:string;alt:string;hedefId:string;tarih:string;foto?:string|null;okundu:boolean;veri:any;musteriId?:string;tags?:{label:string;kind:'tip'|'konum'|'butce'|'oda'}[]}[]>([]);
  const [detayBildirim, setDetayBildirim] = useState<{id:string;tip:string;baslik:string;alt:string;hedefId:string;tarih:string;foto?:string|null;okundu:boolean;veri:any;musteriId?:string;tags?:{label:string;kind:'tip'|'konum'|'butce'|'oda'}[]}|null>(null);
  const [detayListe, setDetayListe] = useState<any[]>([]);
  const [detayYukleniyor, setDetayYukleniyor] = useState(false);
  const [musteriDetay, setMusteriDetay] = useState<any | null>(null);
  const [musteriDetayYukleniyor, setMusteriDetayYukleniyor] = useState(false);
  // Bildirim popup içi inline not/düzenle
  const [inlineNotAcik, setInlineNotAcik] = useState(false);
  const [inlineNotIcerik, setInlineNotIcerik] = useState('');
  const [inlineNotSaving, setInlineNotSaving] = useState(false);
  const [inlineNotEditId, setInlineNotEditId] = useState<string | null>(null);
  const [inlineNotTarih, setInlineNotTarih] = useState<Date>(new Date());
  const [inlineNotPicker, setInlineNotPicker] = useState<'date' | 'time' | null>(null);
  const [inlineDuzenleAcik, setInlineDuzenleAcik] = useState(false);
  const [inlineDzSaving, setInlineDzSaving] = useState(false);
  const [dzAd, setDzAd] = useState('');
  const [dzSoyad, setDzSoyad] = useState('');
  const [dzTel, setDzTel] = useState('');
  const [dzEtiket, setDzEtiket] = useState('');
  const [dzDurum, setDzDurum] = useState('');
  const [dzTipi, setDzTipi] = useState('');
  const [ilanData, setIlanData] = useState<any | null>(null);
  const [menuAcikId, setMenuAcikId] = useState<string | null>(null);
  const [aktifFiltre, setAktifFiltre] = useState<string | null>(null);
  const [sadeceOkunmamis, setSadeceOkunmamis] = useState(false);
  const [sortAsc, setSortAsc] = useState(false);
  // Sayfalama: liste sunucuda filtrelenir/sıralanır, SAYFA kadar çekilir, aşağı inildikçe devamı yüklenir.
  // Rozet ve filtre sayıları listeden değil bildirim_sayilari() RPC'sinden gelir (liste kısmi).
  const [sayilar, setSayilar] = useState<{ toplam: number; okunmamis: number; tipler: Record<string, number> } | null>(null);
  const [hepsiYuklendi, setHepsiYuklendi] = useState(false);
  const hepsiRef = useRef(false);
  hepsiRef.current = hepsiYuklendi;
  const devamYukleniyorRef = useRef(false);
  const istekNoRef = useRef(0);
  const filtreRef = useRef<{ tip: string | null; okunmamis: boolean; asc: boolean }>({ tip: null, okunmamis: false, asc: false });
  filtreRef.current = { tip: aktifFiltre, okunmamis: sadeceOkunmamis, asc: sortAsc };
  const ilkFiltreRef = useRef(true);
  const scrollRef = useRef<ScrollViewRef>(null);
  const bildirimListRef = useRef<FlatList<any>>(null);
  const takipY = useRef(0);
  const bildirimModalPending = useRef(false);
  const ilkFocus = useRef(true);

  const sirali = useMemo(() => [...bildirimler].sort((a, b) => sortAsc ? (a.tarih || '').localeCompare(b.tarih || '') : (b.tarih || '').localeCompare(a.tarih || '')), [bildirimler, sortAsc]);
  const filtreliSirali = useMemo(() => (aktifFiltre ? sirali.filter(b => b.tip === aktifFiltre) : sirali).filter(b => sadeceOkunmamis ? !b.okundu : true), [sirali, aktifFiltre, sadeceOkunmamis]);
  const filtreSayilar = useMemo(() => {
    const s: Record<string, number> = {};
    FILTRE_SIRA.forEach(t => { s[t] = sayilar ? (sayilar.tipler[t] ?? 0) : sirali.filter(b => b.tip === t).length; });
    return s;
  }, [sirali, sayilar]);
  // sayılar sunucudan (liste kısmi); RPC gelene kadar yüklü listeden hesapla
  const okunmamisSayisi = sayilar ? sayilar.okunmamis : bildirimler.filter(b => !b.okundu).length;
  const toplamSayisi = sayilar ? sayilar.toplam : sirali.length;

  // filtre/sıralama değişince sunucudan baştan çek (ilk açılışta mount effect'i çeker)
  useEffect(() => {
    if (ilkFiltreRef.current) { ilkFiltreRef.current = false; return; }
    fetchBildirimler(false, true);
    bildirimListRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [aktifFiltre, sadeceOkunmamis, sortAsc]);

  useEffect(() => {
    (async () => {
      const c = await cacheGet<any>(DASH_CACHE);
      if (c) {
        setUserName(c.userName ?? '');
        setIlanSayisi(c.ilanSayisi ?? 0);
        setMusteriSayisi(c.musteriSayisi ?? 0);
        setTakipMusteriler(c.takipMusteriler ?? []);
      }
      const g = await cacheGet<any>(GOREV_CACHE);
      if (g) { setGorevDashboard(g.gorevDashboard ?? []); setGecmisCount(g.gecmisCount ?? 0); setGorevYuklendi(true); }
    })();
    fetchBildirimler(true);
    fetchData();
    fetchGorevDashboard('bugun');

    const gorevChannel = supabase.channel('gorev-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'musteri_gorevler' }, () => fetchGorevDashboard(gorevFiltre))
      .subscribe();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let iptal = false;
    // Arka planda token yenilenmez; süresi dolunca Realtime private kanalı kapatır ve kendiliğinden açılmaz.
    // Ön plana gelince (getSession token'ı tazeler) kanal katılı değilse yeni token ile baştan açılır.
    async function kanalAc() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || iptal) return;
      if (channel?.state === 'joined' || channel?.state === 'joining') return;
      if (channel) { const eski = channel; channel = null; await supabase.removeChannel(eski); }
      if (iptal) return;
      await supabase.realtime.setAuth();
      if (iptal) return;
      channel = supabase.channel(`bildirim:${session.user.id}`, { config: { private: true } })
        .on('broadcast', { event: 'degisim' }, ({ payload }) => bildirimDegisim(payload))
        .subscribe();
    }
    kanalAc();

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      fetchBildirimler();
      kanalAc();
    });

    return () => {
      iptal = true;
      if (channel) supabase.removeChannel(channel);
      supabase.removeChannel(gorevChannel);
      appStateSub.remove();
    };
  }, []);

  useFocusEffect(useCallback(() => {
    fetchData();
    fetchGorevDashboard(gorevFiltre);
    fetchBildirimler();
  }, []));

  const ODALAR_ORDER = ['Stüdyo', '1+0', '1+1', '2+1', '3+1', '3+2', '4+1', '5+'];
  function istekEslesiyor(istek: any, ilan: any): boolean {
    const istekOzellikIds: string[] = (istek.musteri_istek_ozellikler ?? []).map((o: any) => o.ozellik_id);
    if (!istek.butce_min && !istek.butce_max && !istek.tip && !istek.satilik_kiralik && !istek.tercih_konum && !istek.min_oda && !istek.bina_yasi && !istek.kat_sayisi && !istek.bulundugu_kat && !istekOzellikIds.length) return false;
    if (istek.satilik_kiralik && ilan.tip !== istek.satilik_kiralik) return false;
    const f = Number(ilan.fiyat);
    if (istek.butce_min != null && f < Number(istek.butce_min)) return false;
    if (istek.butce_max != null && f > Number(istek.butce_max)) return false;
    if (istek.tip) {
      const tipler = istek.tip.split(',').map((t: string) => t.trim());
      const cats = (ilan.kategori ?? '').split(',').map((s: string) => s.trim()).filter(Boolean);
      if (!cats.some((c: string) => tipler.includes(c))) return false;
    }
    if (istek.tercih_konum) {
      const konumlar = istek.tercih_konum.split(/\s*\|\s*/).map((s: string) => s.trim()).filter(Boolean);
      const eslesti = konumlar.some((konum: string) => {
        const [il, ilce, mah] = konum.split(' / ').map((p: string) => p.trim());
        if (mah) {
          if (il && ilan.konum?.toLowerCase() !== il.toLowerCase()) return false;
          if (ilce && ilan.ilce?.toLowerCase() !== ilce.toLowerCase()) return false;
          if (!ilan.mahalle?.toLowerCase().includes(mah.toLowerCase())) return false;
          return true;
        }
        if (ilce) {
          if (il && ilan.konum?.toLowerCase() !== il.toLowerCase()) return false;
          if (ilan.ilce?.toLowerCase() !== ilce.toLowerCase()) return false;
          return true;
        }
        if (il) return ilan.konum?.toLowerCase() === il.toLowerCase();
        return false;
      });
      if (!eslesti) return false;
    }
    if (istek.min_oda && ilan.oda_sayisi) {
      const minIdx = ODALAR_ORDER.indexOf(istek.min_oda);
      const ilanIdx = ODALAR_ORDER.indexOf(ilan.oda_sayisi);
      if (minIdx >= 0 && ilanIdx >= 0 && ilanIdx < minIdx) return false;
    }
    if (istek.bina_yasi) {
      const list = istek.bina_yasi.split(',').map((s: string) => s.trim());
      if (list.length && (!ilan.bina_yasi || !list.includes(ilan.bina_yasi))) return false;
    }
    if (istek.kat_sayisi) {
      const list = istek.kat_sayisi.split(',').map((s: string) => s.trim());
      if (list.length && (!(ilan as any).kat_sayisi || !list.includes((ilan as any).kat_sayisi))) return false;
    }
    if (istek.bulundugu_kat) {
      const list = istek.bulundugu_kat.split(',').map((s: string) => s.trim());
      if (list.length && (!(ilan as any).bulundugu_kat || !list.includes((ilan as any).bulundugu_kat))) return false;
    }
    if (istekOzellikIds.length) {
      const ilanOzellikIds = (ilan.ilan_ozellikler ?? []).map((o: any) => o.ozellik_id);
      if (!istekOzellikIds.every((oid: string) => ilanOzellikIds.includes(oid))) return false;
    }
    return true;
  }

  function eslesenMi(m: any, ilan: any): boolean {
    const istekler: any[] = m.musteri_istekler ?? [];
    if (!istekler.length) return false;
    return istekler.some(istek => istekEslesiyor(istek, ilan));
  }

  function mapBildirim(b: any): {id:string;tip:string;baslik:string;alt:string;hedefId:string;tarih:string;foto?:string|null;okundu:boolean;veri:any;musteriId?:string;tags?:{label:string;kind:'tip'|'konum'|'butce'|'oda'}[]} {
    const veri = b.veri ?? {};
    const ilan = b.ilan;
    const musteri = b.musteri;
    const gorev = b.gorev;
    const musteriLabel = musteri ? [musteri.etiketler ? `#${musteri.etiketler}` : null, musteri.ad, musteri.soyad].filter(Boolean).join(' ') : '';
    let baslik = ''; let alt = ''; let foto: string | null = null; let hedefId = '';
    switch (b.tip) {
      case 'eslesme-ilan':
        baslik = ilan?.baslik ?? 'İlan';
        alt = `${veri.eslesen_count ?? 0} uygun müşteri eşleşiyor`;
        foto = ilan?.fotograflar?.[0] ?? null;
        hedefId = b.ilan_id ?? '';
        break;
      case 'fiyat-indi':
        baslik = ilan?.baslik ?? 'İlan';
        alt = `Fiyat ₺${Number(veri.eski_fiyat ?? 0).toLocaleString('tr-TR')} → ₺${Number(veri.yeni_fiyat ?? 0).toLocaleString('tr-TR')} · ${veri.eslesen_count ?? 0} müşteri uyuyor`;
        foto = ilan?.fotograflar?.[0] ?? null;
        hedefId = b.ilan_id ?? '';
        break;
      case 'eslesme-musteri': {
        baslik = musteriLabel || '?';
        alt = `${veri.eslesen_count ?? 0} uygun ilan eşleşiyor`;
        hedefId = b.musteri_id ?? '';
        const istekler: any[] = musteri?.musteri_istekler ?? [];
        const tipler = [...new Set(istekler.flatMap((i: any) => i.tip ? i.tip.split(',').map((t: string) => t.trim()) : []))].filter(Boolean) as string[];
        const konumlar = [...new Set(istekler.flatMap((i: any) => i.tercih_konum ? i.tercih_konum.split('|').map((k: string) => k.trim()) : []))].filter(Boolean) as string[];
        const butceler = istekler.flatMap((i: any) => {
          const min = i.butce_min ? `₺${Number(i.butce_min).toLocaleString('tr-TR')}` : null;
          const max = i.butce_max ? `₺${Number(i.butce_max).toLocaleString('tr-TR')}` : null;
          if (min && max) return [`${min} – ${max}`];
          if (min) return [`min ${min}`];
          if (max) return [`max ${max}`];
          return [];
        });
        const odalar = [...new Set(istekler.map((i: any) => i.min_oda).filter(Boolean))] as string[];
        const tags: {label:string;kind:'tip'|'konum'|'butce'|'oda'}[] = [
          ...tipler.slice(0, 3).map(x => ({ label: x, kind: 'tip' as const })),
          ...konumlar.slice(0, 2).map(x => ({ label: x, kind: 'konum' as const })),
          ...butceler.slice(0, 2).map(x => ({ label: x, kind: 'butce' as const })),
          ...odalar.slice(0, 1).map(x => ({ label: `Min ${x}`, kind: 'oda' as const })),
        ];
        return { id: b.id, tip: b.tip, baslik, alt, hedefId, tarih: b.created_at, foto, okundu: !!b.okundu_at, veri, musteriId: b.musteri_id ?? undefined, tags };
      }
      case 'takip': {
        baslik = musteriLabel || '?';
        const t = veri.takip_tarihi;
        if (t) { const [y, mo, d] = String(t).split('-'); alt = `Takip tarihi: ${d}.${mo}.${y}`; }
        else alt = 'Takip tarihi geldi';
        hedefId = b.musteri_id ?? '';
        break;
      }
      case 'sessiz':
        baslik = musteriLabel || '?';
        alt = '7+ gündür iletişim yok';
        hedefId = b.musteri_id ?? '';
        break;
      case 'gorev-gecikti':
        baslik = musteriLabel || '?';
        alt = `Gecikmiş görev: "${veri.baslik ?? gorev?.baslik ?? ''}"`;
        hedefId = b.musteri_id ?? '';
        break;
      case 'asistan': {
        const mesaj = String(veri.mesaj ?? '').replace(/[#*_`]/g, '').replace(/\[ilan:\s*(\d+)\]/g, 'ilan $1').trim();
        if (veri.tip === 'acik-is' || veri.tip === 'acik-is-ozet') { baslik = veri.tip === 'acik-is' ? '📋 Açık İş' : '🌙 Açık İşler Özeti'; alt = mesaj; }
        else if (b.musteri_id) { baslik = musteriLabel || '?'; alt = mesaj; }
        else { baslik = veri.tip === 'nobet' ? '🛡 Nöbetçi' : veri.tip === 'satis' ? '💡 Satış Fırsatı' : veri.tip === 'gorev-saat' ? '⏰ Görev Zamanı' : veri.tip === 'sabah' ? '🌅 Sabah Özeti' : veri.tip === 'oglen' ? '☀️ Öğlen Hatırlatması' : '🌙 Akşam Özeti'; alt = mesaj; }
        hedefId = b.musteri_id ?? '';
        break;
      }
    }
    return { id: b.id, tip: b.tip, baslik, alt, hedefId, tarih: b.created_at, foto, okundu: !!b.okundu_at, veri, musteriId: b.musteri_id ?? undefined };
  }

  // Realtime: DB tetiği (migration_bildirim_broadcast.sql) değişen id'leri tek mesajda yollar; liste baştan çekilmez
  const bildirimlerRef = useRef(bildirimler);
  bildirimlerRef.current = bildirimler;

  async function bildirimDegisim(p: { okundu?: string[]; okunmadi?: string[]; silindi?: string[]; yeni?: string[] }) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const yeniIds = p.yeni ?? [];
    // yeni satır ilan/müşteri join'i ister; çok fazlaysa (URL sınırı) listeyi baştan çek
    if (yeniIds.length > 50) { fetchBildirimler(); return; }
    let eklenen: typeof bildirimler[number][] = [];
    if (yeniIds.length) {
      const { data } = await supabase.from('bildirimler').select(BILDIRIM_SELECT)
        .in('id', yeniIds).eq('user_id', session.user.id).is('silindi_at', null);
      eklenen = (data ?? []).map(mapBildirim);
    }
    const okundu = new Set(p.okundu ?? []), okunmadi = new Set(p.okunmadi ?? []), silindi = new Set(p.silindi ?? []);
    const prev = bildirimlerRef.current;
    const mevcut = new Set(prev.map(b => b.id));
    const next = [
      ...eklenen.filter(b => !mevcut.has(b.id)),
      ...prev.filter(b => !silindi.has(b.id)).map(b =>
        okundu.has(b.id) && !b.okundu ? { ...b, okundu: true }
        : okunmadi.has(b.id) && b.okundu ? { ...b, okundu: false }
        : b),
    ];
    bildirimlerRef.current = next;
    setBildirimler(next);
    const f = filtreRef.current;
    if (!f.tip && !f.okunmamis && !f.asc) cacheSet(`app_bildirimler_${session.user.id}`, next.slice(0, BILDIRIM_SAYFA));
    fetchSayilar();
  }

  function bildirimSorgu(uid: string, from: number, to: number) {
    const f = filtreRef.current;
    let q = supabase.from('bildirimler').select(BILDIRIM_SELECT)
      .eq('user_id', uid).is('silindi_at', null);
    if (f.tip) q = q.eq('tip', f.tip);
    if (f.okunmamis) q = q.is('okundu_at', null);
    // aynı anda üretilen bildirimlerin created_at'i eşit olabilir → id ikinci anahtar, sayfalar kaymasın
    return q.order('created_at', { ascending: f.asc }).order('id', { ascending: f.asc }).range(from, to);
  }

  async function fetchSayilar() {
    const { data } = await supabase.rpc('bildirim_sayilari');
    if (data) setSayilar(data as any);
  }

  async function fetchBildirimler(seedFromCache = false, sifirla = false) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const cacheKey = `app_bildirimler_${session.user.id}`;
    const f = filtreRef.current;
    const varsayilan = !f.tip && !f.okunmamis && !f.asc;
    if (seedFromCache) {
      const cached = await cacheGet<any[]>(cacheKey);
      if (cached) setBildirimler(cached.slice(0, BILDIRIM_SAYFA));
    }
    const no = ++istekNoRef.current;
    // yenilemede (ön plana dönüş) ekrandaki kadarını tazele; filtre değişince baştan SAYFA
    const adet = sifirla ? BILDIRIM_SAYFA : Math.min(Math.max(bildirimlerRef.current.length, BILDIRIM_SAYFA), 200);
    const { data } = await bildirimSorgu(session.user.id, 0, adet - 1);
    if (no !== istekNoRef.current) return; // daha yeni bir istek başladı
    if (data) {
      const mapped = data.map(mapBildirim);
      bildirimlerRef.current = mapped;
      setBildirimler(mapped);
      setHepsiYuklendi(data.length < adet);
      if (varsayilan) cacheSet(cacheKey, mapped.slice(0, BILDIRIM_SAYFA));
    }
    fetchSayilar();
  }

  async function devamiYukle() {
    if (devamYukleniyorRef.current || hepsiRef.current) return;
    devamYukleniyorRef.current = true;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const no = istekNoRef.current;
      const mevcut = bildirimlerRef.current.length;
      const { data } = await bildirimSorgu(session.user.id, mevcut, mevcut + BILDIRIM_SAYFA - 1);
      if (no !== istekNoRef.current || !data) return; // filtre değişti, bu sayfa eski
      const var_ = new Set(bildirimlerRef.current.map(b => b.id));
      const next = [...bildirimlerRef.current, ...data.map(mapBildirim).filter(b => !var_.has(b.id))];
      bildirimlerRef.current = next;
      setBildirimler(next);
      setHepsiYuklendi(data.length < BILDIRIM_SAYFA);
    } finally {
      devamYukleniyorRef.current = false;
    }
  }

  async function bildirimDetayAc(b: {id:string;tip:string;baslik:string;alt:string;hedefId:string;tarih:string;foto?:string|null;okundu:boolean;veri:any}) {
    if (b.tip === 'asistan' && String(b.veri?.tip ?? '').startsWith('acik-is')) {
      // Açık iş hatırlatması → Jarvis Açık İşler listesi (butonlar orada)
      router.navigate({ pathname: '/(tabs)/jarvis', params: { acikIsler: String(Date.now()) } } as any);
      return;
    }
    if (b.tip === 'asistan' && ['nobet', 'satis'].includes(String(b.veri?.tip ?? ''))) {
      // Nöbetçi/satış önerisi → Jarvis ana sayfası (kartlar orada)
      router.navigate({ pathname: '/(tabs)/jarvis', params: { rapor: String(Date.now()) } } as any);
      return;
    }
    setDetayBildirim(b);
    setDetayListe([]);
    setMusteriDetay(null);
    setIlanData(null);
    setDetayYukleniyor(true);
    if (b.tip === 'eslesme-musteri') {
      const ilanIds: string[] | undefined = b.veri?.eslesen_ilan_ids;
      const ilanSel = supabase.from('ilanlar').select('id, baslik, fiyat, konum, ilce, mahalle, kategori, fotograflar, tip, kat_sayisi, bulundugu_kat, bina_yasi, oda_sayisi, ilan_ozellikler(ozellik_id)').eq('durum', 'Aktif');
      const [{ data: musteri }, { data: rpc }, { data: istekler }, { data: ilanlar }] = await Promise.all([
        supabase.from('musteriler').select('id, ad, soyad, telefon, durum, etiketler, musteri_tipi').eq('id', b.hedefId).single(),
        supabase.rpc('get_musteri_detay', { mid: b.hedefId }),
        supabase.from('musteri_istekler').select('*, musteri_istek_ozellikler(ozellik_id)').eq('musteri_id', b.hedefId),
        ilanIds && ilanIds.length ? ilanSel.in('id', ilanIds) : ilanSel,
      ]);
      if (musteri) {
        setMusteriDetay({
          ...musteri,
          notlar: ((rpc?.notlar ?? []) as any[]).slice(0, 5),
          iletisim: (rpc?.iletisim ?? []) as any[],
          istekler: (istekler ?? []) as any[],
        });
      }
      if (ilanIds && ilanIds.length) {
        setDetayListe(ilanlar ?? []);
      } else if (istekler?.length) {
        setDetayListe((ilanlar ?? []).filter((ilan: any) => (istekler ?? []).some((istek: any) => istekEslesiyor(istek, ilan))));
      } else {
        setDetayListe([]);
      }
    } else if (b.tip === 'eslesme-ilan' || b.tip === 'fiyat-indi') {
      const ids: string[] | undefined = b.veri?.eslesen_musteri_ids;
      const baseSel = supabase.from('musteriler').select('id, ad, soyad, telefon, durum, etiketler, musteri_tipi, musteri_istekler(tip, satilik_kiralik, butce_min, butce_max, tercih_konum, min_oda, bina_yasi, kat_sayisi, bulundugu_kat, musteri_istek_ozellikler(ozellik_id))');
      const [{ data: tumMusteriler }, { data: ilan }] = await Promise.all([
        ids && ids.length ? baseSel.in('id', ids) : baseSel,
        supabase.from('ilanlar').select('*, ilan_ozellikler(ozellik_id)').eq('id', b.hedefId).single(),
      ]);
      setIlanData(ilan ?? null);
      if (ilan) {
        const list = ids && ids.length
          ? ((tumMusteriler ?? []) as any[]).filter((m: any) => (m.durum ?? 'Aktif') === 'Aktif')
          : ((tumMusteriler ?? []) as any[]).filter((m: any) => (m.durum ?? 'Aktif') === 'Aktif' && eslesenMi(m, ilan));
        setDetayListe(list);
      }
    } else if (b.tip === 'takip' || b.tip === 'gorev-gecikti' || b.tip === 'sessiz' || (b.tip === 'asistan' && b.hedefId)) {
      const [{ data: mInfo }, { data: rpc }, { data: istekler }] = await Promise.all([
        supabase.from('musteriler').select('id, ad, soyad, telefon, durum, etiketler, musteri_tipi').eq('id', b.hedefId).single(),
        supabase.rpc('get_musteri_detay', { mid: b.hedefId }),
        supabase.from('musteri_istekler').select('id, tip, butce_min, butce_max, tercih_konum, min_oda, bina_yasi').eq('musteri_id', b.hedefId),
      ]);
      if (mInfo) {
        setMusteriDetay({
          ...mInfo,
          notlar: ((rpc?.notlar ?? []) as any[]).slice(0, 5),
          iletisim: (rpc?.iletisim ?? []) as any[],
          istekler: (istekler ?? []) as any[],
        });
      }
    }
    setDetayYukleniyor(false);
  }

  async function musteriDetayAc(m: any) {
    setMusteriDetayYukleniyor(true);
    setMusteriDetay({ ...m });
    const [{ data: rpc }, { data: istekler }] = await Promise.all([
      supabase.rpc('get_musteri_detay', { mid: m.id }),
      supabase.from('musteri_istekler').select('id, tip, butce_min, butce_max, tercih_konum, min_oda, bina_yasi').eq('musteri_id', m.id),
    ]);
    setMusteriDetay({
      ...m,
      notlar: ((rpc?.notlar ?? []) as any[]).slice(0, 5),
      iletisim: (rpc?.iletisim ?? []) as any[],
      istekler: (istekler ?? []) as any[],
    });
    setMusteriDetayYukleniyor(false);
  }

  function inlineFormlariKapat() {
    setInlineNotAcik(false); setInlineNotIcerik(''); setInlineNotSaving(false); setInlineNotEditId(null);
    setInlineDuzenleAcik(false); setInlineDzSaving(false);
  }

  useEffect(() => { if (!musteriDetay) inlineFormlariKapat(); }, [musteriDetay]);

  function inlineDuzenleAc() {
    if (!musteriDetay) return;
    setDzAd(musteriDetay.ad ?? '');
    setDzSoyad(musteriDetay.soyad ?? '');
    setDzTel(musteriDetay.telefon ?? '');
    setDzEtiket(musteriDetay.etiketler ?? '');
    setDzDurum(musteriDetay.durum ?? 'Aktif');
    setDzTipi(musteriDetay.musteri_tipi ?? 'Bireysel');
    setInlineNotAcik(false);
    setInlineDuzenleAcik(true);
  }

  async function inlineDuzenleKaydet() {
    if (!musteriDetay || inlineDzSaving) return;
    if (!dzAd.trim()) { Alert.alert('Hata', 'Ad boş olamaz'); return; }
    setInlineDzSaving(true);
    const guncel = {
      ad: dzAd.trim(),
      soyad: dzSoyad.trim() || null,
      telefon: dzTel.trim() || null,
      etiketler: dzEtiket.trim() || null,
      durum: dzDurum || null,
      musteri_tipi: dzTipi || null,
    };
    const { error } = await supabase.from('musteriler').update(guncel).eq('id', musteriDetay.id);
    setInlineDzSaving(false);
    if (error) { Alert.alert('Hata', error.message); return; }
    setMusteriDetay((prev: any) => prev ? { ...prev, ...guncel } : prev);
    setInlineDuzenleAcik(false);
  }

  async function inlineNotKaydet() {
    if (!musteriDetay || inlineNotSaving) return;
    const icerik = inlineNotIcerik.trim();
    if (!icerik) return;
    setInlineNotSaving(true);
    const tarih = inlineNotTarih.toISOString();
    if (inlineNotEditId) {
      const editId = inlineNotEditId;
      const { error } = await supabase.from('musteri_notlar').update({ icerik, tarih }).eq('id', editId);
      setInlineNotSaving(false);
      if (error) { Alert.alert('Hata', error.message); return; }
      setMusteriDetay((prev: any) => prev ? { ...prev, notlar: (prev.notlar ?? []).map((n: any) => n.id === editId ? { ...n, icerik, tarih } : n)
        .sort((a: any, b: any) => new Date(b.tarih).getTime() - new Date(a.tarih).getTime()) } : prev);
    } else {
      const { data, error } = await supabase.from('musteri_notlar')
        .insert({ musteri_id: musteriDetay.id, icerik, tarih }).select().single();
      setInlineNotSaving(false);
      if (error) { Alert.alert('Hata', error.message); return; }
      setMusteriDetay((prev: any) => prev ? { ...prev, notlar: [data, ...(prev.notlar ?? [])]
        .sort((a: any, b: any) => new Date(b.tarih).getTime() - new Date(a.tarih).getTime()).slice(0, 5) } : prev);
    }
    setInlineNotPicker(null);
    setInlineNotIcerik('');
    setInlineNotEditId(null);
    setInlineNotAcik(false);
  }

  function inlineNotDuzenleAc(n: any) {
    setInlineDuzenleAcik(false);
    setInlineNotEditId(n.id);
    setInlineNotIcerik(n.icerik ?? '');
    setInlineNotTarih(n.tarih ? new Date(n.tarih) : new Date());
    setInlineNotPicker(null);
    setInlineNotAcik(true);
  }

  function inlineNotSil(notId: string) {
    Alert.alert('Notu Sil', 'Bu not silinsin mi?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('musteri_notlar').delete().eq('id', notId);
        if (error) { Alert.alert('Hata', error.message); return; }
        setMusteriDetay((prev: any) => prev ? { ...prev, notlar: (prev.notlar ?? []).filter((n: any) => n.id !== notId) } : prev);
        if (inlineNotEditId === notId) { setInlineNotEditId(null); setInlineNotIcerik(''); setInlineNotAcik(false); }
      }},
    ]);
  }

  async function toggleOkundu(id: string) {
    const b = bildirimler.find(x => x.id === id);
    if (!b) return;
    const yeni = !b.okundu;
    setBildirimler(prev => prev.map(x => x.id === id ? { ...x, okundu: yeni } : x));
    await supabase.from('bildirimler').update({ okundu_at: yeni ? new Date().toISOString() : null }).eq('id', id);
    fetchSayilar();
  }

  async function bildirimSil(id: string) {
    setBildirimler(prev => prev.filter(x => x.id !== id));
    await supabase.from('bildirimler').update({ silindi_at: new Date().toISOString() }).eq('id', id);
    fetchSayilar();
  }

  async function tumunuOkunduYap() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    // tip filtresi seçiliyse sadece o tip okundu olur
    const tip = aktifFiltre;
    // liste kısmi: yüklenmemiş okunmamışlar da olabilir → sayıya bak, yerel listeye değil
    if (sayilar ? (tip ? !(sayilar.tipler[tip] > 0) && !bildirimler.some(b => !b.okundu && b.tip === tip) : sayilar.okunmamis === 0) : !bildirimler.some(b => !b.okundu && (!tip || b.tip === tip))) return;
    const onceki = bildirimler;
    setBildirimler(prev => prev.map(x => (!tip || x.tip === tip) ? { ...x, okundu: true } : x));
    // id listesi yerine filtre: yüzlerce id URL'i aşıyor, update sessizce 0 satır yapıyordu
    let q = supabase.from('bildirimler').update({ okundu_at: new Date().toISOString() })
      .eq('user_id', session.user.id).is('okundu_at', null).is('silindi_at', null);
    if (tip) q = q.eq('tip', tip);
    const { error } = await q;
    if (error) setBildirimler(onceki);
    fetchBildirimler(false, true);
  }

  async function musteriTumunuOkundu(musteriId: string) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    if (!bildirimler.some(b => b.musteriId === musteriId && !b.okundu)) return;
    const onceki = bildirimler;
    setBildirimler(prev => prev.map(x => x.musteriId === musteriId ? { ...x, okundu: true } : x));
    const { error } = await supabase.from('bildirimler').update({ okundu_at: new Date().toISOString() })
      .eq('user_id', session.user.id).eq('musteri_id', musteriId).is('okundu_at', null).is('silindi_at', null);
    if (error) setBildirimler(onceki);
    fetchSayilar();
  }

  async function onRefresh() {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }

  async function fetchData() {
    let adStr = '';
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (user) {
      const { data: profil } = await supabase.from('profiller').select('ad, soyad').eq('id', user.id).single();
      adStr = profil?.ad ? [profil.ad, profil.soyad].filter(Boolean).join(' ') : (user.email?.split('@')[0] ?? '');
      setUserName(adStr);
    }

    const [ilanRes, musteriRes, eslesmeRes] = await Promise.all([
      supabase.from('ilanlar').select('id', { count: 'exact' }),
      supabase.from('musteriler').select('id', { count: 'exact' }),
      supabase.from('eslesmeler').select('id', { count: 'exact' }),
    ]);

    setIlanSayisi(ilanRes.count ?? 0);
    setMusteriSayisi(musteriRes.count ?? 0);
    setEslesmeSayisi(eslesmeRes.count ?? 0);

    const { data: eslesmeler } = await supabase
      .from('eslesmeler')
      .select('*, musteri:musteriler(ad, soyad), ilan:ilanlar(baslik, fiyat, fotograflar)')
      .order('olusturma_tarihi', { ascending: false })
      .limit(5);

    if (eslesmeler) setYeniEslesmeler(eslesmeler as Eslesme[]);

    const bugun = new Date().toISOString().split('T')[0];
    const { data: takip } = await supabase
      .from('musteriler')
      .select('id, ad, soyad, telefon, takip_tarihi')
      .lte('takip_tarihi', bugun)
      .not('takip_tarihi', 'is', null)
      .order('takip_tarihi', { ascending: true })
      .limit(10);
    if (takip) setTakipMusteriler(takip);

    const { data: mListe } = await supabase.from('musteriler').select('id, ad, soyad, etiketler').order('ad');
    if (mListe) setMusteriListesi(mListe);

    cacheSet(DASH_CACHE, {
      userName: adStr,
      ilanSayisi: ilanRes.count ?? 0,
      musteriSayisi: musteriRes.count ?? 0,
      takipMusteriler: takip ?? [],
    });
  }

  async function fetchGorevDashboard(filtre: 'gecmis' | 'bugun' | 'yarin' | '7gun' | 'tumu') {
    const baslangic = new Date();
    baslangic.setHours(0, 0, 0, 0);

    let q = supabase
      .from('musteri_gorevler')
      .select('id, baslik, hedef_tarih, musteri_id, musteriler(ad, soyad, etiketler)')
      .eq('tamamlandi', false)
      .not('hedef_tarih', 'is', null)
      .order('hedef_tarih', { ascending: filtre !== 'bugun' });

    if (filtre === 'gecmis') {
      q = q.lt('hedef_tarih', new Date().toISOString());
    } else if (filtre === 'bugun') {
      const bitis = new Date(baslangic); bitis.setDate(bitis.getDate() + 1);
      q = q.lt('hedef_tarih', bitis.toISOString());
    } else if (filtre === 'yarin') {
      const yBaslangic = new Date(baslangic); yBaslangic.setDate(yBaslangic.getDate() + 1);
      const yBitis = new Date(yBaslangic); yBitis.setDate(yBitis.getDate() + 1);
      q = q.gte('hedef_tarih', yBaslangic.toISOString()).lt('hedef_tarih', yBitis.toISOString());
    } else if (filtre === '7gun') {
      const bitis = new Date(baslangic); bitis.setDate(bitis.getDate() + 7);
      q = q.gte('hedef_tarih', baslangic.toISOString()).lt('hedef_tarih', bitis.toISOString());
    }

    const { data } = await q;
    setGorevDashboard(data ?? []);
    setGorevYuklendi(true);

    const { count } = await supabase.from('musteri_gorevler')
      .select('id', { count: 'exact', head: true })
      .eq('tamamlandi', false)
      .not('hedef_tarih', 'is', null)
      .lt('hedef_tarih', new Date().toISOString());
    setGecmisCount(count ?? 0);

    if (filtre === 'bugun') cacheSet(GOREV_CACHE, { gorevDashboard: data ?? [], gecmisCount: count ?? 0 });
  }

  async function gorevDuzenleKaydet() {
    if (!editGorev || !editBaslik.trim()) return;
    const dt = new Date(editTarihDate);
    if (editSaatDate) { dt.setHours(editSaatDate.getHours(), editSaatDate.getMinutes(), 0, 0); }
    else { dt.setHours(0, 0, 0, 0); }
    await supabase.from('musteri_gorevler').update({ baslik: editBaslik.trim(), hedef_tarih: dt.toISOString() }).eq('id', editGorev.id);
    yerelBildirimleriYenile();
    setGorevDashboard(prev => prev.map(g => g.id === editGorev.id ? { ...g, baslik: editBaslik.trim(), hedef_tarih: dt.toISOString() } : g));
    setEditGorev(null);
  }

  async function gorevTamamlaDashboard(gorevId: string) {
    await supabase.from('musteri_gorevler').update({ tamamlandi: true }).eq('id', gorevId);
    yerelBildirimleriYenile();
    setGorevDashboard(prev => prev.filter(g => g.id !== gorevId));
  }

  async function gorevSilDashboard(id: string) {
    await supabase.from('musteri_gorevler').delete().eq('id', id);
    yerelBildirimleriYenile();
    setGorevDashboard(prev => prev.filter(g => g.id !== id));
    setGecmisCount(prev => gorevFiltre === 'gecmis' ? Math.max(0, prev - 1) : prev);
    setSilOnayId(null);
  }

  async function genelGorevEkle() {
    if (!genelBaslik.trim()) return;
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return;
    const dt = new Date(genelTarihDate);
    if (genelSaatDate) { dt.setHours(genelSaatDate.getHours(), genelSaatDate.getMinutes(), 0, 0); }
    else { dt.setHours(0, 0, 0, 0); }
    await supabase.from('musteri_gorevler').insert({ baslik: genelBaslik.trim(), hedef_tarih: dt.toISOString(), user_id: user.id, tamamlandi: false, ...(genelMusteriId ? { musteri_id: genelMusteriId } : {}) });
    yerelBildirimleriYenile();
    setGenelBaslik(''); setGenelTarihDate(new Date()); setGenelSaatDate(null); setGenelMusteriId(null); setGenelMusteriArama(''); setGenelGorevModal(false);
    fetchGorevDashboard(gorevFiltre);
  }

  const hizliAksiyonlar = [
    { label: 'İlan Ekle', icon: '＋', route: '/ilan/ekle', color: Colors.primary },
    { label: 'Müşteri', icon: '👤', route: '/(tabs)/musteriler', color: Colors.secondaryContainer },
  ];


  return (
    <SafeAreaView style={styles.container}>
      <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >

        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>Merhaba, {userName} 👋</Text>
            <Text style={styles.subGreeting}>Portföyünüzde güncel veriler</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TouchableOpacity style={styles.bildirimWrap} onPress={() => setBildirimModal(true)}>
              <Text style={styles.bildirimIcon}>🔔</Text>
              {okunmamisSayisi > 0 && (
                <View style={styles.bildirimBadge}>
                  <Text style={styles.bildirimBadgeText}>{okunmamisSayisi}</Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={styles.avatar} onPress={() => router.push('/profil/duzenle' as any)}>
              <Text style={styles.avatarText}>{userName[0]?.toUpperCase()}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Filigran temizleme durumu (aktif iş varsa görünür) */}
        <FiligranDurumKarti />

        {/* Hızlı Aksiyonlar */}
        <View style={styles.section}>
          <View style={styles.aksiyonRow}>
            {hizliAksiyonlar.map((a) => (
              <TouchableOpacity key={a.label} style={styles.aksiyon} onPress={() => router.push(a.route as any)}>
                <View style={[styles.aksiyonIcon, { backgroundColor: a.color }]}>
                  <Text style={styles.aksiyonEmoji}>{a.icon}</Text>
                </View>
                <Text style={styles.aksiyonLabel}>{a.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Görevler */}
        <View style={styles.section}>
          <View style={{ marginBottom: Spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.bildirimDot, { backgroundColor: '#16a34a' }]} />
                <Text style={styles.sectionTitle}>Görevler</Text>
                {gecmisCount > 0 && (
                  <View style={{ backgroundColor: '#ef4444', borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{gecmisCount}</Text>
                  </View>
                )}
              </View>
              <TouchableOpacity onPress={() => setGenelGorevModal(true)} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, backgroundColor: 'rgba(59,130,246,0.18)' }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#93c5fd' }}>＋ Ekle</Text>
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
              {([['gecmis','Gecikmiş'],['bugun','Bugün'],['yarin','Yarın'],['7gun','7 Gün'],['tumu','Tümü']] as ['gecmis'|'bugun'|'yarin'|'7gun'|'tumu', string][]).map(([f, label]) => (
                <TouchableOpacity key={f} onPress={() => { setGorevFiltre(f); fetchGorevDashboard(f); }}
                  style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, backgroundColor: gorevFiltre === f ? (f === 'gecmis' ? '#ef4444' : '#16a34a') : Colors.surfaceContainerHigh }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: gorevFiltre === f ? '#fff' : (f === 'gecmis' && gecmisCount > 0 ? '#ef4444' : Colors.onSurfaceVariant) }}>
                    {label}{f === 'gecmis' && gecmisCount > 0 && gorevFiltre !== 'gecmis' ? ` ${gecmisCount}` : ''}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          {!gorevYuklendi ? (
            <View style={{ padding: 16, alignItems: 'center' }}><ActivityIndicator color={Colors.primary} /></View>
          ) : gorevDashboard.length === 0 ? (
            <View style={{ padding: 16, backgroundColor: gorevFiltre === 'gecmis' ? 'rgba(239,68,68,0.10)' : 'rgba(34,197,94,0.12)', borderRadius: 10, alignItems: 'center' }}>
              <Text style={{ fontSize: 13, color: gorevFiltre === 'gecmis' ? '#ef4444' : '#16a34a', fontWeight: '500' }}>
                {gorevFiltre === 'gecmis' ? 'Gecikmiş görev yok 🎉' : gorevFiltre === 'bugun' ? 'Bugün için görev yok 🎉' : gorevFiltre === 'yarin' ? 'Yarın için görev yok 🎉' : gorevFiltre === '7gun' ? '7 günlük görev yok 🎉' : 'Aktif görev yok 🎉'}
              </Text>
            </View>
          ) : (
            gorevDashboard.map(g => {
              const d = g.hedef_tarih ? new Date(g.hedef_tarih) : null;
              const hasTime = d && (d.getHours() !== 0 || d.getMinutes() !== 0);
              const pad = (n: number) => String(n).padStart(2, '0');
              const saatStr = hasTime && d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : null;
              const tarihStr = d ? `${pad(d.getDate())}.${pad(d.getMonth()+1)}.${d.getFullYear()}${saatStr ? ` ⏰ ${saatStr}` : ''}` : '';
              const gecmis = gorevFiltre === 'gecmis' || (d !== null && d < new Date());
              const m = g.musteriler;
              const musteriLabel = [m?.etiketler ? `#${m.etiketler}` : null, m?.ad, m?.soyad].filter(Boolean).join(' ');
              return (
                <TouchableOpacity key={g.id} onPress={() => g.musteri_id ? router.push(`/musteri/${g.musteri_id}` as any) : null}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: gecmis ? 'rgba(239,68,68,0.10)' : Colors.surface, borderRadius: 10, borderWidth: 1, borderColor: gecmis ? 'rgba(239,68,68,0.4)' : Colors.outlineVariant, borderLeftWidth: 3, borderLeftColor: gecmis ? '#ef4444' : '#16a34a', marginBottom: 6 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: Colors.onSurface }}>{g.baslik}</Text>
                    <Text style={{ fontSize: 11, color: gecmis ? '#ef4444' : Colors.onSurfaceVariant, marginTop: 2 }}>
                      {musteriLabel || '—'}{tarihStr ? ` · 📅 ${tarihStr}` : ''}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => gorevTamamlaDashboard(g.id)}
                    style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(34,197,94,0.12)', borderRadius: 6, borderWidth: 1, borderColor: 'rgba(134,239,172,0.5)' }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#16a34a' }}>✓</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => Alert.alert('Görev', g.baslik, [
                    { text: 'Düzenle', onPress: () => { const dt = g.hedef_tarih ? new Date(g.hedef_tarih) : new Date(); setEditGorev(g); setEditBaslik(g.baslik); setEditTarihDate(dt); setEditSaatDate(g.hedef_tarih && (new Date(g.hedef_tarih).getHours()!==0||new Date(g.hedef_tarih).getMinutes()!==0) ? dt : null); } },
                    { text: 'Sil', style: 'destructive', onPress: () => gorevSilDashboard(g.id) },
                    { text: 'İptal', style: 'cancel' },
                  ])} style={{ paddingHorizontal: 8, paddingVertical: 6, backgroundColor: Colors.surfaceContainerHigh, borderRadius: 6 }}>
                    <Text style={{ fontSize: 16, color: Colors.onSurfaceVariant, fontWeight: '700' }}>⋯</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })
          )}
        </View>

        {/* Görev Düzenle Modal */}
        <Modal visible={!!editGorev} transparent animationType="fade" onRequestClose={() => setEditGorev(null)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
            <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, padding: 22, width: '100%', maxWidth: 360 }}>
              <Text style={{ fontWeight: '700', fontSize: 15, marginBottom: 6, color: Colors.onSurface }}>✏️ Görevi Düzenle</Text>
              {editGorev && (() => { const m = editGorev.musteriler; const lbl = [m?.etiketler ? `#${m.etiketler}` : null, m?.ad, m?.soyad].filter(Boolean).join(' '); return lbl ? <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant, marginBottom: 10 }}>{lbl}</Text> : null; })()}
              <TextInput value={editBaslik} onChangeText={setEditBaslik} placeholder="Görev başlığı" placeholderTextColor={Colors.onSurfaceVariant}
                style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, padding: 10, fontSize: 13, marginBottom: 8, color: Colors.onSurface }} />
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowEditTarihPicker(true); }} style={{ flex: 1, padding: 10, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8 }}>
                  <Text style={{ fontSize: 13, color: Colors.onSurface }}>📅 {editTarihDate.toLocaleDateString('tr-TR')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowEditSaatPicker(true); }} style={{ width: 90, padding: 10, borderWidth: 1, borderColor: editSaatDate ? 'rgba(134,239,172,0.5)' : Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: editSaatDate ? '#16a34a' : Colors.onSurfaceVariant }}>
                    {editSaatDate ? `⏰ ${String(editSaatDate.getHours()).padStart(2,'0')}:${String(editSaatDate.getMinutes()).padStart(2,'0')}` : '⏰ Saat'}
                  </Text>
                </TouchableOpacity>
              </View>
              {editSaatDate && !showEditTarihPicker && !showEditSaatPicker && (
                <TouchableOpacity onPress={() => setEditSaatDate(null)} style={{ marginBottom: 12, alignItems: 'center' }}>
                  <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>Saati kaldır ✕</Text>
                </TouchableOpacity>
              )}
              {showEditTarihPicker && <>
                <DateTimePicker value={editTarihDate} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'calendar'} locale="tr-TR" onChange={(_, d) => { if (d) { setEditTarihDate(d); if (Platform.OS === 'android') setShowEditTarihPicker(false); } }} />
                <TouchableOpacity onPress={() => setShowEditTarihPicker(false)} style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 24, marginTop: 4 }}>
                  <Text style={{ color: '#60a5fa', fontWeight: '700', fontSize: 14 }}>Tamam</Text>
                </TouchableOpacity>
              </>}
              {showEditSaatPicker && <>
                <DateTimePicker value={editSaatDate ?? new Date()} mode="time" is24Hour display="spinner" onChange={(_, d) => { if (d) setEditSaatDate(d); }} />
                <TouchableOpacity onPress={() => setShowEditSaatPicker(false)} style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 24, marginTop: 4 }}>
                  <Text style={{ color: '#60a5fa', fontWeight: '700', fontSize: 14 }}>Tamam</Text>
                </TouchableOpacity>
              </>}
              {!showEditTarihPicker && !showEditSaatPicker && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity onPress={() => setEditGorev(null)} style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontWeight: '500' }}>İptal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={gorevDuzenleKaydet} style={{ flex: 1, padding: 12, backgroundColor: '#3b82f6', borderRadius: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: '#fff', fontWeight: '700' }}>Kaydet</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </Modal>

        {/* Takip Bildirimleri */}
        {takipMusteriler.length > 0 && (
          <View style={styles.section} onLayout={e => { takipY.current = e.nativeEvent.layout.y; }}>
        {/* Genel Görev Ekle Modal */}
        <Modal visible={genelGorevModal} transparent animationType="fade" onRequestClose={() => setGenelGorevModal(false)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
            <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, padding: 22, width: '100%', maxWidth: 360 }}>
              <Text style={{ fontWeight: '700', fontSize: 15, marginBottom: 12, color: Colors.onSurface }}>＋ Görev Ekle</Text>
              <TextInput value={genelBaslik} onChangeText={setGenelBaslik} placeholder="Görev başlığı" placeholderTextColor={Colors.onSurfaceVariant}
                style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, padding: 10, fontSize: 13, marginBottom: 8, color: Colors.onSurface }} />
              {genelMusteriId ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderWidth: 1, borderColor: 'rgba(134,239,172,0.5)', borderRadius: 8, backgroundColor: 'rgba(34,197,94,0.12)', marginBottom: 8 }}>
                  <Text style={{ fontSize: 13, color: '#86efac', fontWeight: '600', flex: 1 }}>
                    {(() => { const m = musteriListesi.find(x => x.id === genelMusteriId); return [m?.etiketler ? `#${m.etiketler}` : null, m?.ad, m?.soyad].filter(Boolean).join(' '); })()}
                  </Text>
                  <TouchableOpacity onPress={() => { setGenelMusteriId(null); setGenelMusteriArama(''); }}>
                    <Text style={{ color: Colors.onSurfaceVariant, fontSize: 14 }}>✕</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ marginBottom: 8 }}>
                  <TextInput value={genelMusteriArama} onChangeText={setGenelMusteriArama} placeholder="Müşteri ara (opsiyonel)" placeholderTextColor={Colors.onSurfaceVariant}
                    style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, padding: 10, fontSize: 13, color: Colors.onSurface }} />
                  {genelMusteriArama.trim().length > 0 && (
                    <View style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, marginTop: 2, maxHeight: 140, overflow: 'hidden' }}>
                      {musteriListesi.filter(m => `${m.ad} ${m.soyad ?? ''} ${m.etiketler ?? ''}`.toLowerCase().includes(genelMusteriArama.toLowerCase())).slice(0,6).map(m => (
                        <TouchableOpacity key={m.id} onPress={() => { setGenelMusteriId(m.id); setGenelMusteriArama(''); }}
                          style={{ padding: 10, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerHigh }}>
                          <Text style={{ fontSize: 13, color: Colors.onSurface }}>{[m.etiketler ? `#${m.etiketler}` : null, m.ad, m.soyad].filter(Boolean).join(' ')}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              )}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowGenelTarihPicker(true); }} style={{ flex: 1, padding: 10, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8 }}>
                  <Text style={{ fontSize: 13, color: Colors.onSurface }}>📅 {genelTarihDate.toLocaleDateString('tr-TR')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowGenelSaatPicker(true); }} style={{ width: 90, padding: 10, borderWidth: 1, borderColor: genelSaatDate ? 'rgba(134,239,172,0.5)' : Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: genelSaatDate ? '#16a34a' : Colors.onSurfaceVariant }}>
                    {genelSaatDate ? `⏰ ${String(genelSaatDate.getHours()).padStart(2,'0')}:${String(genelSaatDate.getMinutes()).padStart(2,'0')}` : '⏰ Saat'}
                  </Text>
                </TouchableOpacity>
              </View>
              {genelSaatDate && !showGenelTarihPicker && !showGenelSaatPicker && (
                <TouchableOpacity onPress={() => setGenelSaatDate(null)} style={{ marginBottom: 10, alignItems: 'center' }}>
                  <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>Saati kaldır ✕</Text>
                </TouchableOpacity>
              )}
              {showGenelTarihPicker && <>
                <DateTimePicker value={genelTarihDate} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'calendar'} locale="tr-TR" onChange={(_, d) => { if (d) { setGenelTarihDate(d); if (Platform.OS === 'android') setShowGenelTarihPicker(false); } }} />
                <TouchableOpacity onPress={() => setShowGenelTarihPicker(false)} style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 24, marginTop: 4 }}>
                  <Text style={{ color: '#60a5fa', fontWeight: '700', fontSize: 14 }}>Tamam</Text>
                </TouchableOpacity>
              </>}
              {showGenelSaatPicker && <>
                <DateTimePicker value={genelSaatDate ?? new Date()} mode="time" is24Hour display="spinner" onChange={(_, d) => { if (d) setGenelSaatDate(d); }} />
                <TouchableOpacity onPress={() => setShowGenelSaatPicker(false)} style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 24, marginTop: 4 }}>
                  <Text style={{ color: '#60a5fa', fontWeight: '700', fontSize: 14 }}>Tamam</Text>
                </TouchableOpacity>
              </>}
              {!showGenelTarihPicker && !showGenelSaatPicker && (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                  <TouchableOpacity onPress={() => { setGenelGorevModal(false); setGenelBaslik(''); setGenelTarihDate(new Date()); setGenelSaatDate(null); setGenelMusteriId(null); setGenelMusteriArama(''); }}
                    style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontWeight: '500' }}>İptal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={genelGorevEkle}
                    style={{ flex: 1, padding: 12, backgroundColor: genelBaslik.trim() ? '#16a34a' : Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: genelBaslik.trim() ? '#fff' : Colors.onSurfaceVariant, fontWeight: '700' }}>Ekle</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </Modal>

        {/* Görev Sil Onay */}
        <Modal visible={!!silOnayId} transparent animationType="fade" onRequestClose={() => setSilOnayId(null)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
            <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, padding: 22, width: '100%', maxWidth: 320 }}>
              <Text style={{ fontWeight: '700', fontSize: 15, marginBottom: 8 }}>🗑 Görevi Sil</Text>
              <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, marginBottom: 20 }}>Bu görev kalıcı olarak silinecek. Emin misiniz?</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity onPress={() => setSilOnayId(null)} style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontWeight: '500' }}>İptal</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => silOnayId && gorevSilDashboard(silOnayId)} style={{ flex: 1, padding: 12, backgroundColor: '#ef4444', borderRadius: 8, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: '#fff', fontWeight: '700' }}>Sil</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

            <View style={styles.sectionHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={styles.bildirimDot} />
                <Text style={styles.sectionTitle}>Takip Gerekiyor</Text>
              </View>
              <TouchableOpacity onPress={() => router.push('/(tabs)/musteriler')}>
                <Text style={styles.tümünüGör}>Tümü</Text>
              </TouchableOpacity>
            </View>
            {takipMusteriler.map(m => {
              const bugun = new Date().toISOString().split('T')[0];
              const gecmis = m.takip_tarihi < bugun;
              const [y, mo, d] = m.takip_tarihi.split('-');
              const tarih = `${d}.${mo}.${y}`;
              return (
                <TouchableOpacity
                  key={m.id}
                  style={[styles.takipKart, gecmis && styles.takipKartGecmis]}
                  onPress={() => router.push(`/musteri/${m.id}` as any)}
                >
                  <View style={[styles.takipAvatar, { backgroundColor: gecmis ? 'rgba(239,68,68,0.15)' : Colors.primaryFixed }]}>
                    <Text style={[styles.takipAvatarText, { color: gecmis ? '#fca5a5' : Colors.primary }]}>
                      {m.ad?.[0]?.toUpperCase() ?? '?'}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.takipAd}>{[m.ad, m.soyad].filter(Boolean).join(' ')}</Text>
                    <Text style={[styles.takipTarih, { color: gecmis ? '#fca5a5' : Colors.primary }]}>
                      {gecmis ? '⚠️ Gecikmiş — ' : '📅 '}{tarih}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

      </ScrollView>

      {/* Bildirim Modalı */}
      <Modal visible={bildirimModal} animationType="slide" transparent onRequestClose={() => { setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false); }}>
        <View style={styles.bdModalOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => { setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false); }} />
          <View style={styles.bdModalPanel}>
            <View style={styles.bdModalHeader}>
              {(detayBildirim || musteriDetay) ? (
                <TouchableOpacity onPress={() => {
                  if (musteriDetay && (detayBildirim?.tip === 'eslesme-ilan' || detayBildirim?.tip === 'fiyat-indi')) { setMusteriDetay(null); return; }
                  setDetayBildirim(null); setMusteriDetay(null); setIlanData(null);
                }}>
                  <Text style={styles.bdKapat}>←</Text>
                </TouchableOpacity>
              ) : <View style={{ width: 32 }} />}
              <Text style={styles.bdModalBaslik} numberOfLines={1}>
                {musteriDetay ? [musteriDetay.ad, musteriDetay.soyad].filter(Boolean).join(' ') : detayBildirim ? detayBildirim.baslik : 'Bildirimler'}
              </Text>
              {detayBildirim?.musteriId && bildirimler.some(b => b.musteriId === detayBildirim.musteriId && !b.okundu) ? (
                <TouchableOpacity onPress={() => musteriTumunuOkundu(detayBildirim.musteriId!)} style={{ paddingHorizontal: 8, paddingVertical: 4, marginRight: 6, borderRadius: 6, backgroundColor: 'rgba(76,175,80,0.18)' }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#81C784' }}>✓ Tümü Okundu</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={() => { setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false); }}>
                <Text style={styles.bdKapat}>✕</Text>
              </TouchableOpacity>
            </View>

            {(() => {
              return (
                <View style={{ display: detayBildirim ? 'none' : 'flex', flex: 1 }}>
                  {sirali.length === 0 && !aktifFiltre && !sadeceOkunmamis && hepsiYuklendi ? (
                    <View style={styles.bdBos}>
                      <Text style={styles.bdBosText}>Bildirim yok</Text>
                    </View>
                  ) : filtreliSirali.length === 0 ? (
                    <View style={[styles.bdBos, { flex: 0, paddingTop: 0 }]}>
                      <View style={{ width: '100%', padding: Spacing.md, gap: 8 }}>
                        <TouchableOpacity onPress={tumunuOkunduYap} style={{ alignSelf: 'flex-end' }}>
                          <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, textDecorationLine: 'underline' }}>Tümünü okundu yap</Text>
                        </TouchableOpacity>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          <TouchableOpacity onPress={() => setSortAsc(s => !s)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: Colors.onSurface }}>{sortAsc ? '↑ Eski' : '↓ Yeni'}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setSadeceOkunmamis(v => !v)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: sadeceOkunmamis ? Colors.primary : Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: sadeceOkunmamis ? '#fff' : Colors.onSurface }}>Okunmamış ({okunmamisSayisi})</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setAktifFiltre(null)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: aktifFiltre === null ? Colors.primary : Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: aktifFiltre === null ? '#fff' : Colors.onSurface }}>Tümü ({toplamSayisi})</Text>
                          </TouchableOpacity>
                          {FILTRE_SIRA.filter(t => filtreSayilar[t] > 0).map(t => {
                            const meta = FILTRE_BASLIK[t];
                            const aktif = aktifFiltre === t;
                            return (
                              <TouchableOpacity key={t} onPress={() => setAktifFiltre(t)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: aktif ? Colors.primary : Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                <Text style={{ fontSize: 12 }}>{meta.ico}</Text>
                                <Text style={{ fontSize: 12, fontWeight: '600', color: aktif ? '#fff' : Colors.onSurface }}>{meta.baslik} ({filtreSayilar[t]})</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        <Text style={{ textAlign: 'center', color: Colors.onSurfaceVariant, fontSize: 13, marginTop: 16 }}>Bu kategoride bildirim yok</Text>
                      </View>
                    </View>
                  ) : (
                    <FlatList
                      ref={bildirimListRef}
                      data={filtreliSirali}
                      keyExtractor={b => b.id}
                      contentContainerStyle={{ padding: Spacing.md, gap: 8 }}
                      initialNumToRender={20}
                      maxToRenderPerBatch={10}
                      windowSize={21}
                      onEndReachedThreshold={0.6}
                      onEndReached={() => { devamiYukle(); }}
                      ListFooterComponent={hepsiYuklendi ? undefined : <ActivityIndicator style={{ paddingVertical: 12 }} />}
                      onScrollToIndexFailed={(info) => {
                        const off = Math.max(0, info.averageItemLength * info.index - 100);
                        bildirimListRef.current?.scrollToOffset({ offset: off, animated: false });
                        setTimeout(() => {
                          try { bildirimListRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 }); } catch {}
                        }, 150);
                      }}
                      ListHeaderComponent={(
                        <View style={{ gap: 8, marginBottom: 8 }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
                            {okunmamisSayisi > 0 && (
                              <TouchableOpacity onPress={() => {
                                // liste kısmi olduğundan: eskiden yeniye + sadece okunmamış → en eski okunmamış en üstte
                                setSortAsc(true);
                                setSadeceOkunmamis(true);
                              }} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(229,57,53,0.15)', borderWidth: 1, borderColor: 'rgba(229,57,53,0.4)' }}>
                                <Text style={{ fontSize: 12, fontWeight: '600', color: Colors.primary }}>⬇ En eski okunmamış</Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity onPress={tumunuOkunduYap}>
                              <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, textDecorationLine: 'underline' }}>Tümünü okundu yap</Text>
                            </TouchableOpacity>
                          </View>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            <TouchableOpacity onPress={() => setSortAsc(s => !s)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: Colors.onSurface }}>{sortAsc ? '↑ Eski' : '↓ Yeni'}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => setSadeceOkunmamis(v => !v)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: sadeceOkunmamis ? Colors.primary : Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: sadeceOkunmamis ? '#fff' : Colors.onSurface }}>Okunmamış ({okunmamisSayisi})</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => setAktifFiltre(null)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: aktifFiltre === null ? Colors.primary : Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: aktifFiltre === null ? '#fff' : Colors.onSurface }}>Tümü ({toplamSayisi})</Text>
                            </TouchableOpacity>
                            {FILTRE_SIRA.filter(t => filtreSayilar[t] > 0).map(t => {
                              const meta = FILTRE_BASLIK[t];
                              const aktif = aktifFiltre === t;
                              return (
                                <TouchableOpacity key={t} onPress={() => setAktifFiltre(t)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: aktif ? Colors.primary : Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                  <Text style={{ fontSize: 12 }}>{meta.ico}</Text>
                                  <Text style={{ fontSize: 12, fontWeight: '600', color: aktif ? '#fff' : Colors.onSurface }}>{meta.baslik} ({filtreSayilar[t]})</Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>
                      )}
                      renderItem={({ item }) => {
                        const isOkundu = item.okundu;
                        return (
                          <View style={[styles.bdItem, !isOkundu && styles.bdItemYeni]}>
                            {item.foto ? (
                              <TouchableOpacity onPress={() => bildirimDetayAc(item)}>
                                <R2Image source={item.foto!} size="sm" style={styles.bdFoto} />
                              </TouchableOpacity>
                            ) : (
                              <TouchableOpacity style={[styles.bdIcon, {
                                backgroundColor: item.tip === 'takip' ? 'rgba(239,68,68,0.15)' : item.tip === 'gorev-gecikti' ? 'rgba(234,179,8,0.18)' : item.tip === 'sessiz' ? 'rgba(168,85,247,0.18)' : item.tip === 'asistan' ? 'rgba(14,165,233,0.18)' : item.tip === 'eslesme-musteri' ? Colors.primaryFixed : item.tip === 'fiyat-indi' ? 'rgba(249,115,22,0.18)' : 'rgba(34,197,94,0.12)'
                              }]} onPress={() => bildirimDetayAc(item)}>
                                <Text style={{ fontSize: 16 }}>
                                  {item.tip === 'takip' ? '⚠️' : item.tip === 'gorev-gecikti' ? '📋' : item.tip === 'sessiz' ? '🔕' : item.tip === 'asistan' ? '🤖' : item.tip === 'eslesme-musteri' ? '👤' : item.tip === 'fiyat-indi' ? '💸' : '🏠'}
                                </Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity style={{ flex: 1 }} onPress={() => bildirimDetayAc(item)} onLongPress={() => setMenuAcikId(item.id)} delayLongPress={300}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                                <Text style={[styles.bdBaslik, !isOkundu && { fontWeight: '700' }, { flex: 1 }]} numberOfLines={1}>{item.baslik}</Text>
                                {item.tarih ? <Text style={styles.bdZaman}>{goreciZaman(item.tarih)}</Text> : null}
                              </View>
                              <Text style={styles.bdAlt}>{item.alt}</Text>
                              {item.tags && item.tags.length > 0 ? (
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                                  {item.tags.map((tg, i) => (
                                    <View key={i} style={tg.kind === 'tip' ? styles.bdTipTag : tg.kind === 'konum' ? styles.bdKonumTag : tg.kind === 'oda' ? styles.bdOdaTag : styles.bdButceTag}>
                                      <Text style={tg.kind === 'tip' ? styles.bdTipTagText : tg.kind === 'konum' ? styles.bdKonumTagText : tg.kind === 'oda' ? styles.bdOdaTagText : styles.bdButceTagText}>{tg.label}</Text>
                                    </View>
                                  ))}
                                </View>
                              ) : null}
                            </TouchableOpacity>
                            {!isOkundu && (
                              <TouchableOpacity
                                onPress={() => toggleOkundu(item.id)}
                                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                                style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, backgroundColor: Colors.primary }}>
                                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>✓ Okundu</Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={styles.bdMenuBtn}
                              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                              onPress={() => setMenuAcikId(menuAcikId === item.id ? null : item.id)}>
                              <Text style={styles.bdMenuText}>⋯</Text>
                            </TouchableOpacity>
                          </View>
                        );
                      }}
                    />
                  )}
                </View>
              );
            })()}
            {!detayBildirim ? null : musteriDetay ? (
              // Müşteri detayı (Ek Kişiler + İstekler + Notlar)
              musteriDetayYukleniyor ? (
                <View style={styles.bdBos}><ActivityIndicator color={Colors.primary} /></View>
              ) : (
                <ScrollView contentContainerStyle={{ padding: Spacing.md, gap: Spacing.lg }}>
                  {/* Bildirim sebebi */}
                  {detayBildirim && detayBildirim.tip !== 'eslesme-ilan' && detayBildirim.tip !== 'fiyat-indi' && detayBildirim.tip !== 'eslesme-musteri' ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: -8 }}>
                      <Text style={{ fontSize: 14 }}>
                        {detayBildirim.tip === 'takip' ? '⚠️' : detayBildirim.tip === 'gorev-gecikti' ? '📋' : detayBildirim.tip === 'sessiz' ? '🔕' : '🤖'}
                      </Text>
                      <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, fontStyle: 'italic', flex: 1 }}>{detayBildirim.alt}</Text>
                    </View>
                  ) : null}

                  {/* Header kartı */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: Spacing.md, backgroundColor: Colors.surfaceContainerLow, borderRadius: 14, borderWidth: 1, borderColor: Colors.surfaceContainerLow }}>
                    <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#E53935', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontWeight: '700', color: '#fff', fontSize: 17 }}>
                        {`${(musteriDetay.ad ?? '').charAt(0)}${(musteriDetay.soyad ?? '').charAt(0)}`.toUpperCase() || '?'}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={{ fontSize: 15, fontWeight: '800', color: Colors.onSurface }}>{[musteriDetay.ad, musteriDetay.soyad].filter(Boolean).join(' ')}</Text>
                        {musteriDetay.etiketler ? <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant, fontWeight: '600' }}>#{musteriDetay.etiketler}</Text> : null}
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                        {musteriDetay.durum ? (
                          <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: musteriDetay.durum === 'Aktif' ? 'rgba(58,170,110,0.12)' : Colors.surfaceContainerHigh }}>
                            <Text style={{ fontSize: 10, fontWeight: '600', color: musteriDetay.durum === 'Aktif' ? '#3aaa6e' : Colors.onSurfaceVariant }}>{musteriDetay.durum}</Text>
                          </View>
                        ) : null}
                        {musteriDetay.musteri_tipi && musteriDetay.musteri_tipi !== 'Bireysel' ? (
                          <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: Colors.surfaceContainerHigh }}>
                            <Text style={{ fontSize: 10, fontWeight: '600', color: Colors.onSurfaceVariant }}>{musteriDetay.musteri_tipi}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <View style={{ gap: 6, alignItems: 'flex-end' }}>
                      {musteriDetay.telefon ? (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {(() => {
                            const wa = String(musteriDetay.telefon).replace(/\D/g, '').replace(/^0/, '');
                            if (!wa) return null;
                            return (
                              <TouchableOpacity onPress={() => { const { Linking } = require('react-native'); Linking.openURL(`whatsapp://send?phone=${wa}`).catch(() => Linking.openURL(`https://wa.me/${wa}`)); }} style={{ width: 34, height: 34, borderRadius: 8, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center' }}>
                                <Text style={{ fontSize: 15 }}>💬</Text>
                              </TouchableOpacity>
                            );
                          })()}
                          <TouchableOpacity onPress={() => { const { Linking } = require('react-native'); Linking.openURL(`tel:${musteriDetay.telefon}`); }} style={{ width: 34, height: 34, borderRadius: 8, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ fontSize: 15 }}>📞</Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                      <TouchableOpacity onPress={() => {
                        setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false);
                        router.push(`/musteri/${musteriDetay.id}` as any);
                      }} style={{ paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#E53935', borderRadius: 8 }}>
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Detay →</Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Hızlı Aksiyonlar */}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity onPress={() => inlineDuzenleAcik ? setInlineDuzenleAcik(false) : inlineDuzenleAc()}
                      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 10, backgroundColor: inlineDuzenleAcik ? Colors.primary : Colors.surfaceContainerHigh }}>
                      <Text style={{ fontSize: 13 }}>✏️</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: inlineDuzenleAcik ? '#fff' : Colors.onSurface }}>Düzenle</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => { if (inlineNotAcik) { setInlineNotAcik(false); } else { setInlineDuzenleAcik(false); setInlineNotEditId(null); setInlineNotIcerik(''); setInlineNotTarih(new Date()); setInlineNotPicker(null); setInlineNotAcik(true); } }}
                      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 10, backgroundColor: inlineNotAcik ? '#92400e' : 'rgba(146,64,14,0.9)' }}>
                      <Text style={{ fontSize: 13 }}>📝</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>Not Ekle</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Inline Düzenle Formu */}
                  {inlineDuzenleAcik ? (
                    <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 14, borderWidth: 1, borderColor: Colors.outlineVariant, padding: Spacing.md, gap: 10 }}>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.bdInputLabel}>Ad</Text>
                          <TextInput value={dzAd} onChangeText={setDzAd} placeholder="Ad" placeholderTextColor={Colors.onSurfaceVariant} style={styles.bdInput} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.bdInputLabel}>Soyad</Text>
                          <TextInput value={dzSoyad} onChangeText={setDzSoyad} placeholder="Soyad" placeholderTextColor={Colors.onSurfaceVariant} style={styles.bdInput} />
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.bdInputLabel}>Telefon</Text>
                          <TextInput value={dzTel} onChangeText={setDzTel} placeholder="Telefon" placeholderTextColor={Colors.onSurfaceVariant} keyboardType="phone-pad" style={styles.bdInput} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.bdInputLabel}>Etiket</Text>
                          <TextInput value={dzEtiket} onChangeText={setDzEtiket} placeholder="Etiket" placeholderTextColor={Colors.onSurfaceVariant} style={styles.bdInput} />
                        </View>
                      </View>
                      <View>
                        <Text style={styles.bdInputLabel}>Durum</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {['Aktif', 'Beklemede', 'İptal', 'Tamamlandı'].map(d => (
                            <TouchableOpacity key={d} onPress={() => setDzDurum(d)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: dzDurum === d ? Colors.primary : Colors.surfaceContainerHigh }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: dzDurum === d ? '#fff' : Colors.onSurfaceVariant }}>{d}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                      <View>
                        <Text style={styles.bdInputLabel}>Müşteri Tipi</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {['Bireysel', 'Müteahhit', 'Al-Satçı', 'Diğer'].map(t => (
                            <TouchableOpacity key={t} onPress={() => setDzTipi(t)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: dzTipi === t ? Colors.primary : Colors.surfaceContainerHigh }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: dzTipi === t ? '#fff' : Colors.onSurfaceVariant }}>{t}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                        <TouchableOpacity onPress={() => setInlineDuzenleAcik(false)} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, backgroundColor: Colors.surfaceContainerHigh }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant }}>Vazgeç</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={inlineDuzenleKaydet} disabled={inlineDzSaving} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, backgroundColor: Colors.primary, opacity: inlineDzSaving ? 0.6 : 1 }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>{inlineDzSaving ? 'Kaydediliyor…' : 'Kaydet'}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : null}

                  {/* Inline Not Ekle Formu */}
                  {inlineNotAcik ? (
                    <View style={{ backgroundColor: 'rgba(234,179,8,0.08)', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(234,179,8,0.4)', padding: Spacing.md, gap: 10 }}>
                      <Text style={styles.bdInputLabel}>{inlineNotEditId ? 'Notu Düzenle' : 'Yeni Not'}</Text>
                      <TextInput value={inlineNotIcerik} onChangeText={setInlineNotIcerik} placeholder="Not içeriği…" placeholderTextColor={Colors.onSurfaceVariant} multiline style={[styles.bdInput, { minHeight: 72, textAlignVertical: 'top' }]} />
                      <TouchableOpacity onPress={() => { Keyboard.dismiss(); setInlineNotPicker('date'); }} style={[styles.bdInput, { justifyContent: 'center' }]}>
                        <Text style={{ fontSize: 13, color: Colors.onSurface }}>📅 {inlineNotTarih.toLocaleDateString('tr-TR')} {String(inlineNotTarih.getHours()).padStart(2, '0')}:{String(inlineNotTarih.getMinutes()).padStart(2, '0')}</Text>
                      </TouchableOpacity>
                      {inlineNotPicker && (
                        <DateTimePicker
                          value={inlineNotTarih}
                          mode={inlineNotPicker}
                          is24Hour
                          locale="tr-TR"
                          display={Platform.OS === 'ios' ? (inlineNotPicker === 'date' ? 'inline' : 'spinner') : inlineNotPicker === 'date' ? 'calendar' : 'default'}
                          onChange={(_, sel) => {
                            if (Platform.OS === 'android') {
                              if (inlineNotPicker === 'date') {
                                if (sel) {
                                  const merged = new Date(inlineNotTarih);
                                  merged.setFullYear(sel.getFullYear(), sel.getMonth(), sel.getDate());
                                  setInlineNotTarih(merged);
                                  setInlineNotPicker('time');
                                } else { setInlineNotPicker(null); }
                              } else {
                                if (sel) {
                                  const merged = new Date(inlineNotTarih);
                                  merged.setHours(sel.getHours(), sel.getMinutes());
                                  setInlineNotTarih(merged);
                                }
                                setInlineNotPicker(null);
                              }
                            } else if (sel) {
                              setInlineNotTarih(sel);
                            }
                          }}
                        />
                      )}
                      {Platform.OS === 'ios' && inlineNotPicker && (
                        <TouchableOpacity onPress={() => setInlineNotPicker(inlineNotPicker === 'date' ? 'time' : null)} style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 24 }}>
                          <Text style={{ color: '#60a5fa', fontWeight: '700', fontSize: 14 }}>{inlineNotPicker === 'date' ? 'Saat Seç' : 'Tamam'}</Text>
                        </TouchableOpacity>
                      )}
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity onPress={() => { setInlineNotAcik(false); setInlineNotIcerik(''); setInlineNotEditId(null); setInlineNotPicker(null); }} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, backgroundColor: Colors.surfaceContainerHigh }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant }}>Vazgeç</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={inlineNotKaydet} disabled={inlineNotSaving || !inlineNotIcerik.trim()} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, backgroundColor: '#92400e', opacity: (inlineNotSaving || !inlineNotIcerik.trim()) ? 0.6 : 1 }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>{inlineNotSaving ? 'Kaydediliyor…' : inlineNotEditId ? 'Güncelle' : 'Kaydet'}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : null}

                  {/* Ek Kişiler */}
                  {(musteriDetay.iletisim ?? []).length > 0 ? (
                    <View>
                      <Text style={styles.bdSectionTitle}>Ek Kişiler</Text>
                      {(musteriDetay.iletisim ?? []).map((k: any) => (
                        <View key={k.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, backgroundColor: Colors.surface, borderRadius: 8, marginBottom: 6 }}>
                          <Text style={{ fontSize: 13, fontWeight: '600', color: Colors.onSurface, flex: 1 }}>{k.ad}</Text>
                          {k.tip ? <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>{k.tip}</Text> : null}
                          {k.telefon ? (
                            <TouchableOpacity onPress={() => { const { Linking } = require('react-native'); Linking.openURL(`tel:${k.telefon}`); }}>
                              <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>📞 {k.telefon}</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {/* İstekler */}
                  {(musteriDetay.istekler ?? []).length > 0 ? (
                    <View>
                      <Text style={styles.bdSectionTitle}>İstekler</Text>
                      {(musteriDetay.istekler ?? []).map((istek: any, idx: number) => (
                        <View key={istek.id} style={{ backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: Colors.outlineVariant, borderLeftWidth: 3, borderLeftColor: '#E53935', borderRadius: 10, padding: 12, marginBottom: 8 }}>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                            <View style={{ backgroundColor: '#E53935', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 }}>
                              <Text style={{ fontSize: 9, fontWeight: '700', color: '#fff' }}>#{idx + 1}</Text>
                            </View>
                            {(istek.butce_min || istek.butce_max) ? (
                              <Text style={{ fontSize: 13, fontWeight: '800', color: Colors.onSurface }}>
                                {istek.butce_min ? `₺${Number(istek.butce_min).toLocaleString('tr-TR')}` : '—'} – {istek.butce_max ? `₺${Number(istek.butce_max).toLocaleString('tr-TR')}` : '—'}
                              </Text>
                            ) : null}
                            {istek.tip ? istek.tip.split(',').map((t: string) => (
                              <View key={t} style={styles.bdTipTag}><Text style={styles.bdTipTagText}>{t.trim()}</Text></View>
                            )) : null}
                          </View>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                            {istek.tercih_konum ? istek.tercih_konum.split('|').map((k: string) => (
                              <View key={k} style={styles.bdKonumTag}><Text style={styles.bdKonumTagText}>{k.trim()}</Text></View>
                            )) : null}
                            {istek.min_oda ? <View style={styles.bdOdaTag}><Text style={styles.bdOdaTagText}>Min {istek.min_oda}</Text></View> : null}
                            {istek.bina_yasi ? istek.bina_yasi.split(',').map((b: string) => (
                              <View key={b} style={styles.bdYasTag}><Text style={styles.bdYasTagText}>{b.trim()}</Text></View>
                            )) : null}
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {/* Son Notlar */}
                  {(musteriDetay.notlar ?? []).length > 0 ? (
                    <View>
                      <Text style={styles.bdSectionTitle}>Son Notlar</Text>
                      {(musteriDetay.notlar ?? []).map((n: any) => (
                        <View key={n.id} style={{ backgroundColor: 'rgba(234,179,8,0.10)', borderWidth: 1, borderColor: 'rgba(234,179,8,0.4)', borderRadius: 8, padding: 12, marginBottom: 6 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                            <Text style={{ fontSize: 10, fontWeight: '600', color: '#fcd34d' }}>{n.tarih ? new Date(n.tarih).toLocaleDateString('tr-TR') : ''}</Text>
                            <TouchableOpacity onPress={() => Alert.alert('Not', '', [
                              { text: 'Düzenle', onPress: () => inlineNotDuzenleAc(n) },
                              { text: 'Sil', style: 'destructive', onPress: () => inlineNotSil(n.id) },
                              { text: 'İptal', style: 'cancel' },
                            ])} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={{ paddingHorizontal: 4, marginTop: -6, marginBottom: -6 }}>
                              <Text style={{ fontSize: 18, color: '#fcd34d', fontWeight: '700' }}>⋯</Text>
                            </TouchableOpacity>
                          </View>
                          <Text style={{ fontSize: 12, color: '#fde68a', lineHeight: 18 }}>{n.icerik}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {/* Eşleşen İlanlar (sadece eslesme-musteri) */}
                  {detayBildirim?.tip === 'eslesme-musteri' ? (
                    <View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                        <Text style={styles.bdSectionTitle}>Eşleşen İlanlar</Text>
                        <View style={{ backgroundColor: '#E53935', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, marginTop: -8 }}>
                          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>{detayListe.length}</Text>
                        </View>
                      </View>
                      {detayListe.length === 0 ? (
                        <Text style={{ textAlign: 'center', color: Colors.onSurfaceVariant, fontSize: 13, paddingVertical: 16 }}>Eşleşen ilan bulunamadı.</Text>
                      ) : (
                        <View style={{ gap: 8 }}>
                          {detayListe.map((item: any) => (
                            <TouchableOpacity key={item.id} onPress={() => { setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false); router.push(`/ilan/${item.id}` as any); }} style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 12, padding: 10, flexDirection: 'row', gap: 10, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                              {item.fotograflar?.[0]
                                ? <R2Image source={item.fotograflar[0]} size="sm" style={{ width: 60, height: 60, borderRadius: 8 }} />
                                : <View style={{ width: 60, height: 60, borderRadius: 8, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 20 }}>🏠</Text></View>
                              }
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                                  <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface, flex: 1 }} numberOfLines={1}>{item.baslik}</Text>
                                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#E53935' }}>₺{Number(item.fiyat).toLocaleString('tr-TR')}</Text>
                                </View>
                                <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant, marginTop: 2 }}>📍 {[item.mahalle, item.ilce, item.konum].filter(Boolean).join(', ')}</Text>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                                  {item.kategori ? <View style={styles.bdTipTag}><Text style={styles.bdTipTagText}>{item.kategori}</Text></View> : null}
                                  {item.oda_sayisi ? <View style={styles.bdTag}><Text style={styles.bdTagText}>{item.oda_sayisi}</Text></View> : null}
                                  {item.bina_yasi ? <View style={styles.bdTag}><Text style={styles.bdTagText}>{item.bina_yasi}</Text></View> : null}
                                </View>
                                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 6 }}>
                                  <TouchableOpacity onPress={() => { const mid = detayBildirim?.hedefId; setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false); router.push(`/ilan/${item.id}?paylas=${mid}` as any); }} style={{ backgroundColor: '#E53935', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 }}>
                                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>🔗 Link Paylaş</Text>
                                  </TouchableOpacity>
                                </View>
                              </View>
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}
                    </View>
                  ) : null}
                </ScrollView>
              )
            ) : detayYukleniyor ? (
              <View style={styles.bdBos}><ActivityIndicator color={Colors.primary} /></View>
            ) : detayBildirim?.tip === 'asistan' && !detayBildirim.hedefId ? (
              <View style={{ padding: Spacing.xl }}>
                <Text style={{ fontSize: 14, color: Colors.onSurface, lineHeight: 22 }}>{detayBildirim.alt}</Text>
              </View>
            ) : (detayBildirim?.tip === 'eslesme-ilan' || detayBildirim?.tip === 'fiyat-indi') ? (
              // İlan detay: foto kart + eşleşen müşteriler
              <ScrollView contentContainerStyle={{ padding: Spacing.md }}>
                {detayBildirim?.tip === 'fiyat-indi' && detayBildirim.veri ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, backgroundColor: 'rgba(249,115,22,0.18)', borderRadius: 10, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(249,115,22,0.4)' }}>
                    <Text style={{ fontSize: 18 }}>💸</Text>
                    <Text style={{ flex: 1, fontSize: 12, color: '#fdba74', fontWeight: '600' }}>
                      Fiyat ₺{Number(detayBildirim.veri.eski_fiyat ?? 0).toLocaleString('tr-TR')} → ₺{Number(detayBildirim.veri.yeni_fiyat ?? 0).toLocaleString('tr-TR')}
                    </Text>
                  </View>
                ) : null}
                {ilanData ? (
                  <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, overflow: 'hidden', marginBottom: 20, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                    {ilanData.fotograflar?.[0] ? (
                      <R2Image source={ilanData.fotograflar[0]} size="lg" style={{ width: '100%', height: 180 }} />
                    ) : null}
                    <View style={{ padding: 14 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                        <View style={{ flex: 1, marginRight: 10 }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: Colors.onSurfaceVariant, letterSpacing: 0.7, marginBottom: 4 }}>
                            {`${ilanData.tip ?? ''}${ilanData.kategori ? ` · ${ilanData.kategori}` : ''}`.toUpperCase()}
                          </Text>
                          <Text style={{ fontSize: 15, fontWeight: '800', color: Colors.onSurface, lineHeight: 20 }} numberOfLines={2}>{ilanData.baslik}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={{ fontSize: 17, fontWeight: '800', color: '#E53935' }}>₺{Number(ilanData.fiyat).toLocaleString('tr-TR')}</Text>
                          {ilanData.portfoy_no ? <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant, marginTop: 2 }}>#{ilanData.portfoy_no}</Text> : null}
                        </View>
                      </View>
                      {[ilanData.mahalle, ilanData.ilce, ilanData.konum].filter(Boolean).join(', ') ? (
                        <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginBottom: 10 }}>📍 {[ilanData.mahalle, ilanData.ilce, ilanData.konum].filter(Boolean).join(', ')}</Text>
                      ) : null}
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                        {ilanData.oda_sayisi ? <View style={styles.bdTag}><Text style={styles.bdTagText}>{ilanData.oda_sayisi}</Text></View> : null}
                        {ilanData.metrekare ? <View style={styles.bdTag}><Text style={styles.bdTagText}>{ilanData.metrekare} m²</Text></View> : null}
                        {ilanData.bina_yasi ? <View style={styles.bdTag}><Text style={styles.bdTagText}>{ilanData.bina_yasi}</Text></View> : null}
                        {ilanData.bulundugu_kat ? <View style={styles.bdTag}><Text style={styles.bdTagText}>{ilanData.bulundugu_kat}. kat</Text></View> : null}
                      </View>
                      <View style={{ borderTopWidth: 1, borderTopColor: Colors.surfaceContainerHigh, paddingTop: 10, alignItems: 'flex-end' }}>
                        <TouchableOpacity onPress={() => {
                          setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false);
                          router.push(`/ilan/${ilanData.id}` as any);
                        }} style={{ paddingHorizontal: 12, paddingVertical: 7, backgroundColor: Colors.surfaceContainerHigh, borderRadius: 8 }}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: Colors.onSurface }}>İlanı Görüntüle →</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: Colors.onSurface }}>Eşleşen Müşteriler</Text>
                  <View style={{ backgroundColor: '#E53935', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{detayListe.length}</Text>
                  </View>
                </View>

                {detayListe.length === 0 ? (
                  <Text style={{ textAlign: 'center', color: Colors.onSurfaceVariant, fontSize: 13, paddingVertical: 20 }}>Eşleşen müşteri bulunamadı.</Text>
                ) : (
                  <View style={{ gap: 8 }}>
                    {detayListe.map((m: any) => {
                      const initials = `${(m.ad ?? '').charAt(0)}${(m.soyad ?? '').charAt(0)}`.toUpperCase() || '?';
                      const istekler: any[] = m.musteri_istekler ?? [];
                      const tipler = Array.from(new Set(istekler.flatMap((i: any) => i.tip ? i.tip.split(',').map((t: string) => t.trim()) : [])));
                      const konumlar = Array.from(new Set(istekler.flatMap((i: any) => i.tercih_konum ? i.tercih_konum.split('|').map((k: string) => k.trim()) : [])));
                      const butceler = istekler.flatMap((i: any) => [
                        i.butce_min ? `min ₺${Number(i.butce_min).toLocaleString('tr-TR')}` : null,
                        i.butce_max ? `max ₺${Number(i.butce_max).toLocaleString('tr-TR')}` : null,
                      ]).filter(Boolean) as string[];
                      return (
                        <TouchableOpacity key={m.id} onPress={() => musteriDetayAc(m)} style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: Colors.outlineVariant }}>
                          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#fff' }}>{initials}</Text>
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                              <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface }}>{[m.ad, m.soyad].filter(Boolean).join(' ')}</Text>
                              {m.etiketler ? <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant, fontWeight: '600' }}>#{m.etiketler}</Text> : null}
                              {m.durum ? (
                                <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: m.durum === 'Aktif' ? 'rgba(58,170,110,0.12)' : Colors.surfaceContainerHigh }}>
                                  <Text style={{ fontSize: 9, fontWeight: '600', color: m.durum === 'Aktif' ? '#3aaa6e' : Colors.onSurfaceVariant }}>{m.durum}</Text>
                                </View>
                              ) : null}
                            </View>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                              {tipler.slice(0, 3).map(t => <View key={t} style={styles.bdTipTag}><Text style={styles.bdTipTagText}>{t}</Text></View>)}
                              {konumlar.slice(0, 2).map(k => <View key={k} style={styles.bdKonumTag}><Text style={styles.bdKonumTagText}>{k}</Text></View>)}
                              {butceler.slice(0, 2).map((b, i) => <View key={i} style={styles.bdButceTag}><Text style={styles.bdButceTagText}>{b}</Text></View>)}
                            </View>
                          </View>
                          {m.telefon ? (
                            <TouchableOpacity onPress={() => { const { Linking } = require('react-native'); Linking.openURL(`tel:${m.telefon}`); }} style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}>
                              <Text style={{ fontSize: 14 }}>📞</Text>
                            </TouchableOpacity>
                          ) : null}
                          {ilanData?.id ? (
                            <TouchableOpacity onPress={() => { setDetayBildirim(null); setMusteriDetay(null); setIlanData(null); setBildirimModal(false); router.push(`/ilan/${ilanData.id}?paylas=${m.id}` as any); }} style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#E53935', alignItems: 'center', justifyContent: 'center' }}>
                              <Text style={{ fontSize: 14, color: '#fff' }}>🔗</Text>
                            </TouchableOpacity>
                          ) : null}
                          <Text style={{ color: Colors.outline, fontSize: 18 }}>›</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </ScrollView>
            ) : detayListe.length === 0 ? (
              <View style={styles.bdBos}><Text style={styles.bdBosText}>Eşleşen bulunamadı</Text></View>
            ) : (
              <FlatList
                data={detayListe}
                keyExtractor={d => d.id}
                contentContainerStyle={{ padding: Spacing.md, gap: 8 }}
                renderItem={({ item }) => (
                  <TouchableOpacity style={styles.bdDetayItem} onPress={() => {
                    setDetayBildirim(null);
                    setIlanData(null);
                    setBildirimModal(false);
                    router.push(`/ilan/${item.id}` as any);
                  }}>
                    {item.fotograflar?.[0]
                      ? <R2Image source={item.fotograflar[0]} size="sm" style={styles.bdDetayFoto} />
                      : <View style={[styles.bdDetayFoto, { backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }]}><Text>🏠</Text></View>
                    }
                    <View style={{ flex: 1 }}>
                      <Text style={styles.bdBaslik} numberOfLines={1}>{item.baslik}</Text>
                      <Text style={styles.bdAlt}>₺{Number(item.fiyat).toLocaleString('tr-TR')} · {item.konum}{item.ilce ? `, ${item.ilce}` : ''}</Text>
                    </View>
                    <Text style={{ color: Colors.onSurfaceVariant, fontSize: 18 }}>›</Text>
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
          {menuAcikId !== null && (
            <TouchableOpacity style={[StyleSheet.absoluteFill, styles.bdMenuOverlay]} activeOpacity={1} onPress={() => setMenuAcikId(null)}>
              <View style={styles.bdMenuPopup}>
                {menuAcikId && bildirimler.find(b => b.id === menuAcikId)?.okundu && (
                  <>
                    <TouchableOpacity style={styles.bdMenuItem} onPress={() => { if (menuAcikId) toggleOkundu(menuAcikId); setMenuAcikId(null); }}>
                      <Text style={styles.bdMenuItemText}>Okunmadı yap</Text>
                    </TouchableOpacity>
                    <View style={styles.bdMenuSep} />
                  </>
                )}
                {menuAcikId && bildirimler.find(b => b.id === menuAcikId)?.musteriId && (
                  <>
                    <TouchableOpacity style={styles.bdMenuItem} onPress={() => { const mid = bildirimler.find(b => b.id === menuAcikId)?.musteriId; if (mid) musteriTumunuOkundu(mid); setMenuAcikId(null); }}>
                      <Text style={styles.bdMenuItemText}>Bu müşterinin tümünü okundu yap</Text>
                    </TouchableOpacity>
                    <View style={styles.bdMenuSep} />
                  </>
                )}
                <TouchableOpacity style={styles.bdMenuItem} onPress={() => { if (menuAcikId) bildirimSil(menuAcikId); setMenuAcikId(null); }}>
                  <Text style={[styles.bdMenuItemText, { color: '#E53935' }]}>Sil</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          )}
        </View>
      </Modal>

      {/* Görev Panel */}
      <Modal visible={gorevPanel} animationType="slide" transparent onRequestClose={() => setGorevPanel(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setGorevPanel(false)} />
          <View style={{ backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '80%' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.xl, paddingVertical: Spacing.lg, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow }}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: Colors.onSurface }}>Görevler</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TouchableOpacity onPress={() => setGenelGorevModal(true)} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, backgroundColor: 'rgba(59,130,246,0.18)' }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#93c5fd' }}>＋ Ekle</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setGorevPanel(false)}>
                  <Text style={{ fontSize: 20, color: Colors.onSurfaceVariant }}>✕</Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap', paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md }}>
              {([['gecmis','Gecikmiş'],['bugun','Bugün'],['yarin','Yarın'],['7gun','7 Gün'],['tumu','Tümü']] as ['gecmis'|'bugun'|'yarin'|'7gun'|'tumu', string][]).map(([f, label]) => (
                <TouchableOpacity key={f} onPress={() => { setGorevFiltre(f); fetchGorevDashboard(f); }}
                  style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, backgroundColor: gorevFiltre === f ? (f === 'gecmis' ? '#ef4444' : '#16a34a') : Colors.surfaceContainerHigh }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: gorevFiltre === f ? '#fff' : (f === 'gecmis' && gecmisCount > 0 ? '#ef4444' : Colors.onSurfaceVariant) }}>
                    {label}{f === 'gecmis' && gecmisCount > 0 && gorevFiltre !== 'gecmis' ? ` ${gecmisCount}` : ''}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <FlatList
              data={gorevDashboard}
              keyExtractor={g => g.id}
              contentContainerStyle={{ paddingHorizontal: Spacing.xl, paddingBottom: Spacing.xl, gap: 6 }}
              ListEmptyComponent={
                <View style={{ padding: 16, backgroundColor: gorevFiltre === 'gecmis' ? 'rgba(239,68,68,0.10)' : 'rgba(34,197,94,0.12)', borderRadius: 10, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: gorevFiltre === 'gecmis' ? '#ef4444' : '#16a34a', fontWeight: '500' }}>
                    {gorevFiltre === 'gecmis' ? 'Gecikmiş görev yok 🎉' : gorevFiltre === 'bugun' ? 'Bugün için görev yok 🎉' : gorevFiltre === 'yarin' ? 'Yarın için görev yok 🎉' : gorevFiltre === '7gun' ? '7 günlük görev yok 🎉' : 'Aktif görev yok 🎉'}
                  </Text>
                </View>
              }
              renderItem={({ item: g }) => {
                const d = g.hedef_tarih ? new Date(g.hedef_tarih) : null;
                const hasTime = d && (d.getHours() !== 0 || d.getMinutes() !== 0);
                const pad = (n: number) => String(n).padStart(2, '0');
                const saatStr = hasTime && d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : null;
                const tarihStr = d ? `${pad(d.getDate())}.${pad(d.getMonth()+1)}.${d.getFullYear()}${saatStr ? ` ⏰ ${saatStr}` : ''}` : '';
                const gecmis = gorevFiltre === 'gecmis' || (d !== null && d < new Date());
                const m = g.musteriler;
                const musteriLabel = [m?.etiketler ? `#${m.etiketler}` : null, m?.ad, m?.soyad].filter(Boolean).join(' ');
                return (
                  <TouchableOpacity onPress={() => { if (!g.musteri_id) return; setGorevPanel(false); router.push(`/musteri/${g.musteri_id}` as any); }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: gecmis ? 'rgba(239,68,68,0.10)' : Colors.surface, borderRadius: 10, borderWidth: 1, borderColor: gecmis ? 'rgba(239,68,68,0.4)' : Colors.outlineVariant, borderLeftWidth: 3, borderLeftColor: gecmis ? '#ef4444' : '#16a34a' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: Colors.onSurface }}>{g.baslik}</Text>
                      <Text style={{ fontSize: 11, color: gecmis ? '#ef4444' : Colors.onSurfaceVariant, marginTop: 2 }}>
                        {musteriLabel || '—'}{tarihStr ? ` · 📅 ${tarihStr}` : ''}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => gorevTamamlaDashboard(g.id)}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(34,197,94,0.12)', borderRadius: 6, borderWidth: 1, borderColor: 'rgba(134,239,172,0.5)' }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#16a34a' }}>✓</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => Alert.alert('Görev', g.baslik, [
                      { text: 'Düzenle', onPress: () => { const dt = g.hedef_tarih ? new Date(g.hedef_tarih) : new Date(); setEditGorev(g); setEditBaslik(g.baslik); setEditTarihDate(dt); setEditSaatDate(g.hedef_tarih && (new Date(g.hedef_tarih).getHours()!==0||new Date(g.hedef_tarih).getMinutes()!==0) ? dt : null); } },
                      { text: 'Sil', style: 'destructive', onPress: () => gorevSilDashboard(g.id) },
                      { text: 'İptal', style: 'cancel' },
                    ])} style={{ paddingHorizontal: 8, paddingVertical: 6, backgroundColor: Colors.surfaceContainerHigh, borderRadius: 6 }}>
                      <Text style={{ fontSize: 16, color: Colors.onSurfaceVariant, fontWeight: '700' }}>⋯</Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>


    </SafeAreaView>
  );
}

function StatKart({ baslik, deger, renk, route, altText }: { baslik: string; deger: number; renk: string; route: string; altText?: string }) {
  return (
    <TouchableOpacity style={[styles.statKart, { borderTopColor: renk, borderTopWidth: 3 }]} onPress={() => router.push(route as any)}>
      <Text style={[styles.statDeger, { color: renk }]}>{deger}</Text>
      <Text style={styles.statBaslik}>{baslik}</Text>
      {altText && <Text style={[styles.statAlt, { color: renk }]}>{altText}</Text>}
    </TouchableOpacity>
  );
}

function EslesmeKart({ eslesme }: { eslesme: Eslesme }) {
  const musteri = eslesme.musteri as any;
  const ilan = eslesme.ilan as any;
  const ilanFoto = (ilan as any)?.fotograflar?.[0];
  return (
    <TouchableOpacity style={styles.eslesmeKart} onPress={() => eslesme.ilan_id && router.push(`/ilan/${eslesme.ilan_id}` as any)}>
      {ilanFoto ? (
        <Image source={{ uri: ilanFoto }} style={styles.eslesmeIlanFoto} resizeMode="cover" />
      ) : (
        <View style={styles.eslesmeAvatar}>
          <Text style={styles.eslesmeAvatarText}>
            {musteri?.ad?.[0]?.toUpperCase() ?? '?'}
          </Text>
        </View>
      )}
      <View style={styles.eslesmeInfo}>
        <Text style={styles.eslesmeMusteriAd}>{[musteri?.ad, musteri?.soyad].filter(Boolean).join(' ')}</Text>
        <Text style={styles.eslesmeIlanBaslik} numberOfLines={1}>{ilan?.baslik}</Text>
        {ilan?.fiyat && <Text style={styles.eslesmeIlanFiyat}>₺{ilan.fiyat.toLocaleString('tr-TR')}</Text>}
      </View>
      <View style={[styles.eslesmeDurum, {
        backgroundColor: eslesme.durum === 'Yeni' ? Colors.primaryFixed : Colors.surfaceContainerHigh
      }]}>
        <Text style={[styles.eslesmeDurumText, {
          color: eslesme.durum === 'Yeni' ? Colors.primary : Colors.onSurfaceVariant
        }]}>{eslesme.durum}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.surface },
  scroll: { paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
  },
  greeting: { fontSize: 22, fontWeight: '700', color: Colors.onSurface },
  subGreeting: { fontSize: 13, color: Colors.onSurfaceVariant, marginTop: 2 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: 16 },

  bildirimWrap: { width: 44, height: 44, borderRadius: Radius.full, backgroundColor: Colors.surfaceContainerLow, alignItems: 'center', justifyContent: 'center' },
  bildirimIcon: { fontSize: 20 },
  bildirimBadge: { position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  bildirimBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },

  section: { paddingHorizontal: Spacing.xl, marginTop: Spacing.lg },

  aksiyonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  aksiyon: { alignItems: 'center', gap: 8 },
  aksiyonIcon: {
    width: 60,
    height: 60,
    borderRadius: Radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aksiyonEmoji: { fontSize: 24 },
  aksiyonLabel: { fontSize: 12, color: Colors.onSurfaceVariant, fontWeight: '500' },

  statsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.xl,
    marginTop: Spacing.lg,
  },
  statKart: {
    flex: 1,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    shadowColor: Colors.primary,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  statDeger: { fontSize: 28, fontWeight: '700' },
  statBaslik: { fontSize: 11, color: Colors.onSurfaceVariant, marginTop: 4, fontWeight: '500' },
  statAlt: { fontSize: 9, fontWeight: '700', marginTop: 2, opacity: 0.6, textTransform: 'uppercase', letterSpacing: 0.3 },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: Colors.onSurface },
  tümünüGör: { fontSize: 13, color: Colors.primary, fontWeight: '600' },

  eslesmeKart: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  eslesmeAvatar: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: Colors.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eslesmeAvatarText: { color: Colors.primary, fontWeight: '700', fontSize: 16 },
  eslesmeIlanFoto: { width: 52, height: 52, borderRadius: Radius.md },
  eslesmeInfo: { flex: 1, paddingHorizontal: Spacing.md },
  eslesmeMusteriAd: { fontSize: 14, fontWeight: '600', color: Colors.onSurface },
  eslesmeIlanBaslik: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 },
  eslesmeIlanFiyat: { fontSize: 12, fontWeight: '700', color: Colors.primary, marginTop: 3 },
  eslesmeDurum: { borderRadius: Radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  eslesmeDurumText: { fontSize: 11, fontWeight: '600' },

  emptyBox: {
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: Radius.lg,
    padding: Spacing.xl,
    alignItems: 'center',
  },
  emptyText: { color: Colors.onSurfaceVariant, fontSize: 14 },

  bildirimDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ef4444' },
  takipKart: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: Radius.lg, padding: Spacing.md, marginBottom: Spacing.sm,
    borderLeftWidth: 3, borderLeftColor: Colors.primary,
  },
  takipKartGecmis: { borderLeftColor: '#ef4444', backgroundColor: Colors.primaryFixed },
  takipAvatar: { width: 40, height: 40, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center' },
  takipAvatarText: { fontWeight: '700', fontSize: 16 },
  takipAd: { fontSize: 14, fontWeight: '600', color: Colors.onSurface },
  takipTarih: { fontSize: 12, marginTop: 2 },

  bdModalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  bdModalPanel: { backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '75%' },
  bdModalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.xl, paddingVertical: Spacing.lg, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow },
  bdModalBaslik: { fontSize: 17, fontWeight: '700', color: Colors.onSurface },
  bdKapat: { fontSize: 20, color: Colors.onSurfaceVariant, width: 32, textAlign: 'right' },
  bdBos: { padding: Spacing.xl * 2, alignItems: 'center' },
  bdBosText: { color: Colors.onSurfaceVariant, fontSize: 14 },
  bdItem: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, padding: Spacing.md, borderWidth: 1, borderColor: 'transparent', opacity: 0.5 },
  bdItemYeni: { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: Colors.primary, opacity: 1 },
  bdIcon: { width: 44, height: 44, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center' },
  bdFoto: { width: 48, height: 48, borderRadius: Radius.md },
  bdBaslik: { fontSize: 14, fontWeight: '600', color: Colors.onSurface },
  bdAlt: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 },
  bdZaman: { fontSize: 11, color: Colors.outline, marginTop: 2 },
  bdMenuBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  bdMenuText: { fontSize: 22, color: Colors.onSurfaceVariant, fontWeight: '700', lineHeight: 24 },
  bdMenuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', justifyContent: 'center', alignItems: 'center' },
  bdMenuPopup: { backgroundColor: Colors.surfaceContainerLow, borderRadius: 12, minWidth: 220, overflow: 'hidden', elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  bdMenuItem: { paddingVertical: 14, paddingHorizontal: 18 },
  bdMenuItemText: { fontSize: 15, color: Colors.onSurface, fontWeight: '500' },
  bdMenuSep: { height: 1, backgroundColor: Colors.surfaceContainerHigh },
  bdTumuBtn: { alignSelf: 'flex-end', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 14, backgroundColor: Colors.surfaceContainerHigh, borderWidth: 1, borderColor: Colors.outlineVariant, marginBottom: 8 },
  bdTumuText: { fontSize: 12, color: Colors.onSurface, fontWeight: '500' },
  bdDetayItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, backgroundColor: Colors.surfaceContainerLowest, borderRadius: Radius.lg, padding: Spacing.md, overflow: 'hidden' },
  bdDetayFoto: { width: 52, height: 52, borderRadius: Radius.md },
  bdSectionTitle: { fontSize: 11, fontWeight: '700', color: Colors.onSurfaceVariant, letterSpacing: 0.7, marginBottom: 8, textTransform: 'uppercase' },
  bdInputLabel: { fontSize: 11, fontWeight: '600', color: Colors.onSurfaceVariant, marginBottom: 4 },
  bdInput: { backgroundColor: Colors.surface, borderRadius: 10, borderWidth: 1, borderColor: Colors.outlineVariant, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13, color: Colors.onSurface },
  bdTag: { backgroundColor: Colors.surfaceContainerHigh, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  bdTagText: { fontSize: 11, fontWeight: '600', color: Colors.onSurface },
  bdTipTag: { backgroundColor: 'rgba(229,57,53,0.1)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  bdTipTagText: { fontSize: 10, fontWeight: '600', color: '#E53935' },
  bdKonumTag: { backgroundColor: 'rgba(59,130,246,0.1)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  bdKonumTagText: { fontSize: 10, fontWeight: '600', color: '#93c5fd' },
  bdButceTag: { backgroundColor: 'rgba(58,170,110,0.12)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  bdButceTagText: { fontSize: 10, fontWeight: '600', color: '#3aaa6e' },
  bdOdaTag: { backgroundColor: 'rgba(168,85,247,0.1)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  bdOdaTagText: { fontSize: 10, fontWeight: '600', color: '#c4b5fd' },
  bdYasTag: { backgroundColor: 'rgba(249,115,22,0.1)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  bdYasTagText: { fontSize: 10, fontWeight: '600', color: '#fdba74' },
});
