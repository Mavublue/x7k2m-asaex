import { useEffect, useState, useCallback, useRef, Fragment } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  View, Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, ScrollView,
  StyleSheet, Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Linking, Modal, FlatList, Image, Keyboard, Share, Dimensions,
} from 'react-native';
import { useLocalSearchParams, router, useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { yerelBildirimleriYenile } from '../../lib/yerelBildirim';
import { isBotUA } from '../../lib/bot';
import { ilgiHesapla, ilgiNeden, ilgiOzet, ilgiSon, sureYaz, type IlgiCihaz, type IlgiSatir } from '../../lib/ilgi';
import { cacheGet, cacheSet } from '../../lib/cache';
import { notParcala } from '../../lib/notIlan';
import { Colors, Radius, Spacing } from '../../constants/theme';
import { Musteri, Ilan, MusteriNot, MusteriGorev, MusteriIstek } from '../../types';
import R2Image from '../../components/R2Image';
import { TURKIYE, IL_LISTESI, getMahalleGruplar } from '../../constants/turkiye';
import { ayirTelefon, birlestirTelefon, VARSAYILAN_TELEFON_KODU } from '../../constants/telefonKodlari';
import { ReklamKutu } from '../../components/ReklamMusteri';
import KaynakSecici, { type Kaynak } from '../../components/KaynakSecici';
import TelefonInput from '../../components/TelefonInput';
import PersistentTabBar from '../../components/PersistentTabBar';
import SabitKaydetButon from '../../components/SabitKaydetButon';
import DateTimePicker from '@react-native-community/datetimepicker';
import JarvisSohbet from '../../components/JarvisSohbet';
import YeniIlanlarHaritaModal from '../../components/YeniIlanlarHaritaModal';

const ILLER = TURKIYE;
const ILLER_LISTESI = IL_LISTESI;

const durumlar: ('Aktif' | 'Beklemede' | 'İptal' | 'Tamamlandı')[] = ['Aktif', 'Beklemede', 'İptal', 'Tamamlandı'];
const musteriTipleri = ['Bireysel', 'Müteahhit', 'Al-Satçı', 'Diğer'];
const EMLAK_TIPLERI = ['Daire', 'Villa', 'Dubleks', 'Tripleks', 'Arsa', 'İşyeri', 'Müstakil Ev', 'Rezidans'];
const ODALAR = ['Stüdyo', '1+0', '1+1', '2+1', '3+1', '3+2', '4+1', '5+'];
const BINA_YASLARI = ['0', '1', '2', '3', '4', '5', '6-10', '11-15', '16-20', '21-25', '+30'];
const TIP_LISTESI = ['Eş', 'Oğul', 'Kız', 'Anne', 'Baba', 'Kardeş', 'Diğer'];

type EkKisi = { id?: string; ad: string; kod: string; numara: string; tip: string };

function telAra(numara: string) {
  const temiz = numara.replace(/[^\d+]/g, '');
  Alert.alert('Ara', numara, [
    { text: 'İptal', style: 'cancel' },
    { text: 'Ara', onPress: () => Linking.openURL(`tel:${temiz}`) },
  ]);
}

async function notIlanAc(no: string) {
  const { data } = await supabase.from('ilanlar').select('id').eq('portfoy_no', no).maybeSingle();
  if (data?.id) router.push(`/ilan/${data.id}`);
  else Alert.alert('Bulunamadı', `#${no} numaralı ilan yok.`);
}

function NotIcerik({ icerik }: { icerik: string }) {
  // #1378 / ilan 1378 gibi ilan numarası → ilan detayına git (önce ilan no ayrılır, sonra telefon)
  const parcalar = notParcala(icerik ?? '').flatMap((x): { t: string; no?: string }[] =>
    x.no ? [x] : x.t.split(/(\+?\d[\d\s()\-]{6,}\d)/g).map(t => ({ t })));
  // selectable: basılı tutup sürükleyerek metnin bir kısmını seçip kopyala
  // (tümünü kopyalamak için "Tümünü Seç" → Kopyala). Telefon linkleri hâlâ tıklanır.
  return (
    <Text selectable style={styles.notIcerik}>
      {parcalar.map(({ t: p, no }, i) => {
        // Sadece gerçek telefon: 10-13 rakam, 0/5/90/+ ile başlar (fiyat vb. sayılar link olmaz)
        if (no) {
          return <Text key={i} style={styles.notTelLink} onPress={() => notIlanAc(no)}>{p}</Text>;
        }
        const rakamlar = p.replace(/[^\d]/g, '');
        const telefonMu = rakamlar.length >= 10 && rakamlar.length <= 13
          && (p.trim().startsWith('+') || /^(0|5|90)/.test(rakamlar));
        if (telefonMu) {
          return (
            <Text key={i} style={styles.notTelLink} onPress={() => telAra(p.trim())}>{p}</Text>
          );
        }
        return <Text key={i}>{p}</Text>;
      })}
    </Text>
  );
}

function tarihFormat(iso: string) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
function isoFormat(tr: string) {
  const parts = tr.split('.');
  if (parts.length !== 3) return '';
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

function notTarihGoster(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function notTarihParse(s: string): Date | null {
  // "GG.AA.YYYY SS:DD" → Date
  const m = s.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1]), parseInt(m[4]), parseInt(m[5]));
  return isNaN(d.getTime()) ? null : d;
}

function paylasimTarihKisa(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(-2)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function paylasimTarihGoster(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatSure(sn: number): string {
  if (sn < 60) return `${sn} sn`;
  const dk = Math.floor(sn / 60);
  if (dk < 60) return `${dk} dk`;
  const sa = Math.floor(dk / 60);
  const kdk = dk % 60;
  return kdk > 0 ? `${sa} sa ${kdk} dk` : `${sa} sa`;
}
function sonAktifText(iso: string): { canli: boolean; text: string } {
  const ms = Date.now() - new Date(iso).getTime();
  const sn = Math.floor(ms / 1000);
  if (sn < 15) return { canli: true, text: 'Şu an bakıyor' };
  const dk = Math.floor(sn / 60);
  if (dk < 60) return { canli: false, text: `${dk} dk önce` };
  const sa = Math.floor(dk / 60);
  if (sa < 24) return { canli: false, text: `${sa} sa önce` };
  const gun = Math.floor(sa / 24);
  return { canli: false, text: `${gun} gün önce` };
}
// Cihaz türü (numaralama bu türe göre). Sunucuda nobet_cihaz_ozet aynı kuralı kullanır (K5 kartı).
function cihazTur(ua: string | null): string {
  if (!ua) return 'Bilinmeyen cihaz';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Cihaz';
}
// Müşteri başına TEK cihaz numarası: tüm linklerdeki ilk girişe göre sıralanır; aynı türden ≥2 cihaz varsa
// "Android 1", "Android 2" (liste kartı, tek ilan, Genel, ziyaret geçmişi hepsinde aynı numara). → device_id → " 1" | ""
function cihazNumaralari(zs: { device_id: string; ilk_giris_at: string; user_agent: string | null }[]): Map<string, string> {
  const ilk = new Map<string, { t: number; ua: string | null }>();
  for (const z of zs) {
    const t = new Date(z.ilk_giris_at).getTime();
    const e = ilk.get(z.device_id);
    if (!e) ilk.set(z.device_id, { t, ua: z.user_agent });
    else { if (t < e.t) e.t = t; if (!e.ua && z.user_agent) e.ua = z.user_agent; }
  }
  const sirali = [...ilk.entries()].sort((a, b) => a[1].t - b[1].t);
  const toplam: Record<string, number> = {}, sayac: Record<string, number> = {};
  for (const [, v] of sirali) { const t = cihazTur(v.ua); toplam[t] = (toplam[t] ?? 0) + 1; }
  const m = new Map<string, string>();
  for (const [d, v] of sirali) { const t = cihazTur(v.ua); sayac[t] = (sayac[t] ?? 0) + 1; m.set(d, toplam[t] > 1 ? ` ${sayac[t]}` : ''); }
  return m;
}
function cihazAdi(ua: string | null, no?: string): string {
  if (!ua) return 'Bilinmeyen cihaz' + (no ?? '');
  const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  let os = cihazTur(ua) + (no ?? '');
  if (/Android/i.test(ua) && !/iPhone|iPad/i.test(ua)) {
    const m = ua.match(/Android[^;)]*;\s*([^)]+?)(?:\s+Build|\))/);
    const model = m ? m[1].trim() : '';
    if (model && model !== 'K') os += ` (${model})`; // yeni Android'ler modeli gizler ("K")
  }
  let br = '';
  if (/Edg\//i.test(ua)) br = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg/i.test(ua)) br = 'Chrome';
  else if (/Firefox\//i.test(ua)) br = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) br = 'Safari';
  const ikon = /iPhone|iPad/i.test(ua) ? '📱' : isMobile ? '📱' : '💻';
  return `${ikon} ${os}${br ? ' · ' + br : ''}`;
}
function cihazKisa(ua: string | null): string {
  if (!ua) return 'Bilinmeyen';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Web';
}
function kalanSure(iso: string): { dolmus: boolean; text: string } {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return { dolmus: true, text: 'Süresi doldu' };
  const sn = Math.floor(ms / 1000);
  const saat = Math.floor(sn / 3600);
  if (saat < 1) {
    const dk = Math.max(1, Math.ceil(sn / 60));
    return { dolmus: false, text: `${dk} dakika kaldı` };
  }
  if (saat < 24) return { dolmus: false, text: `${saat} saat kaldı` };
  const gun = Math.floor(saat / 24);
  const kalanSaat = saat % 24;
  return { dolmus: false, text: kalanSaat > 0 ? `${gun} gün ${kalanSaat} saat kaldı` : `${gun} gün kaldı` };
}
function saatLabel(t: number) {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, date: `${pad(d.getDate())}.${pad(d.getMonth() + 1)}` };
}

export default function MusteriDetayScreen() {
  const { id, jarvisKart } = useLocalSearchParams<{ id: string; jarvisKart?: string }>();
  const [musteri, setMusteri] = useState<Musteri | null>(null);
  // Jarvis "Müşteri isteği" kartı: taze veri gelince istek forma eklenir/yazılır, düzenle açılır; kaydedilince kart onaylanır
  const jarvisRef = useRef<{ islem: string; istek: any } | null>(null);
  const jarvisKartIdRef = useRef<string | null>(null);
  const tazeRef = useRef(false);
  const [eslesen, setEslesen] = useState<Ilan[]>([]);
  const [elleEslesen, setElleEslesen] = useState<{id: string; ilan: Ilan}[]>([]);
  const [eslesenYuklendi, setEslesenYuklendi] = useState(false);
  const [eslesenYukleniyor, setEslesenYukleniyor] = useState(false);
  const [eslesSort, setEslesSort] = useState<'tarih' | 'fiyat_artan' | 'fiyat_azalan'>('tarih');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [duzenle, setDuzenle] = useState(false);
  const [headerAlt, setHeaderAlt] = useState(56);

  // Editable fields
  const [ad, setAd] = useState('');
  const [soyad, setSoyad] = useState('');
  const [varsayilanKod, setVarsayilanKod] = useState(VARSAYILAN_TELEFON_KODU);
  const [telKod, setTelKod] = useState(VARSAYILAN_TELEFON_KODU);
  const [telNumara, setTelNumara] = useState('');
  const [telefonRaw, setTelefonRaw] = useState('');
  type IstekState = { id?: string; satilikKiralik: '' | 'Satılık' | 'Kiralık'; tipler: string[]; tipler_haric: string[]; butceMin: string; butceMax: string; konumlar: string[]; minOda: string; binaYaslari: string[]; binaYaslari_haric: string[]; ozelIstekler: string[]; ozelIstekler_haric: string[] };
  const [istekler, setIstekler] = useState<IstekState[]>([]);
  const [activeIstekIdx, setActiveIstekIdx] = useState<number | null>(null);
  const [filterPage, setFilterPage] = useState<'main' | 'il' | 'ilce' | 'mahalle'>('main');
  const [minOda, setMinOda] = useState('');
  const [ozelIstekler, setOzelIstekler] = useState<string[]>([]);
  const [ozellikAdlari, setOzellikAdlari] = useState<string[]>([]);
  const [takipTarihi, setTakipTarihi] = useState('');
  const [tumOzellikler, setTumOzellikler] = useState<{id: string; ad: string}[]>([]);
  const [binaYaslari, setBinaYaslari] = useState<string[]>([]);
  const [etiketCakisma, setEtiketCakisma] = useState<{ ad: string; soyad: string | null } | null>(null);
  const [notlar, setNotlar] = useState<MusteriNot[]>([]);
  const [notEkle, setNotEkle] = useState(false);
  const [notIcerik, setNotIcerik] = useState('');
  const [notTarih, setNotTarih] = useState<Date>(new Date());
  const [showPicker, setShowPicker] = useState<'date' | 'time' | null>(null);
  const [showTakipPicker, setShowTakipPicker] = useState(false);
  const [showInlineTakipPicker, setShowInlineTakipPicker] = useState(false);
  const [notEditId, setNotEditId] = useState<string | null>(null);
  const [notSaving, setNotSaving] = useState(false);
  const [gorevler, setGorevler] = useState<MusteriGorev[]>([]);
  const [bildirimler, setBildirimler] = useState<any[]>([]);
  const [bildirimPopup, setBildirimPopup] = useState(false);
  const [gorevEkle, setGorevEkle] = useState(false);
  const [gorevBaslik, setGorevBaslik] = useState('');
  const [gorevAciklama, setGorevAciklama] = useState('');
  const [gorevHedefTarih, setGorevHedefTarih] = useState<Date | null>(null);
  const [gorevHedefSaat, setGorevHedefSaat] = useState<Date | null>(null);
  const [gorevEditId, setGorevEditId] = useState<string | null>(null);
  const [showGorevPicker, setShowGorevPicker] = useState(false);
  const [showGorevSaatPicker, setShowGorevSaatPicker] = useState(false);
  const [etiket, setEtiket] = useState('');
  const [durum, setDurum] = useState<'Aktif' | 'Beklemede' | 'İptal' | 'Tamamlandı'>('Aktif');
  const [musteriTipi, setMusteriTipi] = useState('Bireysel');
  const [kaynak, setKaynak] = useState<Kaynak>({ kaynak: null, reklam: null });
  const [ekKisiler, setEkKisiler] = useState<EkKisi[]>([]);
  const [tipModal, setTipModal] = useState<number | null>(null);
  const [konumSearch, setKonumSearch] = useState('');

  const tercihKonumlar = activeIstekIdx !== null ? (istekler[activeIstekIdx]?.konumlar ?? []) : [];
  const setTercihKonumlar = (v: string[] | ((p: string[]) => string[])) => {
    setIstekler(prev => prev.map((ist, i) => i === activeIstekIdx ? { ...ist, konumlar: typeof v === 'function' ? v(ist.konumlar) : v } : ist));
  };
  const ilIsaretli = (il: string) => tercihKonumlar.some(k => k === il || k.startsWith(il + ' / '));
  const ilceIsaretli = (il: string, ilce: string) => {
    const key = `${il} / ${ilce}`;
    return tercihKonumlar.some(k => k === key || k.startsWith(key + ' / '));
  };
  const mahIsaretli = (il: string, ilce: string, mah: string) =>
    tercihKonumlar.includes(`${il} / ${ilce} / ${mah}`);
  function toggleIl(il: string) {
    if (ilIsaretli(il)) setTercihKonumlar(prev => prev.filter(k => k !== il && !k.startsWith(il + ' / ')));
    else setTercihKonumlar(prev => [...prev, il]);
  }
  function toggleIlce(il: string, ilce: string) {
    const key = `${il} / ${ilce}`;
    if (ilceIsaretli(il, ilce)) setTercihKonumlar(prev => prev.filter(k => k !== key && !k.startsWith(key + ' / ')));
    else setTercihKonumlar(prev => [...prev.filter(k => k !== il), key]);
  }
  function toggleMah(il: string, ilce: string, mah: string) {
    const key = `${il} / ${ilce} / ${mah}`;
    if (mahIsaretli(il, ilce, mah)) setTercihKonumlar(prev => prev.filter(k => k !== key));
    else setTercihKonumlar(prev => [...prev.filter(k => k !== `${il} / ${ilce}`), key]);
  }
  const seciliIller = Array.from(new Set(tercihKonumlar.map(k => k.split(' / ')[0])))
    .sort((a, b) => a.localeCompare(b, 'tr'));
  const seciliIlceler: { il: string; ilce: string }[] = Array.from(
    new Set(tercihKonumlar.filter(k => k.split(' / ').length >= 2).map(k => {
      const [il, ilce] = k.split(' / '); return `${il}|${ilce}`;
    }))
  ).map(s => { const [il, ilce] = s.split('|'); return { il, ilce }; });
  const ilSayisi = seciliIller.length;
  const ilceSayisi = tercihKonumlar.filter(k => k.split(' / ').length === 2).length;
  const mahSayisi = tercihKonumlar.filter(k => k.split(' / ').length === 3).length;

  let filteredBoxList: any[] = [];
  if (filterPage === 'il') {
    filteredBoxList = ILLER_LISTESI
      .filter(i => i.toLowerCase().includes(konumSearch.toLowerCase()))
      .map(i => ({ type: 'item', kind: 'il', label: i, il: i, key: i }));
  } else if (filterPage === 'ilce') {
    seciliIller.forEach(il => {
      const ilceler = (ILLER[il] ?? []).filter(i => i.toLowerCase().includes(konumSearch.toLowerCase()));
      if (ilceler.length > 0) {
        filteredBoxList.push({ type: 'header', label: il });
        ilceler.slice().sort((a,b) => a.localeCompare(b,'tr')).forEach(ilce => {
          filteredBoxList.push({ type: 'item', kind: 'ilce', label: ilce, il, ilce, key: `${il}/${ilce}` });
        });
      }
    });
  } else if (filterPage === 'mahalle') {
    seciliIlceler.forEach(({ il, ilce }) => {
      const gruplar = getMahalleGruplar(il, ilce)
        .map(g => {
          const sm = g.semt && g.semt.toLowerCase().includes(konumSearch.toLowerCase());
          return { semt: g.semt, mahalleler: sm ? g.mahalleler : g.mahalleler.filter(m => m.toLowerCase().includes(konumSearch.toLowerCase())) };
        })
        .filter(g => g.mahalleler.length > 0);
      if (gruplar.length > 0) {
        filteredBoxList.push({ type: 'header', label: `${il} - ${ilce}` });
        gruplar.forEach(g => {
          if (g.semt) filteredBoxList.push({ type: 'header', label: `  ${g.semt}` });
          g.mahalleler.forEach(mah => filteredBoxList.push({ type: 'item', kind: 'mah', label: mah, il, ilce, mah, key: `${il}/${ilce}/${mah}` }));
        });
      }
    });
  }
  const [ilanModal, setIlanModal] = useState(false);
  const [tumIlanlar, setTumIlanlar] = useState<Ilan[]>([]);
  const [ilanSearch, setIlanSearch] = useState('');
  const [pendingIlanlar, setPendingIlanlar] = useState<Ilan[]>([]);
  const [eslesiyorBulk, setEslesiyorBulk] = useState(false);
  const [musteriFiltre, setMusteriFiltre] = useState(false);

  // Link paylaş
  const [linkModal, setLinkModal] = useState(false);
  const [yeniIlanlarAcik, setYeniIlanlarAcik] = useState(false);
  const [jarvisAcik, setJarvisAcik] = useState(false);
  const [linkTumIlanlar, setLinkTumIlanlar] = useState<Ilan[]>([]);
  const [linkSecimIds, setLinkSecimIds] = useState<string[]>([]);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [linkYukleniyor, setLinkYukleniyor] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [linkPortfoySearch, setLinkPortfoySearch] = useState('');
  const [linkSaat, setLinkSaat] = useState('24');
  const [gorevOneriModal, setGorevOneriModal] = useState<{baslik: string; tarih: string | null; rowId: string | null} | null>(null);
  const [gorevOneriSaat, setGorevOneriSaat] = useState<Date>(() => { const d = new Date(); d.setHours(7,0,0,0); return d; });
  const [showGorevOneriSaatPicker, setShowGorevOneriSaatPicker] = useState(false);

  // Paylaşımlar
  type PaylasimGecmisiRow = { id: string; paylasildigi_tarih: string; paket_token: string | null; ilanlar: { id: string; baslik: string; fiyat: number; fotograflar: string[] | null; portfoy_no: string | null; durum: string | null } | null };
  type Ziyaret = { paket_token: string | null; musteri_token: string | null; ilan_id: string | null; device_id: string; ilk_giris_at: string; son_aktif_at: string; toplam_sure_sn: number; acilis_sayisi: number; user_agent: string | null };
  type Oturum = { paket_token: string | null; ilan_id: string | null; device_id: string; baslama_at: string; son_aktif_at: string; user_agent: string | null };
  const [paylasimAcik, setPaylasimAcik] = useState(false);
  const [paylasimYukleniyor, setPaylasimYukleniyor] = useState(false);
  // Süresi dolmuşken açma denemeleri (link_dolmus_acilis)
  const [dolmusAcilis, setDolmusAcilis] = useState<DolmusAcilisItem[]>([]);
  const [aktifToken, setAktifToken] = useState<{ token: string; expires_at: string } | null>(null);
  const [paylasimGecmisi, setPaylasimGecmisi] = useState<PaylasimGecmisiRow[]>([]);
  const [ekIlanlar, setEkIlanlar] = useState<{ id: string; baslik: string; fiyat: number; fotograflar: string[] | null; portfoy_no: string | null; durum: string | null }[]>([]);
  const [ziyaretler, setZiyaretler] = useState<Ziyaret[]>([]);
  const [kartGorunum, setKartGorunum] = useState<{ paket_token: string; ilan_id: string; device_id: string; toplam_sure_sn: number; son_gorulme_at: string }[]>([]);
  const [oturumlari, setOturumlari] = useState<Oturum[]>([]);
  const [kartLog, setKartLog] = useState<KartLogItem[]>([]);
  const [timelinePeriod, setTimelinePeriod] = useState<1 | 6 | 24 | 168>(24);
  const [, setTickNow] = useState(0);
  const [tokenUzatModal, setTokenUzatModal] = useState(false);
  const [tokenUzatSaat, setTokenUzatSaat] = useState('24');
  const [uzatHedefToken, setUzatHedefToken] = useState<string | null>(null);
  const [paylasilanLinkler, setPaylasilanLinkler] = useState<{ token: string; baslik: string | null; ilan_ids: string[]; expires_at: string | null; olusturma_tarihi: string; musteri_token: string | null; emlakci_slug?: string | null; tek_ilan_slug?: string | null }[]>([]);
  const [acikLinkler, setAcikLinkler] = useState<string[]>([]);
  const [linkEtiket, setLinkEtiket] = useState('');

  // RPC + görevler + bildirimler verisini state'e uygular (hem cache hem network yolundan çağrılır)
  const applyMusteri = useCallback((rpcData: any, gData: any, bData: any) => {
    const data = rpcData?.musteri ?? null;
    const dKod = rpcData?.default_telefon_kodu || VARSAYILAN_TELEFON_KODU;
    const kData = rpcData?.iletisim ?? [];
    const nData = rpcData?.notlar ?? [];
    const jData = (rpcData?.ozellikler ?? []).map((o: any) => ({ ozellik_id: o.ozellik_id, ozellikler: { ad: o.ad } }));

    if (data) {
      setMusteri(data);
      setAd(data.ad ?? '');
      setSoyad(data.soyad ?? '');
      setTelefonRaw(data.telefon ?? '');

      setVarsayilanKod(dKod);
      const sp = ayirTelefon(data.telefon, dKod);
      setTelKod(sp.kod); setTelNumara(sp.numara.replace(/\D/g, ''));
      setMinOda(data.min_oda ?? '');
      setIstekler((rpcData?.istekler ?? []).map((i: any) => ({
        id: i.id,
        satilikKiralik: (i.satilik_kiralik === 'Satılık' || i.satilik_kiralik === 'Kiralık') ? i.satilik_kiralik : '',
        tipler: i.tip ? i.tip.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
        tipler_haric: i.tip_haric ? i.tip_haric.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
        butceMin: i.butce_min ? formatButce(String(i.butce_min)) : '',
        butceMax: i.butce_max ? formatButce(String(i.butce_max)) : '',
        konumlar: i.tercih_konum ? i.tercih_konum.split(/\s*\|\s*/).filter(Boolean) : [],
        minOda: i.min_oda ?? '',
        binaYaslari: i.bina_yasi ? i.bina_yasi.split(',').map((s: string) => s.trim()).filter(Boolean) : [],
        binaYaslari_haric: i.bina_yasi_haric ? i.bina_yasi_haric.split(',').map((s: string) => s.trim()).filter(Boolean) : [],
        ozelIstekler: i.ozellikler ? i.ozellikler.split(',').map((s: string) => s.trim()).filter(Boolean) : [],
        ozelIstekler_haric: i.ozellikler_haric ? i.ozellikler_haric.split(',').map((s: string) => s.trim()).filter(Boolean) : [],
      })));
      setTakipTarihi(data.takip_tarihi ? tarihFormat(data.takip_tarihi) : '');
      setBinaYaslari(data.bina_yasi ? data.bina_yasi.split(',') : []);
      setEtiket(data.etiketler ?? '');
      setDurum(data.durum ?? 'Aktif');
      setMusteriTipi(data.musteri_tipi ?? 'Bireysel');
      setKaynak({ kaynak: data.kaynak ?? null, reklam: data.kaynak_reklam ?? null });

      setEkKisiler((kData ?? []).map((k: any) => {
        const sp2 = ayirTelefon(k.telefon, dKod);
        return { id: k.id, ad: k.ad ?? '', kod: sp2.kod, numara: sp2.numara.replace(/\D/g, ''), tip: k.tip ?? 'Eş' };
      }));

      setNotlar(((nData ?? []) as MusteriNot[]).slice().sort((a, b) => new Date(b.tarih).getTime() - new Date(a.tarih).getTime()));

      setGorevler((gData ?? []) as MusteriGorev[]);
      setBildirimler(bData ?? []);

      if (jData) {
        setOzelIstekler(jData.map((r: any) => r.ozellik_id));
        setOzellikAdlari(jData.map((r: any) => r.ozellikler?.ad).filter(Boolean));
      } else {
        setOzelIstekler([]);
        setOzellikAdlari([]);
      }

    }
    setLoading(false);
  }, [id]);

  const fetchMusteri = useCallback(async () => {
    // stale-while-revalidate: cache varsa anında bas, arkada yenile.
    // panel_ öneki: logout'ta cacheClear('panel_') temizler (müşteri kişisel verisi kalmasın)
    const cacheKey = `panel_musteri_detay_${id}`;
    const cached = await cacheGet<any>(cacheKey);
    if (cached) applyMusteri(cached.rpcData, cached.gData, cached.bData);
    // 3 sorgu birbirinden bağımsız → paralel (art arda 3 ağ gidiş-dönüşü yavaştı)
    const [{ data: rpcData, error: rpcErr }, gRes, bRes] = await Promise.all([
      supabase.rpc('get_musteri_detay', { mid: id }),
      supabase.from('musteri_gorevler')
        .select('*').eq('musteri_id', id).order('tamamlandi').order('hedef_tarih', { ascending: true, nullsFirst: false }),
      supabase.from('bildirimler')
        .select('id, tip, veri, okundu_at, created_at')
        .eq('musteri_id', id).is('silindi_at', null)
        .order('created_at', { ascending: false }),
    ]);
    if (rpcErr) { console.error('RPC error:', rpcErr); if (!cached) Alert.alert('Hata', rpcErr.message); setLoading(false); return; }
    const gData: any = rpcData?.musteri ? gRes.data : null;
    const bData: any = rpcData?.musteri ? bRes.data : null;
    applyMusteri(rpcData, gData, bData);
    cacheSet(cacheKey, { rpcData, gData, bData });
    tazeRef.current = true;
    jarvisUygula();
  }, [id, applyMusteri]);

  const fetchTumOzellikler = useCallback(async () => {
    if (tumOzellikler.length > 0) return;
    const { data } = await supabase.from('ozellikler').select('*').order('ad');
    if (data) setTumOzellikler(data);
  }, [tumOzellikler.length]);

  const ODALAR_ORDER = ['Stüdyo', '1+0', '1+1', '2+1', '3+1', '3+2', '4+1', '5+'];
  function istekEslesiyor(istek: any, ilan: any): boolean {
    if (!istek.tip && !istek.satilik_kiralik && istek.butce_min == null && istek.butce_max == null && !istek.tercih_konum && !istek.min_oda && !istek.bina_yasi) return false;
    if (istek.satilik_kiralik && ilan.tip !== istek.satilik_kiralik) return false;
    const f = Number(ilan.fiyat);
    if (istek.butce_min != null && f < Number(istek.butce_min)) return false;
    if (istek.butce_max != null && f > Number(istek.butce_max)) return false;
    if (istek.tip) {
      const tipler = istek.tip.split(',').map((t: string) => t.trim()).filter(Boolean);
      if (tipler.length && !tipler.some((t: string) => (ilan.kategori ?? '').toLowerCase().includes(t.toLowerCase()))) return false;
    }
    if (istek.tercih_konum) {
      const konumListesi = istek.tercih_konum.split(/\s*\|\s*/).filter(Boolean);
      const match = konumListesi.some((konum: string) => {
        const [kil, kilce, kmah] = konum.split(' / ').map((p: string) => p.trim());
        if (kmah) {
          if (kil && ilan.konum?.toLowerCase() !== kil.toLowerCase()) return false;
          if (kilce && ilan.ilce?.toLowerCase() !== kilce.toLowerCase()) return false;
          return ilan.mahalle?.toLowerCase().includes(kmah.toLowerCase()) ?? false;
        }
        if (kilce) {
          if (kil && ilan.konum?.toLowerCase() !== kil.toLowerCase()) return false;
          return ilan.ilce?.toLowerCase() === kilce.toLowerCase();
        }
        if (kil) return ilan.konum?.toLowerCase() === kil.toLowerCase();
        return false;
      });
      if (!match) return false;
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
      if (list.length && (!ilan.kat_sayisi || !list.includes(ilan.kat_sayisi))) return false;
    }
    if (istek.bulundugu_kat) {
      const list = istek.bulundugu_kat.split(',').map((s: string) => s.trim());
      if (list.length && (!ilan.bulundugu_kat || !list.includes(ilan.bulundugu_kat))) return false;
    }
    return true;
  }

  const fetchEslesenIlanlar = useCallback(async () => {
    setEslesenYukleniyor(true);
    const [{ data: eslesme }, { data: mIstekler }, { data: ilanlar }] = await Promise.all([
      supabase.from('eslesmeler').select('id, ilan_id, ilanlar(*)').eq('musteri_id', id),
      supabase.from('musteri_istekler').select('*').eq('musteri_id', id),
      supabase.from('ilanlar').select('*').eq('durum', 'Aktif').limit(200),
    ]);

    setElleEslesen((eslesme ?? []).map((e: any) => ({ id: e.id, ilan: e.ilanlar })));

    if (!mIstekler?.length) {
      setEslesen([]);
    } else {
      const filtered = (ilanlar ?? []).filter((ilan: any) =>
        (mIstekler ?? []).some((istek: any) => istekEslesiyor(istek, ilan))
      );
      setEslesen(filtered.slice(0, 20));
    }
    setEslesenYuklendi(true);
    setEslesenYukleniyor(false);
  }, [id]);

  useFocusEffect(useCallback(() => { fetchMusteri(); }, [fetchMusteri]));

  useEffect(() => {
    if (!jarvisKart) return;
    router.setParams({ jarvisKart: undefined });
    (async () => {
      const { data: k } = await supabase.from('jarvis_kartlar').select('id, tur, veri, durum, musteri_id').eq('id', jarvisKart).maybeSingle();
      const v = k?.veri as any;
      if (!k || k.tur !== 'musteri_istek' || k.durum !== 'bekliyor' || k.musteri_id !== id || !v?.istek) return;
      jarvisKartIdRef.current = k.id;
      jarvisRef.current = { islem: v.islem ?? 'ekle', istek: v.istek };
      jarvisUygula();
    })();
  }, [jarvisKart]);

  function jarvisUygula() {
    const j = jarvisRef.current;
    if (!j || !tazeRef.current) return;
    jarvisRef.current = null;
    const i = j.istek;
    const alanlar: Partial<IstekState> = {};
    if (i.satilik_kiralik === 'Satılık' || i.satilik_kiralik === 'Kiralık') alanlar.satilikKiralik = i.satilik_kiralik;
    if (i.tip) alanlar.tipler = String(i.tip).split(',').map((x: string) => x.trim()).filter(Boolean);
    if (i.butce_min) alanlar.butceMin = formatButce(String(i.butce_min));
    if (i.butce_max) alanlar.butceMax = formatButce(String(i.butce_max));
    if (i.tercih_konum) alanlar.konumlar = String(i.tercih_konum).split('|').map((x: string) => x.trim()).filter(Boolean);
    if (i.min_oda) alanlar.minOda = i.min_oda;
    // Jarvis özellik değişikliği: değişiklikten sonraki TAM liste (verilmediyse anahtar yok → mevcut korunur)
    if (Array.isArray(i.ozellik_ids)) alanlar.ozelIstekler = i.ozellik_ids;
    if (Array.isArray(i.ozellik_ids_haric)) alanlar.ozelIstekler_haric = i.ozellik_ids_haric;
    const bos: IstekState = { satilikKiralik: '', tipler: [], tipler_haric: [], butceMin: '', butceMax: '', konumlar: [], minOda: '', binaYaslari: [], binaYaslari_haric: [], ozelIstekler: [], ozelIstekler_haric: [] };
    setIstekler(p => j.islem === 'degistir' && p.length
      ? [{ ...p[0], ...alanlar }, ...p.slice(1)]
      : [...p, { ...bos, ...alanlar }]);
    setDuzenle(true);
    fetchTumOzellikler();
  }

  const fetchPaylasim = useCallback(async (silent = false) => {
    if (!silent) setPaylasimYukleniyor(true);
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { if (!silent) setPaylasimYukleniyor(false); return; }
    const [tokenRes, gecmisRes, ziyaretRes, oturumRes, linklerRes, kartRes, kartLogRes, dolmusRes] = await Promise.all([
      supabase.from('musteri_tokenler').select('token, expires_at').eq('user_id', session.user.id).eq('musteri_id', id).maybeSingle(),
      supabase.from('musteri_paylasim_gecmisi')
        .select('id, paylasildigi_tarih, paket_token, ilanlar(id, baslik, fiyat, fotograflar, portfoy_no, durum)')
        .eq('user_id', session.user.id).eq('musteri_id', id)
        .order('paylasildigi_tarih', { ascending: false }),
      supabase.rpc('get_musteri_ziyaretleri', { p_musteri_id: id }),
      supabase.rpc('get_musteri_oturumlari', { p_musteri_id: id }),
      supabase.rpc('get_musteri_linkleri', { p_musteri_id: id }),
      supabase.rpc('get_musteri_kart_gorunumleri', { p_musteri_id: id }),
      supabase.rpc('get_musteri_kart_loglari', { p_musteri_id: id }),
      supabase.from('link_dolmus_acilis').select('id, created_at, etiket, tur, user_agent, device_id')
        .eq('musteri_id', id).eq('bot', false).order('created_at', { ascending: false }).limit(200),
    ]);
    setDolmusAcilis(((dolmusRes.data ?? []) as any[]).filter(r => !isBotUA(r.user_agent)) as any);
    // robot (Google sesli okuma vb.) cihazlarını tamamen çıkar — kart verisinde UA yok, device_id ile süz
    const botDev = new Set([...((ziyaretRes.data ?? []) as any[]), ...((oturumRes.data ?? []) as any[])].filter(r => isBotUA(r.user_agent)).map(r => r.device_id));
    const insan = (r: any) => !botDev.has(r.device_id);
    setKartGorunum(((kartRes.data ?? []) as any[]).filter(insan) as any);
    setKartLog(((kartLogRes.data ?? []) as any[]).filter(insan) as any);
    setAktifToken(tokenRes.data ? { token: tokenRes.data.token, expires_at: tokenRes.data.expires_at } : null);
    setPaylasilanLinkler((linklerRes.data ?? []) as any);
    setPaylasimGecmisi((gecmisRes.data ?? []) as any);
    setZiyaretler(((ziyaretRes.data ?? []) as any[]).filter(insan) as any);
    const oturumData = ((oturumRes.data ?? []) as any[]).filter(insan) as { ilan_id: string | null }[];
    setOturumlari(oturumData as any);
    const gecmisIds = new Set(((gecmisRes.data ?? []) as any[]).map(p => p.ilanlar?.id).filter(Boolean));
    const eksikIds = Array.from(new Set(oturumData.map(o => o.ilan_id).filter((x): x is string => !!x && !gecmisIds.has(x))));
    if (eksikIds.length) {
      const { data: ek } = await supabase.from('ilanlar').select('id, baslik, fiyat, fotograflar, portfoy_no, durum').in('id', eksikIds);
      setEkIlanlar((ek ?? []) as any);
    } else {
      setEkIlanlar([]);
    }
    if (!silent) setPaylasimYukleniyor(false);
  }, [id]);

  useEffect(() => {
    if (paylasimAcik) fetchPaylasim();
  }, [paylasimAcik, fetchPaylasim]);

  useEffect(() => {
    if (!paylasimAcik) return;
    const tick = setInterval(() => setTickNow(t => t + 1), 5000);
    const refresh = setInterval(() => { fetchPaylasim(true); }, 10000);
    return () => { clearInterval(tick); clearInterval(refresh); };
  }, [paylasimAcik, fetchPaylasim]);

  function tokenUzatAc(hedefToken?: string) {
    setUzatHedefToken(hedefToken ?? null);
    setTokenUzatSaat('24');
    setTokenUzatModal(true);
  }

  // Jarvis not/istek/görev/paylaşım yazmış olabilir → pencere kapanınca sayfa yenilenir
  function jarvisKapat() {
    setJarvisAcik(false);
    fetchMusteri();
    if (eslesenYuklendi) fetchEslesenIlanlar();
    if (paylasimAcik) fetchPaylasim(true);
  }

  async function tokenUzatKaydet() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const yeniIso = new Date(Date.now() + (parseInt(tokenUzatSaat) || 1) * 60 * 60 * 1000).toISOString();
    // Tek bir linkin süresi uzatılıyorsa sadece o paketi güncelle, diğerlerine dokunma.
    if (uzatHedefToken) {
      const { error } = await supabase.from('paylasim_paketleri')
        .update({ expires_at: yeniIso })
        .eq('emlakci_id', session.user.id).eq('token', uzatHedefToken);
      if (error) { Alert.alert('Hata', error.message); return; }
      setPaylasilanLinkler(prev => prev.map(l => l.token === uzatHedefToken ? { ...l, expires_at: yeniIso } : l));
      setTokenUzatModal(false);
      setUzatHedefToken(null);
      return;
    }
    if (!aktifToken) return;
    const { error } = await supabase.from('musteri_tokenler')
      .update({ expires_at: yeniIso })
      .eq('user_id', session.user.id).eq('musteri_id', id);
    if (error) { Alert.alert('Hata', error.message); return; }
    await supabase.from('paylasim_paketleri')
      .update({ expires_at: yeniIso })
      .eq('emlakci_id', session.user.id).eq('musteri_token', aktifToken.token);
    setAktifToken({ ...aktifToken, expires_at: yeniIso });
    setPaylasilanLinkler(prev => prev.map(l => l.musteri_token === aktifToken.token ? { ...l, expires_at: yeniIso } : l));
    setTokenUzatModal(false);
  }

  function linkIptal(linkToken: string) {
    Alert.alert('Linki İptal Et', 'Bu linkin süresi hemen doldurulsun mu? Açan kişi artık göremez.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'İptal Et', style: 'destructive', onPress: async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const nowIso = new Date().toISOString();
        const { error } = await supabase.from('paylasim_paketleri')
          .update({ expires_at: nowIso })
          .eq('emlakci_id', session.user.id).eq('token', linkToken);
        if (error) { Alert.alert('Hata', error.message); return; }
        setPaylasilanLinkler(prev => prev.map(l => l.token === linkToken ? { ...l, expires_at: nowIso } : l));
      }},
    ]);
  }

  // tek ilan: sadece geçmiş kaydı (link müşterinin ortak token'ı, kapatılırsa hepsi kapanır)
  function paylasimSil(gecmisId: string) {
    Alert.alert('Paylaşımı Sil', 'Bu paylaşım geçmişten silinsin mi?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('musteri_paylasim_gecmisi').delete().eq('id', gecmisId);
        if (error) { Alert.alert('Hata', error.message); return; }
        setPaylasimGecmisi(prev => prev.filter(p => p.id !== gecmisId));
      }},
    ]);
  }

  // liste: geçmişten sil + linkin süresini doldur
  function paketSil(paketToken: string) {
    Alert.alert('Listeyi Sil', 'Bu liste silinsin mi? Link de kapanır, müşteri artık açamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const nowIso = new Date().toISOString();
        const { error: e1 } = await supabase.from('paylasim_paketleri')
          .update({ expires_at: nowIso })
          .eq('emlakci_id', session.user.id).eq('token', paketToken);
        if (e1) { Alert.alert('Hata', e1.message); return; }
        const { error: e2 } = await supabase.from('musteri_paylasim_gecmisi').delete()
          .eq('user_id', session.user.id).eq('musteri_id', id).eq('paket_token', paketToken);
        if (e2) { Alert.alert('Hata', e2.message); return; }
        setPaylasimGecmisi(prev => prev.filter(p => p.paket_token !== paketToken));
        setPaylasilanLinkler(prev => prev.map(l => l.token === paketToken ? { ...l, expires_at: nowIso } : l));
      }},
    ]);
  }

  function tokenDoldur() {
    if (!aktifToken) return;
    Alert.alert('Süreyi Doldur', 'Link süresi hemen doldurulsun mu? Müşteri artık açamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Doldur', style: 'destructive', onPress: async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const nowIso = new Date().toISOString();
        const { error } = await supabase.from('musteri_tokenler')
          .update({ expires_at: nowIso })
          .eq('user_id', session.user.id).eq('musteri_id', id);
        if (error) { Alert.alert('Hata', error.message); return; }
        await supabase.from('paylasim_paketleri')
          .update({ expires_at: nowIso })
          .eq('emlakci_id', session.user.id).eq('musteri_token', aktifToken.token);
        setAktifToken({ ...aktifToken, expires_at: nowIso });
      }},
    ]);
  }

  useEffect(() => {
    const e = etiket.trim();
    if (!e || !duzenle) { setEtiketCakisma(null); return; }
    const handle = setTimeout(async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase.from('musteriler').select('ad, soyad').eq('user_id', user.id).eq('etiketler', e).neq('id', id).limit(1);
      setEtiketCakisma(data && data.length > 0 ? (data[0] as { ad: string; soyad: string | null }) : null);
    }, 400);
    return () => clearTimeout(handle);
  }, [etiket, id, duzenle]);

  function formatButce(val: string) {
    const digits = val.replace(/\D/g, '');
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  async function handleKaydet() {
    if (!ad) { Alert.alert('Hata', 'Ad zorunludur.'); return; }
    if (etiketCakisma) {
      Alert.alert('Etiket Çakışması', 'Bu etiket başka müşteride var');
      return;
    }
    setSaving(true);
    const tamTelefon = birlestirTelefon(telKod, telNumara);
    const { error } = await supabase.from('musteriler').update({
      ad, soyad: soyad || null,
      telefon: tamTelefon,
      takip_tarihi: takipTarihi ? isoFormat(takipTarihi) : null,
      etiketler: etiket.trim() || null,
      durum,
      musteri_tipi: musteriTipi,
      kaynak: kaynak.kaynak, kaynak_reklam: kaynak.reklam?.trim() || null,
    }).eq('id', id);

    if (error) { Alert.alert('Hata', error.message); setSaving(false); return; }

    await supabase.from('musteri_istekler').delete().eq('musteri_id', id);
    const validIstekler = istekler.filter(i => i.tipler.length || i.butceMin || i.butceMax || i.konumlar.length || i.satilikKiralik);
    if (validIstekler.length) {
      const iRows = validIstekler.map(i => ({
        musteri_id: id,
        ...(i.id ? { id: i.id } : {}),
        satilik_kiralik: i.satilikKiralik || null,
        tip: i.tipler.length ? i.tipler.join(',') : null,
        tip_haric: i.tipler_haric.length ? i.tipler_haric.join(',') : null,
        butce_min: i.butceMin ? parseInt(i.butceMin.replace(/\./g, '')) : null,
        butce_max: i.butceMax ? parseInt(i.butceMax.replace(/\./g, '')) : null,
        tercih_konum: i.konumlar.length ? i.konumlar.join(' | ') : null,
        min_oda: i.minOda || null,
        bina_yasi: i.binaYaslari.length ? i.binaYaslari.join(',') : null,
        bina_yasi_haric: i.binaYaslari_haric.length ? i.binaYaslari_haric.join(',') : null,
      }));
      const { data: insertedIstekler, error: iErr } = await supabase.from('musteri_istekler').insert(iRows).select('id');
      if (iErr) { Alert.alert('İstek kaydı hatası', iErr.message); setSaving(false); return; }
      if (insertedIstekler) {
        const ozRows = insertedIstekler.flatMap((ins, idx) => [
          ...(validIstekler[idx].ozelIstekler ?? []).map(oid => ({ musteri_istek_id: ins.id, ozellik_id: oid, haric: false })),
          ...(validIstekler[idx].ozelIstekler_haric ?? []).map(oid => ({ musteri_istek_id: ins.id, ozellik_id: oid, haric: true })),
        ]);
        if (ozRows.length) await supabase.from('musteri_istek_ozellikler').insert(ozRows);
      }
    }


    await supabase.from('musteri_iletisim').delete().eq('musteri_id', id);
    const cleanKisiler = ekKisiler.map(k => ({ ad: k.ad.trim(), telefon: birlestirTelefon(k.kod, k.numara), tip: k.tip })).filter(k => k.ad || k.telefon);
    if (cleanKisiler.length) {
      const kRows = cleanKisiler.map((k, i) => ({
        musteri_id: id, ad: k.ad || '—', telefon: k.telefon, tip: k.tip || null, sira: i,
      }));
      const { error: kErr } = await supabase.from('musteri_iletisim').insert(kRows);
      if (kErr) { Alert.alert('Ek kişi kaydı hatası', kErr.message); setSaving(false); return; }
    }

    yerelBildirimleriYenile();
    if (jarvisKartIdRef.current) {
      await supabase.from('jarvis_kartlar').update({ durum: 'onaylandi', duzenlendi: false, karar_at: new Date().toISOString() }).eq('id', jarvisKartIdRef.current);
      jarvisKartIdRef.current = null;
    }
    setDuzenle(false);
    fetchMusteri();
    setSaving(false);
  }

  async function handleIlanModalAc() {
    const { data } = await supabase.from('ilanlar').select('*').eq('durum', 'Aktif').order('olusturma_tarihi', { ascending: false });
    setTumIlanlar(data ?? []);
    setIlanSearch('');
    setPendingIlanlar([]);
    setMusteriFiltre(istekler.length > 0);
    setIlanModal(true);
  }

  function ilanMusteriUyuyor(ilan: Ilan): boolean {
    if (!istekler.length) return true;
    return istekler.some(istek => {
      const f = Number(ilan.fiyat);
      const bMin = istek.butceMin ? parseInt(istek.butceMin.replace(/\./g, '')) : null;
      const bMax = istek.butceMax ? parseInt(istek.butceMax.replace(/\./g, '')) : null;
      if (bMin != null && f < bMin) return false;
      if (bMax != null && f > bMax) return false;
      if (istek.satilikKiralik && ilan.tip !== istek.satilikKiralik) return false;
      if (istek.tipler.length && !istek.tipler.some(t => (ilan.kategori ?? '').toLowerCase().includes(t.toLowerCase()))) return false;
      return true;
    });
  }

  function musteriOzetStr(): string {
    if (!istekler.length) return '';
    const parts: string[] = [];
    const birlesik = { tipler: new Set<string>(), butceMinler: [] as number[], butceMaxler: [] as number[] };
    for (const i of istekler) {
      i.tipler.forEach(t => birlesik.tipler.add(t));
      if (i.butceMin) birlesik.butceMinler.push(parseInt(i.butceMin.replace(/\./g, '')));
      if (i.butceMax) birlesik.butceMaxler.push(parseInt(i.butceMax.replace(/\./g, '')));
    }
    if (birlesik.tipler.size) parts.push([...birlesik.tipler].join('/'));
    if (birlesik.butceMinler.length || birlesik.butceMaxler.length) {
      const mn = birlesik.butceMinler.length ? `min ₺${Math.min(...birlesik.butceMinler).toLocaleString('tr-TR')}` : '';
      const mx = birlesik.butceMaxler.length ? `max ₺${Math.max(...birlesik.butceMaxler).toLocaleString('tr-TR')}` : '';
      parts.push([mn, mx].filter(Boolean).join(' – '));
    }
    return parts.join(' · ');
  }

  function togglePendingIlan(ilan: Ilan) {
    const zaten = elleEslesen.some(e => e.ilan?.id === ilan.id);
    if (zaten) return;
    setPendingIlanlar(prev =>
      prev.some(i => i.id === ilan.id) ? prev.filter(i => i.id !== ilan.id) : [...prev, ilan]
    );
  }

  async function handleEslesBulk() {
    if (pendingIlanlar.length === 0) return;
    setEslesiyorBulk(true);
    for (const ilan of pendingIlanlar) {
      const zaten = elleEslesen.some(e => e.ilan?.id === ilan.id);
      if (!zaten) {
        await supabase.from('eslesmeler').insert({ musteri_id: id, ilan_id: ilan.id });
      }
    }
    setIlanModal(false);
    setPendingIlanlar([]);
    setEslesiyorBulk(false);
    fetchMusteri();
  }

  async function handleEslesIptal(eslesmeId: string) {
    Alert.alert('Eşleşmeyi İptal Et', 'Bu eşleştirmeyi kaldırmak istediğinize emin misiniz?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'İptal Et', style: 'destructive', onPress: async () => {
        await supabase.from('eslesmeler').delete().eq('id', eslesmeId);
        fetchMusteri();
      }},
    ]);
  }

  async function handleLinkModalAc() {
    setLinkModal(true);
    setLinkUrl(null);
    setLinkSecimIds([]);
    setLinkEtiket('');
    setLinkSearch('');
    setLinkPortfoySearch('');
    if (linkTumIlanlar.length === 0) {
      setLinkYukleniyor(true);
      const { data } = await supabase.from('ilanlar').select('*').eq('durum', 'Aktif').order('olusturma_tarihi', { ascending: false });
      setLinkTumIlanlar(data ?? []);
      setLinkYukleniyor(false);
    }
  }

  function toggleLinkIlan(ilanId: string) {
    setLinkSecimIds(prev => prev.includes(ilanId) ? prev.filter(x => x !== ilanId) : [...prev, ilanId]);
  }

  async function handleLinkOlustur() {
    if (linkSecimIds.length === 0) return;
    setLinkYukleniyor(true);
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setLinkYukleniyor(false); return; }
    const expiresAt = new Date(Date.now() + (parseInt(linkSaat) || 1) * 60 * 60 * 1000).toISOString();
    const genel = (musteri?.ad ?? '').trim().toLowerCase() === 'genel';
    const yeniToken = () => { const arr = new Uint8Array(12); crypto.getRandomValues(arr); return Array.from(arr).map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 16); };
    let musteriToken: string;
    if (genel) {
      // Genel: her link bağımsız — kendi unique musteri_token'ı, musteri_tokenler'e dokunma.
      musteriToken = yeniToken();
    } else {
      const { data: mevcutMt } = await supabase.from('musteri_tokenler').select('token').eq('user_id', session.user.id).eq('musteri_id', id).single();
      if (mevcutMt) {
        musteriToken = mevcutMt.token;
        await supabase.from('musteri_tokenler').update({ expires_at: expiresAt }).eq('user_id', session.user.id).eq('musteri_id', id);
      } else {
        musteriToken = yeniToken();
        await supabase.from('musteri_tokenler').insert({ token: musteriToken, user_id: session.user.id, musteri_id: id, expires_at: expiresAt });
      }
    }
    const trMap: Record<string, string> = { ğ:'g', ü:'u', ş:'s', ı:'i', ö:'o', ç:'c', İ:'i', Ğ:'g', Ü:'u', Ş:'s', Ö:'o', Ç:'c' };
    const adNorm = (musteri?.ad ?? '').toLowerCase().replace(/[ğüşıöçİĞÜŞÖÇ]/g, (c: string) => trMap[c] ?? c).replace(/[^a-z0-9]/g, '').slice(0, 10);
    const arr2 = new Uint8Array(3);
    crypto.getRandomValues(arr2);
    const suffix = Array.from(arr2).map(b => b.toString(36)).join('').slice(0, 4);
    const paketToken = `${adNorm || 'ilan'}-${suffix}`;
    const etiket = linkEtiket.trim() || null;
    const { error } = await supabase.from('paylasim_paketleri').insert({ token: paketToken, baslik: etiket, ilan_ids: linkSecimIds, emlakci_id: session.user.id, musteri_id: id, musteri_token: musteriToken, expires_at: expiresAt });
    if (error) { Alert.alert('Hata', error.message); setLinkYukleniyor(false); return; }
    setPaylasilanLinkler(prev => [{ token: paketToken, baslik: etiket, ilan_ids: linkSecimIds, expires_at: expiresAt, olusturma_tarihi: new Date().toISOString(), musteri_token: musteriToken }, ...prev]);
    await supabase.from('musteri_paylasim_gecmisi').insert(
      linkSecimIds.map(ilanId => ({ user_id: session.user.id, musteri_id: id, ilan_id: ilanId, paket_token: linkSecimIds.length > 1 ? paketToken : null }))
    );
    const url = `https://www.emlak-otomasyon.com/ozel-ilanlar/${paketToken}/${musteriToken}`;
    setLinkUrl(url);
    setLinkYukleniyor(false);
  }

  function notEkleAc() {
    setNotEditId(null);
    setNotIcerik('');
    setNotTarih(new Date());
    setNotEkle(true);
  }

  function notDuzenleAc(n: MusteriNot) {
    setNotEditId(n.id);
    setNotIcerik(n.icerik);
    const d = new Date(n.tarih);
    setNotTarih(isNaN(d.getTime()) ? new Date() : d);
    setNotEkle(true);
  }

  async function refreshNotlar() {
    const { data } = await supabase.from('musteri_notlar')
      .select('*').eq('musteri_id', id).order('tarih', { ascending: false });
    setNotlar((data ?? []) as MusteriNot[]);
  }

  function bildirimLabel(b: any): { ico: string; baslik: string; alt: string } {
    const veri = b.veri ?? {};
    switch (b.tip) {
      case 'eslesme-musteri': return { ico: '👤', baslik: 'Eşleşen İlanlar', alt: `${veri.eslesen_count ?? 0} uygun ilan eşleşiyor` };
      case 'takip': {
        const t = veri.takip_tarihi;
        if (t) { const [y, mo, d] = String(t).split('-'); return { ico: '⚠️', baslik: 'Takip Tarihi', alt: `Takip tarihi: ${d}.${mo}.${y}` }; }
        return { ico: '⚠️', baslik: 'Takip Tarihi', alt: 'Takip tarihi geldi' };
      }
      case 'sessiz': return { ico: '🔕', baslik: 'Hareketsiz', alt: '7+ gündür iletişim yok' };
      case 'gorev-gecikti': return { ico: '📋', baslik: 'Gecikmiş Görev', alt: `"${veri.baslik ?? ''}"` };
      case 'asistan': return { ico: '🤖', baslik: 'Asistan', alt: String(veri.mesaj ?? '').replace(/[#*_`]/g, '').trim() };
      default: return { ico: '🔔', baslik: 'Bildirim', alt: '' };
    }
  }

  async function bildirimOkundu(bid: string) {
    const b = bildirimler.find(x => x.id === bid);
    const yeni = b?.okundu_at ? null : new Date().toISOString();
    setBildirimler(prev => prev.map(x => x.id === bid ? { ...x, okundu_at: yeni } : x));
    await supabase.from('bildirimler').update({ okundu_at: yeni }).eq('id', bid);
  }

  async function tumBildirimleriOkundu() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    if (!bildirimler.some(b => !b.okundu_at)) return;
    const onceki = bildirimler;
    const now = new Date().toISOString();
    setBildirimler(prev => prev.map(x => ({ ...x, okundu_at: x.okundu_at ?? now })));
    // id listesi yerine filtre: yüzlerce id URL'i aşıyor, update sessizce 0 satır yapıyordu
    const { error } = await supabase.from('bildirimler').update({ okundu_at: now })
      .eq('user_id', session.user.id).eq('musteri_id', id).is('okundu_at', null).is('silindi_at', null);
    if (error) setBildirimler(onceki);
  }

  async function handleNotKaydet() {
    if (!notIcerik.trim()) return;
    if (notSaving) return;
    setNotSaving(true);
    try {
    const tarihIso = notTarih.toISOString();
    const icerik = notIcerik.trim();
    if (notEditId) {
      const { error } = await supabase.from('musteri_notlar').update({ icerik, tarih: tarihIso }).eq('id', notEditId);
      if (error) { Alert.alert('Hata', error.message); return; }
    } else {
      const { error } = await supabase.from('musteri_notlar').insert({ musteri_id: id, icerik, tarih: tarihIso });
      if (error) { Alert.alert('Hata', error.message); return; }
      // Yeni not → taahhüt analizi (geçici kapatıldı)
      // const { data: { session } } = await supabase.auth.getSession();
      // if (session) {
      //   fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/not-analiz`, {
      //     method: 'POST',
      //     headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
      //     body: JSON.stringify({ musteri_id: id, not_icerik: icerik }),
      //   }).then(async (res) => {
      //     if (!res.ok) return;
      //     const d = await res.json();
      //     if (d.gorev && d.baslik) {
      //       const defaultSaat = new Date(); defaultSaat.setHours(7, 0, 0, 0);
      //       setGorevOneriSaat(defaultSaat);
      //       setGorevOneriModal({ baslik: d.baslik, tarih: d.tarih ?? null, rowId: d.rowId ?? null });
      //     }
      //   }).catch(() => {});
      // }
    }
    setNotEkle(false);
    setNotEditId(null);
    setNotIcerik('');
    refreshNotlar();
    } finally {
      setNotSaving(false);
    }
  }

  async function handleNotSil(notId: string) {
    Alert.alert('Notu Sil', 'Bu not silinsin mi?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        await supabase.from('musteri_notlar').delete().eq('id', notId);
        setNotlar(prev => prev.filter(n => n.id !== notId));
      }},
    ]);
  }

  async function refreshGorevler() {
    const { data } = await supabase.from('musteri_gorevler')
      .select('*').eq('musteri_id', id).order('tamamlandi').order('hedef_tarih', { ascending: true, nullsFirst: false });
    setGorevler((data ?? []) as MusteriGorev[]);
  }

  function gorevEkleAc() {
    setGorevEditId(null);
    setGorevBaslik('');
    setGorevAciklama('');
    setGorevHedefTarih(null);
    setGorevEkle(true);
  }

  function gorevDuzenleAc(g: MusteriGorev) {
    setGorevEditId(g.id);
    setGorevBaslik(g.baslik);
    setGorevAciklama(g.aciklama ?? '');
    const existing = g.hedef_tarih ? new Date(g.hedef_tarih) : null;
    setGorevHedefTarih(existing);
    if (existing && (existing.getHours() !== 0 || existing.getMinutes() !== 0)) {
      setGorevHedefSaat(existing);
    } else {
      setGorevHedefSaat(null);
    }
    setGorevEkle(true);
  }

  async function handleGorevKaydet() {
    if (!gorevBaslik.trim()) return;
    let hedefDate: Date | null = gorevHedefTarih ? new Date(gorevHedefTarih) : null;
    if (hedefDate && gorevHedefSaat) {
      hedefDate.setHours(gorevHedefSaat.getHours(), gorevHedefSaat.getMinutes(), 0, 0);
    } else if (hedefDate) {
      hedefDate.setHours(0, 0, 0, 0);
    }
    const payload = {
      musteri_id: id,
      baslik: gorevBaslik.trim(),
      aciklama: gorevAciklama.trim() || null,
      hedef_tarih: hedefDate ? hedefDate.toISOString() : null,
    };
    if (gorevEditId) {
      const { error } = await supabase.from('musteri_gorevler').update(payload).eq('id', gorevEditId);
      if (error) { Alert.alert('Hata', error.message); return; }
    } else {
      const { error } = await supabase.from('musteri_gorevler').insert(payload);
      if (error) { Alert.alert('Hata', error.message); return; }
    }
    yerelBildirimleriYenile();
    setGorevEkle(false);
    setGorevEditId(null);
    setGorevBaslik('');
    setGorevAciklama('');
    setGorevHedefTarih(null);
    setGorevHedefSaat(null);
    refreshGorevler();
  }

  async function handleGorevTamamla(g: MusteriGorev) {
    await supabase.from('musteri_gorevler').update({ tamamlandi: !g.tamamlandi }).eq('id', g.id);
    yerelBildirimleriYenile();
    setGorevler(prev => prev.map(x => x.id === g.id ? { ...x, tamamlandi: !x.tamamlandi } : x));
  }

  async function handleGorevSil(gorevId: string) {
    Alert.alert('Görevi Sil', 'Bu görev silinsin mi?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        await supabase.from('musteri_gorevler').delete().eq('id', gorevId);
        yerelBildirimleriYenile();
        setGorevler(prev => prev.filter(g => g.id !== gorevId));
      }},
    ]);
  }

  async function handleSil() {
    Alert.alert('Müşteriyi Sil', 'Bu müşteriyi silmek istediğinize emin misiniz?', [
      { text: 'İptal', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('musteriler').delete().eq('id', id);
        if (error) { Alert.alert('Hata', error.message); return; }
        // replace iOS'ta root stack'i boşaltıp uygulamadan atıyordu (bildirimden açılınca)
        if (router.canDismiss()) {
          router.dismissAll();
          requestAnimationFrame(() => router.navigate('/(tabs)/musteriler' as any));
        } else {
          router.navigate('/(tabs)/musteriler' as any);
        }
      }},
    ]);
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}><ActivityIndicator size="large" color={Colors.primary} /></View>
      </SafeAreaView>
    );
  }

  if (!musteri) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}><Text>Müşteri bulunamadı</Text></View>
      </SafeAreaView>
    );
  }

  const initials = `${ad[0] ?? '?'}${soyad[0] ?? ''}`.toUpperCase();
  const isGenel = (musteri?.ad ?? '').trim().toLowerCase() === 'genel';
  const bildirimlerOkunmamis = bildirimler.filter(b => !b.okundu_at).length;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header} onLayout={e => setHeaderAlt(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={styles.geri}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{ad} {soyad}</Text>
        <View style={styles.headerActions}>
          {duzenle ? (
            <View style={{ width: 22 }} />
          ) : (
            <>
              {bildirimler.length > 0 && (
                <TouchableOpacity style={[styles.linkBtn, { overflow: 'visible' }]} onPress={() => setBildirimPopup(true)}>
                  <Text style={styles.linkBtnText}>🔔</Text>
                  {bildirimlerOkunmamis > 0 && (
                    <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
                      <Text style={{ fontSize: 9, fontWeight: '700', color: '#fff' }}>{bildirimlerOkunmamis}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.linkBtn} onPress={() => setJarvisAcik(true)}>
                <Text style={styles.linkBtnText}>🤖</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.duzenleBtn} onPress={() => { setDuzenle(true); fetchTumOzellikler(); }}>
                <Text style={styles.duzenleBtnText}>✏️ Düzenle</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.linkBtn} onPress={() => setYeniIlanlarAcik(true)}>
                <Text style={styles.linkBtnText}>🆕</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.linkBtn} onPress={handleLinkModalAc}>
                <Text style={styles.linkBtnText}>🔗</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.silBtn} onPress={handleSil}>
                <Text style={styles.silBtnText}>🗑️</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets={true}>

          {/* Avatar + İletişim */}
          <View style={styles.profilBox}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.profilAd}>{ad} {soyad}</Text>
              {telefonRaw ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <TouchableOpacity onPress={() => Linking.openURL(`tel:${telefonRaw}`)}>
                    <Text style={styles.profilTelefon}>📞 {telefonRaw}</Text>
                  </TouchableOpacity>
                  {(() => {
                    const wa = telefonRaw.replace(/\D/g, '').replace(/^0/, '');
                    if (!wa) return null;
                    return (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(`whatsapp://send?phone=${wa}`).catch(() => Linking.openURL(`https://wa.me/${wa}`))}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#25D366', borderRadius: Radius.full, paddingHorizontal: 10, paddingVertical: 4 }}>
                        <Text style={{ fontSize: 12 }}>💬</Text>
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>WhatsApp</Text>
                      </TouchableOpacity>
                    );
                  })()}
                </View>
              ) : null}
            </View>

            <View style={{ alignItems: 'flex-end', gap: 6 }}>
              <View style={[styles.durumBadge, {
                backgroundColor: durum === 'Aktif' ? 'rgba(34,197,94,0.18)' : durum === 'Beklemede' ? 'rgba(234,179,8,0.15)' : durum === 'Tamamlandı' ? 'rgba(59,130,246,0.18)' : 'rgba(239,68,68,0.15)'
              }]}>
                <Text style={[styles.durumBadgeText, {
                  color: durum === 'Aktif' ? '#166534' : durum === 'Beklemede' ? '#854d0e' : durum === 'Tamamlandı' ? '#93c5fd' : '#fca5a5'
                }]}>{durum}</Text>
              </View>
              {etiket ? <View style={styles.etiketBadge}><Text style={styles.etiketBadgeText}>#{etiket}</Text></View> : null}
              {musteriTipi && musteriTipi !== 'Bireysel' ? <View style={{ backgroundColor: Colors.surfaceContainerHigh, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}><Text style={{ fontSize: 11, fontWeight: '700', color: Colors.onSurface }}>{musteriTipi}</Text></View> : null}
            </View>
          </View>

          {!duzenle && <ReklamKutu musteriId={id as string} yenile={musteri} />}

          {duzenle ? (
            <>
              <View style={styles.satir}>
                <View style={{ flex: 1 }}>
                  <Field label="Ad *" value={ad} onChangeText={setAd} placeholder="Ahmet" />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Soyad" value={soyad} onChangeText={setSoyad} placeholder="Yılmaz" />
                </View>
                <View style={[styles.inputContainer, { width: 80 }]}>
                  <Text style={styles.label}>Etiket</Text>
                  <View style={[styles.etiketInputRow, etiketCakisma && { borderWidth: 1, borderColor: Colors.primary }]}>
                    <Text style={styles.etiketHash}>#</Text>
                    <TextInput
                      style={styles.etiketInput}
                      placeholder="12"
                      placeholderTextColor={Colors.outlineVariant}
                      value={etiket}
                      onChangeText={v => setEtiket(v.replace(/[#\s]/g, ''))}
                      autoCapitalize="none"
                      returnKeyType="done"
                      keyboardType="number-pad"
                    />
                  </View>
                </View>
              </View>
              {etiketCakisma && (
                <Text style={{ marginTop: -6, marginBottom: 8, fontSize: 12, color: Colors.primary, fontWeight: '600' }}>
                  ⚠ Bu etiket başka müşteride var
                </Text>
              )}
              <View style={styles.inputContainer}>
                <Text style={styles.label}>Telefon</Text>
                <TelefonInput kod={telKod} numara={telNumara}
                  onChange={(k, n) => { setTelKod(k); setTelNumara(n); }} />
              </View>

              {/* Ek Kişiler */}
              <View style={styles.inputContainer}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={styles.label}>Ek Kişiler {ekKisiler.length > 0 ? `(${ekKisiler.length})` : ''}</Text>
                  <TouchableOpacity onPress={() => setEkKisiler(p => [...p, { ad: '', kod: varsayilanKod, numara: '', tip: 'Eş' }])}
                    style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full, backgroundColor: Colors.primaryFixed }}>
                    <Text style={{ fontSize: 12, color: Colors.primary, fontWeight: '700' }}>+ Kişi Ekle</Text>
                  </TouchableOpacity>
                </View>
                {ekKisiler.length === 0 ? (
                  <Text style={{ fontSize: 12, color: Colors.outline, marginTop: 4 }}>Eş, oğul, anne gibi başka iletişim kişilerini ekleyebilirsiniz.</Text>
                ) : (
                  <View style={{ gap: 8, marginTop: 6 }}>
                    {ekKisiler.map((k, idx) => (
                      <View key={idx} style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, padding: 10, gap: 8 }}>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TextInput style={[styles.input, { flex: 1, backgroundColor: Colors.surfaceContainerLow }]} placeholder="Ad Soyad" placeholderTextColor={Colors.outlineVariant}
                            value={k.ad} onChangeText={v => setEkKisiler(p => p.map((x, i) => i === idx ? { ...x, ad: v } : x))} />
                          <TouchableOpacity onPress={() => setEkKisiler(p => p.filter((_, i) => i !== idx))}
                            style={{ width: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryFixed, borderRadius: Radius.lg }}>
                            <Text style={{ fontSize: 18, color: Colors.primary, fontWeight: '700' }}>×</Text>
                          </TouchableOpacity>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <TelefonInput kod={k.kod} numara={k.numara}
                              onChange={(kk, nn) => setEkKisiler(p => p.map((x, i) => i === idx ? { ...x, kod: kk, numara: nn } : x))} />
                          </View>
                          <TouchableOpacity onPress={() => setTipModal(idx)}
                            style={[styles.input, { width: 110, backgroundColor: Colors.surfaceContainerLow, justifyContent: 'center' }]}>
                            <Text style={{ fontSize: 14, color: Colors.onSurface }}>{k.tip} ▾</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>

              {/* İstekler */}
              <View style={styles.inputContainer}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={styles.label}>İstekler {istekler.length > 1 ? `(${istekler.length})` : ''}</Text>
                  <TouchableOpacity onPress={() => setIstekler(p => [...p, { satilikKiralik: '', tipler: [], tipler_haric: [], butceMin: '', butceMax: '', konumlar: [], minOda: '', binaYaslari: [], binaYaslari_haric: [], ozelIstekler: [], ozelIstekler_haric: [] }])}
                    style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full, backgroundColor: Colors.primaryFixed }}>
                    <Text style={{ fontSize: 12, color: Colors.primary, fontWeight: '700' }}>+ İstek Ekle</Text>
                  </TouchableOpacity>
                </View>
                {istekler.map((istek, idx) => (
                  <View key={istek.id ?? idx} style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, padding: 12, gap: 10, marginTop: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant }}>İstek {idx + 1}</Text>
                      {istekler.length > 1 && (
                        <TouchableOpacity onPress={() => setIstekler(p => p.filter((_, i) => i !== idx))}>
                          <Text style={{ fontSize: 14, color: Colors.primary, fontWeight: '700' }}>× Kaldır</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <View style={styles.chipRow}>
                      {(['Satılık', 'Kiralık'] as const).map(s => {
                        const sec = istek.satilikKiralik === s;
                        return (
                          <TouchableOpacity key={s} style={[styles.chip, sec && styles.chipActive]}
                            onPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, satilikKiralik: x.satilikKiralik === s ? '' : s } : x))}>
                            <Text style={[styles.chipText, sec && styles.chipTextActive]}>{s}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <View style={styles.chipRow}>
                      {EMLAK_TIPLERI.map(t => {
                        const secili = istek.tipler.includes(t);
                        const haric = istek.tipler_haric.includes(t);
                        return (
                          <TouchableOpacity key={t}
                            style={[styles.chip, secili && styles.chipActive, haric && styles.chipHaric]}
                            onPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, tipler: secili ? x.tipler.filter(tt => tt !== t) : [...x.tipler, t], tipler_haric: x.tipler_haric.filter(tt => tt !== t) } : x))}
                            onLongPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, tipler: x.tipler.filter(tt => tt !== t), tipler_haric: haric ? x.tipler_haric.filter(tt => tt !== t) : [...x.tipler_haric, t] } : x))}
                            delayLongPress={500}>
                            <Text style={[styles.chipText, secili && styles.chipTextActive, haric && styles.chipHaricText]}>{t}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput style={[styles.input, { flex: 1, backgroundColor: Colors.surfaceContainerLow }]} placeholder="Min ₺" placeholderTextColor={Colors.outlineVariant} keyboardType="numeric"
                        value={istek.butceMin} onChangeText={v => setIstekler(p => p.map((x, i) => i === idx ? { ...x, butceMin: formatButce(v) } : x))} />
                      <TextInput style={[styles.input, { flex: 1, backgroundColor: Colors.surfaceContainerLow }]} placeholder="Max ₺" placeholderTextColor={Colors.outlineVariant} keyboardType="numeric"
                        value={istek.butceMax} onChangeText={v => setIstekler(p => p.map((x, i) => i === idx ? { ...x, butceMax: formatButce(v) } : x))} />
                    </View>
                    <TouchableOpacity style={[styles.konumBox, istek.konumlar.length > 0 && styles.konumBoxAktif]}
                      onPress={() => { setActiveIstekIdx(idx); setKonumSearch(''); setFilterPage('il'); }}>
                      <Text style={[styles.konumBoxText, istek.konumlar.length > 0 && styles.konumBoxTextAktif]} numberOfLines={1}>
                        {istek.konumlar.length > 0 ? `${istek.konumlar.length} konum seçildi` : 'Konum Seç'}
                      </Text>
                      <Text style={styles.konumBoxChevron}>▾</Text>
                    </TouchableOpacity>
                    {/* Min Oda */}
                    <View style={styles.inputContainer}>
                      <Text style={styles.label}>Min Oda</Text>
                      <View style={styles.chipRow}>
                        {ODALAR.map(o => {
                          const secili = istek.minOda === o;
                          return (
                            <TouchableOpacity key={o} style={[styles.chip, secili && styles.chipActive]}
                              onPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, minOda: x.minOda === o ? '' : o } : x))}>
                              <Text style={[styles.chipText, secili && styles.chipTextActive]}>{o}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                    {/* Bina Yaşı */}
                    <View style={styles.inputContainer}>
                      <Text style={styles.label}>Bina Yaşı</Text>
                      <View style={styles.chipRow}>
                        {BINA_YASLARI.map(y => {
                          const secili = istek.binaYaslari.includes(y);
                          const haric = istek.binaYaslari_haric.includes(y);
                          return (
                            <TouchableOpacity key={y}
                              style={[styles.chip, secili && styles.chipActive, haric && styles.chipHaric]}
                              onPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, binaYaslari: secili ? x.binaYaslari.filter(b => b !== y) : [...x.binaYaslari, y], binaYaslari_haric: x.binaYaslari_haric.filter(b => b !== y) } : x))}
                              onLongPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, binaYaslari: x.binaYaslari.filter(b => b !== y), binaYaslari_haric: haric ? x.binaYaslari_haric.filter(b => b !== y) : [...x.binaYaslari_haric, y] } : x))}
                              delayLongPress={500}>
                              <Text style={[styles.chipText, secili && styles.chipTextActive, haric && styles.chipHaricText]}>{y}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                    {/* Özel İstekler */}
                    {tumOzellikler.length > 0 && (
                      <View style={styles.inputContainer}>
                        <Text style={styles.label}>Özel İstekler</Text>
                        <View style={styles.chipRow}>
                          {tumOzellikler.map(oz => {
                            const secili = istek.ozelIstekler.includes(oz.id);
                            const haric = istek.ozelIstekler_haric.includes(oz.id);
                            return (
                              <TouchableOpacity key={oz.id}
                                style={[styles.chip, secili && styles.chipActive, haric && styles.chipHaric]}
                                onPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, ozelIstekler: secili ? x.ozelIstekler.filter(id => id !== oz.id) : [...x.ozelIstekler, oz.id], ozelIstekler_haric: x.ozelIstekler_haric.filter(id => id !== oz.id) } : x))}
                                onLongPress={() => setIstekler(p => p.map((x, i) => i === idx ? { ...x, ozelIstekler: x.ozelIstekler.filter(id => id !== oz.id), ozelIstekler_haric: haric ? x.ozelIstekler_haric.filter(id => id !== oz.id) : [...x.ozelIstekler_haric, oz.id] } : x))}
                                delayLongPress={500}>
                                <Text style={[styles.chipText, secili && styles.chipTextActive, haric && styles.chipHaricText]}>{oz.ad}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    )}
                  </View>
                ))}
                {istekler.length === 0 && (
                  <TouchableOpacity onPress={() => setIstekler([{ satilikKiralik: '', tipler: [], tipler_haric: [], butceMin: '', butceMax: '', konumlar: [], minOda: '', binaYaslari: [], binaYaslari_haric: [], ozelIstekler: [], ozelIstekler_haric: [] }])}
                    style={{ padding: 12, borderRadius: Radius.lg, backgroundColor: Colors.surfaceContainerLow, alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>+ İlk isteği ekle</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.inputContainer}>
                <Text style={styles.label}>Takip Tarihi</Text>
                <TouchableOpacity onPress={() => setShowTakipPicker(true)} style={styles.dateBtn}>
                  <Text style={[styles.dateBtnText, !takipTarihi && { color: Colors.onSurfaceVariant }]}>
                    📅 {takipTarihi || 'Tarih seç'}
                  </Text>
                  {takipTarihi ? (
                    <TouchableOpacity onPress={() => setTakipTarihi('')} hitSlop={10}>
                      <Text style={{ fontSize: 16, color: Colors.onSurfaceVariant }}>✕</Text>
                    </TouchableOpacity>
                  ) : null}
                </TouchableOpacity>
                {showTakipPicker && (
                  <DateTimePicker
                    value={takipTarihi ? (() => { const [d,m,y] = takipTarihi.split('.'); return new Date(+y, +m-1, +d); })() : new Date()}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
                    locale="tr-TR"
                    onChange={(_, sel) => {
                      setShowTakipPicker(Platform.OS === 'ios');
                      if (sel) {
                        const pad = (n: number) => String(n).padStart(2, '0');
                        setTakipTarihi(`${pad(sel.getDate())}.${pad(sel.getMonth()+1)}.${sel.getFullYear()}`);
                      }
                    }}
                  />
                )}
                {Platform.OS === 'ios' && showTakipPicker && (
                  <TouchableOpacity onPress={() => setShowTakipPicker(false)} style={[styles.notKaydetBtn, { marginTop: 8, alignSelf: 'flex-start' }]}>
                    <Text style={styles.notKaydetBtnText}>Tamam</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Notlar (edit modunda da göster) */}
              <View style={styles.notlarBox}>
                <View style={styles.notlarHeader}>
                  <Text style={styles.notlarBaslik}>📝 Notlar {notlar.length > 0 ? `(${notlar.length})` : ''}</Text>
                  {!notEkle && (
                    <TouchableOpacity onPress={notEkleAc} style={styles.notEkleBtn}>
                      <Text style={styles.notEkleBtnText}>+ Not Ekle</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {notEkle && (
                  <View style={styles.notForm}>
                    <TextInput
                      style={[styles.notInput, { minHeight: 140 }]}
                      placeholder="Not içeriği..."
                      placeholderTextColor={Colors.outlineVariant}
                      value={notIcerik}
                      onChangeText={setNotIcerik}
                      multiline
                      textAlignVertical="top"
                    />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                      <TouchableOpacity onPress={() => setShowPicker('date')} style={[styles.notInput, { flex: 1, minWidth: 160, justifyContent: 'center' }]}>
                        <Text style={{ fontSize: 13, color: Colors.onSurface }}>📅 {notTarihGoster(notTarih.toISOString())}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={handleNotKaydet} style={[styles.notKaydetBtn, (!notIcerik.trim() || notSaving) && { opacity: 0.5 }]} disabled={!notIcerik.trim() || notSaving}>
                        <Text style={styles.notKaydetBtnText}>{notEditId ? 'Güncelle' : 'Kaydet'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => { setNotEkle(false); setNotEditId(null); setNotIcerik(''); }} style={styles.notIptalBtn}>
                        <Text style={styles.notIptalBtnText}>İptal</Text>
                      </TouchableOpacity>
                    </View>
                    {showPicker && (
                      <DateTimePicker
                        value={notTarih}
                        mode={showPicker}
                        is24Hour
                        locale="tr-TR"
                        display={Platform.OS === 'ios' ? (showPicker === 'date' ? 'inline' : 'spinner') : showPicker === 'date' ? 'calendar' : 'default'}
                        onChange={(_, sel) => {
                          if (Platform.OS === 'android') {
                            if (showPicker === 'date') {
                              if (sel) {
                                const merged = new Date(notTarih);
                                merged.setFullYear(sel.getFullYear(), sel.getMonth(), sel.getDate());
                                setNotTarih(merged);
                                setShowPicker('time');
                              } else { setShowPicker(null); }
                            } else {
                              if (sel) {
                                const merged = new Date(notTarih);
                                merged.setHours(sel.getHours(), sel.getMinutes());
                                setNotTarih(merged);
                              }
                              setShowPicker(null);
                            }
                          } else if (sel) {
                            setNotTarih(sel);
                          }
                        }}
                      />
                    )}
                    {Platform.OS === 'ios' && showPicker && (
                      <TouchableOpacity onPress={() => setShowPicker(showPicker === 'date' ? 'time' : null)} style={[styles.notKaydetBtn, { marginTop: 8 }]}>
                        <Text style={styles.notKaydetBtnText}>{showPicker === 'date' ? 'Saat Seç' : 'Tamam'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {notlar.length === 0 && !notEkle ? (
                  <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontStyle: 'italic' }}>Henüz not yok.</Text>
                ) : (
                  notlar.map(n => (
                    <View key={n.id} style={styles.notSatir}>
                      <View style={styles.notSatirHeader}>
                        <Text style={styles.notTarih}>{notTarihGoster(n.tarih)}</Text>
                        <TouchableOpacity onPress={() => Alert.alert('Not', '', [
                          { text: 'Düzenle', onPress: () => notDuzenleAc(n) },
                          { text: 'Sil', style: 'destructive', onPress: () => handleNotSil(n.id) },
                          { text: 'İptal', style: 'cancel' },
                        ])} style={styles.notIcon}>
                          <Text style={{ fontSize: 18, color: '#fcd34d', fontWeight: '700' }}>⋯</Text>
                        </TouchableOpacity>
                      </View>
                      <NotIcerik icerik={n.icerik} />
                    </View>
                  ))
                )}
              </View>

              {/* Görevler (edit modunda da göster) */}
              <GorevlerBox
                gorevler={gorevler}
                gorevEkle={gorevEkle}
                gorevBaslik={gorevBaslik}
                gorevAciklama={gorevAciklama}
                gorevHedefTarih={gorevHedefTarih}
                gorevHedefSaat={gorevHedefSaat}
                gorevEditId={gorevEditId}
                showGorevPicker={showGorevPicker}
                showGorevSaatPicker={showGorevSaatPicker}
                setGorevBaslik={setGorevBaslik}
                setGorevAciklama={setGorevAciklama}
                setGorevHedefTarih={setGorevHedefTarih}
                setGorevHedefSaat={setGorevHedefSaat}
                setShowGorevPicker={setShowGorevPicker}
                setShowGorevSaatPicker={setShowGorevSaatPicker}
                onEkleAc={gorevEkleAc}
                onKaydet={handleGorevKaydet}
                onIptal={() => { setGorevEkle(false); setGorevEditId(null); setGorevBaslik(''); setGorevAciklama(''); setGorevHedefTarih(null); setGorevHedefSaat(null); }}
                onTamamla={handleGorevTamamla}
                onDuzenle={gorevDuzenleAc}
                onSil={handleGorevSil}
              />

              <View style={styles.inputContainer}>
                <Text style={styles.label}>Durum</Text>
                <View style={styles.durumRow}>
                  {durumlar.map(d => (
                    <TouchableOpacity
                      key={d}
                      style={[styles.durumBtn, durum === d && styles.durumBtnAktif]}
                      onPress={() => setDurum(d)}
                    >
                      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.durumBtnText, durum === d && styles.durumBtnTextAktif]}>{d}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.inputContainer}>
                <Text style={styles.label}>Müşteri Tipi</Text>
                <View style={styles.durumRow}>
                  {musteriTipleri.map(t => (
                    <TouchableOpacity
                      key={t}
                      style={[styles.durumBtn, musteriTipi === t && styles.durumBtnAktif]}
                      onPress={() => setMusteriTipi(t)}
                    >
                      <Text style={[styles.durumBtnText, musteriTipi === t && styles.durumBtnTextAktif]}>{t}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.inputContainer}>
                <Text style={styles.label}>Nereden geldi</Text>
                <KaynakSecici value={kaynak} onChange={setKaynak} />
              </View>
            </>
          ) : (
            <>
                {/* Ek Kişiler */}
                {ekKisiler.length > 0 && (
                  <View style={[styles.infoBox, { marginBottom: Spacing.sm }]}>
                    <Text style={[styles.sectionTitle, { marginBottom: 8 }]}>Ek Kişiler</Text>
                    {ekKisiler.map((k, i) => (
                      <View key={k.id ?? i} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: i < ekKisiler.length - 1 ? 1 : 0, borderBottomColor: Colors.surfaceContainerLow }}>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{k.ad}</Text>
                            {k.tip ? (
                              <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4, backgroundColor: Colors.primaryFixed }}>
                                <Text style={{ fontSize: 10, fontWeight: '700', color: Colors.primary }}>{k.tip}</Text>
                              </View>
                            ) : null}
                          </View>
                          {k.numara ? (
                            <TouchableOpacity onPress={() => Linking.openURL(`tel:${birlestirTelefon(k.kod, k.numara) ?? ''}`)}>
                              <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, marginTop: 2 }}>📞 {birlestirTelefon(k.kod, k.numara)}</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      </View>
                    ))}
                  </View>
                )}

                {/* İstekler */}
                {istekler.length > 0 && (
                  <View style={[styles.infoBox, { gap: 10 }]}>
                    <Text style={[styles.sectionTitle, { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md }]}>İstekler</Text>
                    {istekler.map((istek, idx) => (
                      <View key={istek.id ?? idx} style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, padding: 12, gap: 6 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: Colors.onSurfaceVariant }}>İstek {idx + 1}</Text>
                        {(istek.butceMin || istek.butceMax) ? (
                          <Text style={{ fontSize: 13, color: Colors.onSurface }}>💰 ₺{istek.butceMin || '?'} – ₺{istek.butceMax || '?'}</Text>
                        ) : null}
                        {istek.tipler.length > 0 ? (
                          <Text style={{ fontSize: 13, color: Colors.onSurface }}>🏠 {istek.tipler.join(', ')}</Text>
                        ) : null}
                        {istek.konumlar.map((k, i) => (
                          <Text key={i} style={{ fontSize: 13, color: Colors.onSurface }}>📍 {k}</Text>
                        ))}
                        {istek.minOda ? <Text style={{ fontSize: 13, color: Colors.onSurface }}>🛏 Min {istek.minOda}</Text> : null}
                        {istek.binaYaslari.length > 0 ? <Text style={{ fontSize: 13, color: Colors.onSurface }}>🏗 Bina: {istek.binaYaslari.join(', ')}</Text> : null}
                      </View>
                    ))}
                    {minOda ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Min. Oda</Text>
                        <Text style={styles.infoDeger}>{minOda}</Text>
                      </View>
                    ) : null}
                    {binaYaslari.length > 0 ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Bina Yaşı</Text>
                        <Text style={[styles.infoDeger, { flex: 1, textAlign: 'right' }]}>{binaYaslari.join(', ')}</Text>
                      </View>
                    ) : null}
                    {ozellikAdlari.length > 0 ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Özel İstekler</Text>
                        <Text style={[styles.infoDeger, { flex: 1, textAlign: 'right' }]}>{ozellikAdlari.join(', ')}</Text>
                      </View>
                    ) : null}
                    {takipTarihi ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Takip Tarihi</Text>
                        <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} onPress={() => setShowInlineTakipPicker(true)}>
                          <Text style={[styles.infoDeger, { color: Colors.primary }]}>📅 {takipTarihi}</Text>
                          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>✏️</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                )}
                {istekler.length === 0 && (minOda || binaYaslari.length > 0 || ozellikAdlari.length > 0 || takipTarihi) && (
                  <View style={styles.infoBox}>
                    {minOda ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Min. Oda</Text>
                        <Text style={styles.infoDeger}>{minOda}</Text>
                      </View>
                    ) : null}
                    {binaYaslari.length > 0 ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Bina Yaşı</Text>
                        <Text style={[styles.infoDeger, { flex: 1, textAlign: 'right' }]}>{binaYaslari.join(', ')}</Text>
                      </View>
                    ) : null}
                    {ozellikAdlari.length > 0 ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Özel İstekler</Text>
                        <Text style={[styles.infoDeger, { flex: 1, textAlign: 'right' }]}>{ozellikAdlari.join(', ')}</Text>
                      </View>
                    ) : null}
                    {takipTarihi ? (
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Takip Tarihi</Text>
                        <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} onPress={() => setShowInlineTakipPicker(true)}>
                          <Text style={[styles.infoDeger, { color: Colors.primary }]}>📅 {takipTarihi}</Text>
                          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>✏️</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                )}
                {showInlineTakipPicker && (
                  <DateTimePicker
                    value={takipTarihi ? (() => { const [d,m,y] = takipTarihi.split('.'); return new Date(+y, +m-1, +d); })() : new Date()}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
                    locale="tr-TR"
                    onChange={(_, sel) => {
                      setShowInlineTakipPicker(false);
                      if (sel) {
                        const pad = (n: number) => String(n).padStart(2, '0');
                        const yeni = `${pad(sel.getDate())}.${pad(sel.getMonth()+1)}.${sel.getFullYear()}`;
                        setTakipTarihi(yeni);
                        supabase.from('musteriler').update({ takip_tarihi: isoFormat(yeni) }).eq('id', id).then(() => { yerelBildirimleriYenile(); });
                      }
                    }}
                  />
                )}

                  {/* Notlar */}
                  <View style={styles.notlarBox}>
                    <View style={styles.notlarHeader}>
                      <Text style={styles.notlarBaslik}>📝 Notlar {notlar.length > 0 ? `(${notlar.length})` : ''}</Text>
                      {!notEkle && (
                        <TouchableOpacity onPress={notEkleAc} style={styles.notEkleBtn}>
                          <Text style={styles.notEkleBtnText}>+ Not Ekle</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    {notEkle && (
                      <View style={styles.notForm}>
                        <TextInput
                          style={[styles.notInput, { minHeight: 140 }]}
                          placeholder="Not içeriği..."
                          placeholderTextColor={Colors.outlineVariant}
                          value={notIcerik}
                          onChangeText={setNotIcerik}
                          multiline
                          textAlignVertical="top"
                        />
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                          <TouchableOpacity onPress={() => setShowPicker('date')} style={[styles.notInput, { flex: 1, minWidth: 160, justifyContent: 'center' }]}>
                            <Text style={{ fontSize: 13, color: Colors.onSurface }}>📅 {notTarihGoster(notTarih.toISOString())}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={handleNotKaydet} style={[styles.notKaydetBtn, (!notIcerik.trim() || notSaving) && { opacity: 0.5 }]} disabled={!notIcerik.trim() || notSaving}>
                            <Text style={styles.notKaydetBtnText}>{notEditId ? 'Güncelle' : 'Kaydet'}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => { setNotEkle(false); setNotEditId(null); setNotIcerik(''); }} style={styles.notIptalBtn}>
                            <Text style={styles.notIptalBtnText}>İptal</Text>
                          </TouchableOpacity>
                        </View>
                        {showPicker && (
                          <DateTimePicker
                            value={notTarih}
                            mode={showPicker}
                            is24Hour
                            locale="tr-TR"
                            display={Platform.OS === 'ios' ? (showPicker === 'date' ? 'inline' : 'spinner') : showPicker === 'date' ? 'calendar' : 'default'}
                            onChange={(_, sel) => {
                              if (Platform.OS === 'android') {
                                if (showPicker === 'date') {
                                  if (sel) {
                                    const merged = new Date(notTarih);
                                    merged.setFullYear(sel.getFullYear(), sel.getMonth(), sel.getDate());
                                    setNotTarih(merged);
                                    setShowPicker('time');
                                  } else { setShowPicker(null); }
                                } else {
                                  if (sel) {
                                    const merged = new Date(notTarih);
                                    merged.setHours(sel.getHours(), sel.getMinutes());
                                    setNotTarih(merged);
                                  }
                                  setShowPicker(null);
                                }
                              } else if (sel) {
                                setNotTarih(sel);
                              }
                            }}
                          />
                        )}
                        {Platform.OS === 'ios' && showPicker && (
                          <TouchableOpacity onPress={() => setShowPicker(showPicker === 'date' ? 'time' : null)} style={[styles.notKaydetBtn, { marginTop: 8 }]}>
                            <Text style={styles.notKaydetBtnText}>{showPicker === 'date' ? 'Saat Seç' : 'Tamam'}</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    )}
                    {notlar.length === 0 && !notEkle ? (
                      <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontStyle: 'italic' }}>Henüz not yok.</Text>
                    ) : (
                      notlar.map(n => (
                        <View key={n.id} style={styles.notSatir}>
                          <View style={styles.notSatirHeader}>
                            <Text style={styles.notTarih}>{notTarihGoster(n.tarih)}</Text>
                            <TouchableOpacity onPress={() => Alert.alert('Not', '', [
                              { text: 'Düzenle', onPress: () => notDuzenleAc(n) },
                              { text: 'Sil', style: 'destructive', onPress: () => handleNotSil(n.id) },
                              { text: 'İptal', style: 'cancel' },
                            ])} style={styles.notIcon}>
                              <Text style={{ fontSize: 18, color: '#fcd34d', fontWeight: '700' }}>⋯</Text>
                            </TouchableOpacity>
                          </View>
                          <NotIcerik icerik={n.icerik} />
                        </View>
                      ))
                    )}
                  </View>

                  {/* Görevler */}
                  <GorevlerBox
                    gorevler={gorevler}
                    gorevEkle={gorevEkle}
                    gorevBaslik={gorevBaslik}
                    gorevAciklama={gorevAciklama}
                    gorevHedefTarih={gorevHedefTarih}
                    gorevHedefSaat={gorevHedefSaat}
                    gorevEditId={gorevEditId}
                    showGorevPicker={showGorevPicker}
                    showGorevSaatPicker={showGorevSaatPicker}
                    setGorevBaslik={setGorevBaslik}
                    setGorevAciklama={setGorevAciklama}
                    setGorevHedefTarih={setGorevHedefTarih}
                    setGorevHedefSaat={setGorevHedefSaat}
                    setShowGorevPicker={setShowGorevPicker}
                    setShowGorevSaatPicker={setShowGorevSaatPicker}
                    onEkleAc={gorevEkleAc}
                    onKaydet={handleGorevKaydet}
                    onIptal={() => { setGorevEkle(false); setGorevEditId(null); setGorevBaslik(''); setGorevAciklama(''); setGorevHedefTarih(null); setGorevHedefSaat(null); }}
                    onTamamla={handleGorevTamamla}
                    onDuzenle={gorevDuzenleAc}
                    onSil={handleGorevSil}
                  />

                  {/* Paylaşımlar (lazy, collapsible) */}
                  <PaylasimBox
                    acik={paylasimAcik}
                    setAcik={setPaylasimAcik}
                    yukleniyor={paylasimYukleniyor}
                    aktifToken={aktifToken}
                    paylasimGecmisi={paylasimGecmisi}
                    ekIlanlar={ekIlanlar}
                    ziyaretler={ziyaretler}
                    kartGorunum={kartGorunum}
                    kartLog={kartLog}
                    dolmusAcilis={dolmusAcilis}
                    oturumlari={oturumlari}
                    timelinePeriod={timelinePeriod}
                    setTimelinePeriod={setTimelinePeriod}
                    isGenel={isGenel}
                    paylasilanLinkler={paylasilanLinkler}
                    acikLinkler={acikLinkler}
                    setAcikLinkler={setAcikLinkler}
                    musteriTel={musteri?.telefon ?? null}
                    onLinkUzat={tokenUzatAc}
                    onLinkIptal={linkIptal}
                    onPaylasimSil={paylasimSil}
                    onPaketSil={paketSil}
                    onUzatAc={() => tokenUzatAc()}
                    onDoldur={tokenDoldur}
                    onLinkOlustur={handleLinkModalAc}
                  />

                  {/* İlan Eşleşmeleri (lazy) */}
                  {!eslesenYuklendi ? (
                    <TouchableOpacity
                      style={styles.eslesGosterBtn}
                      onPress={fetchEslesenIlanlar}
                      disabled={eslesenYukleniyor}
                    >
                      {eslesenYukleniyor ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={styles.eslesGosterText}>İlan Eşleşmelerini Göster</Text>
                      )}
                    </TouchableOpacity>
                  ) : (
                    <>
                  {/* Sıralama */}
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: Spacing.sm, marginBottom: 4 }}>
                    {(['tarih', 'fiyat_artan', 'fiyat_azalan'] as const).map(s => (
                      <TouchableOpacity key={s} onPress={() => setEslesSort(s)} style={{
                        paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999,
                        borderWidth: 1.5,
                        borderColor: eslesSort === s ? '#E53935' : Colors.outlineVariant,
                        backgroundColor: eslesSort === s ? 'rgba(229,57,53,0.18)' : Colors.surfaceContainerLow,
                      }}>
                        <Text style={{ fontSize: 11, fontWeight: '600', color: eslesSort === s ? '#E53935' : Colors.onSurfaceVariant }}>
                          {s === 'tarih' ? 'Tarih' : s === 'fiyat_artan' ? 'Fiyat ↑' : 'Fiyat ↓'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Elle Eşleştirilenler */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.sm }}>
                    <Text style={styles.sectionTitle}>Elle Eşleştirilenler</Text>
                    <TouchableOpacity style={styles.eslesBtn} onPress={handleIlanModalAc}>
                      <Text style={styles.eslesBtnText}>+ İlan Eşleştir</Text>
                    </TouchableOpacity>
                  </View>
                  {elleEslesen.length === 0 ? (
                    <View style={styles.emptyBox}>
                      <Text style={styles.emptyText}>Elle eşleştirilmiş ilan yok</Text>
                </View>
              ) : (
                (eslesSort === 'fiyat_artan'
                  ? [...elleEslesen].sort((a, b) => Number(a.ilan?.fiyat ?? 0) - Number(b.ilan?.fiyat ?? 0))
                  : eslesSort === 'fiyat_azalan'
                  ? [...elleEslesen].sort((a, b) => Number(b.ilan?.fiyat ?? 0) - Number(a.ilan?.fiyat ?? 0))
                  : elleEslesen
                ).map(({ id: eslesmeId, ilan }) => ilan ? (
                  <View key={eslesmeId} style={styles.ilanKartWrap}>
                    <TouchableOpacity style={[styles.ilanKart, { flex: 1 }]} onPress={() => router.push(`/ilan/${ilan.id}` as any)}>
                      {ilan.fotograflar?.[0] ? (
                        <R2Image source={ilan.fotograflar[0]} style={styles.ilanFoto} resizeMode="cover" size="sm" />
                      ) : (
                        <View style={styles.ilanFotoPlaceholder}>
                          <Text style={{ fontSize: 20 }}>🏠</Text>
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={styles.ilanBaslik} numberOfLines={1}>{ilan.baslik}</Text>
                          <View style={styles.elleBadge}><Text style={styles.elleBadgeText}>Elle</Text></View>
                        </View>
                        <Text style={styles.ilanKonum}>📍 {ilan.konum}{ilan.ilce ? `, ${ilan.ilce}` : ''}</Text>
                      </View>
                      <Text style={styles.ilanFiyat}>₺{ilan.fiyat?.toLocaleString('tr-TR')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.iptalBtn} onPress={() => handleEslesIptal(eslesmeId)}>
                      <Text style={styles.iptalBtnText}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ) : null)
              )}

              {/* Otomatik Eşleşenler */}
              <Text style={[styles.sectionTitle, { marginTop: 12 }]}>Otomatik Eşleşenler</Text>
              {eslesen.filter(ilan => !elleEslesen.some(e => e.ilan?.id === ilan.id)).length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>Bütçeye uygun ilan bulunamadı</Text>
                </View>
              ) : (
                (eslesSort === 'fiyat_artan'
                  ? [...eslesen].sort((a, b) => Number(a.fiyat) - Number(b.fiyat))
                  : eslesSort === 'fiyat_azalan'
                  ? [...eslesen].sort((a, b) => Number(b.fiyat) - Number(a.fiyat))
                  : eslesen
                )
                  .filter(ilan => !elleEslesen.some(e => e.ilan?.id === ilan.id))
                  .map(ilan => (
                    <TouchableOpacity key={ilan.id} style={styles.ilanKart} onPress={() => router.push(`/ilan/${ilan.id}` as any)}>
                      {ilan.fotograflar?.[0] ? (
                        <R2Image source={ilan.fotograflar[0]} style={styles.ilanFoto} resizeMode="cover" size="sm" />
                      ) : (
                        <View style={styles.ilanFotoPlaceholder}>
                          <Text style={{ fontSize: 20 }}>🏠</Text>
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.ilanBaslik} numberOfLines={1}>{ilan.baslik}</Text>
                        <Text style={styles.ilanKonum}>📍 {ilan.konum}{ilan.ilce ? `, ${ilan.ilce}` : ''}</Text>
                      </View>
                      <Text style={styles.ilanFiyat}>₺{ilan.fiyat.toLocaleString('tr-TR')}</Text>
                    </TouchableOpacity>
                  ))
              )}
                    </>
                  )}
            </>
          )}

        </ScrollView>

      {/* Tip Seçim Modalı */}
      {tipModal !== null && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setTipModal(null)}>
          <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setTipModal(null)}>
            <View style={[styles.modalDimmer, { backgroundColor: 'rgba(0,0,0,0.4)' }]} />
            <View style={{ backgroundColor: Colors.surface, marginHorizontal: 32, marginTop: 'auto', marginBottom: 'auto', borderRadius: Radius.lg, paddingVertical: 8, alignSelf: 'center', minWidth: 220 }}>
              {TIP_LISTESI.map(t => (
                <TouchableOpacity key={t} onPress={() => {
                  setEkKisiler(p => p.map((x, i) => i === tipModal ? { ...x, tip: t } : x));
                  setTipModal(null);
                }} style={{ paddingVertical: 14, paddingHorizontal: 20 }}>
                  <Text style={{ fontSize: 15, color: Colors.onSurface, textAlign: 'center' }}>{t}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>
      )}

      {/* İlan Seçim Modali (çoklu) */}
      <Modal visible={ilanModal} animationType="slide" transparent onRequestClose={() => setIlanModal(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalDimmer} onPress={() => setIlanModal(false)} />
          <View style={[styles.modalPanel, { maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => setIlanModal(false)}>
                <Text style={styles.modalKapat}>✕</Text>
              </TouchableOpacity>
              <Text style={styles.modalBaslik}>İlan Seç</Text>
              <View style={{ width: 32 }} />
            </View>
            <TextInput
              style={styles.modalSearch}
              placeholder="İlan ara..."
              placeholderTextColor={Colors.outlineVariant}
              value={ilanSearch}
              onChangeText={setIlanSearch}
            />
            <FlatList
              data={tumIlanlar.filter(i =>
                i.baslik?.toLowerCase().includes(ilanSearch.toLowerCase()) ||
                i.konum?.toLowerCase().includes(ilanSearch.toLowerCase())
              )}
              keyExtractor={item => item.id}
              renderItem={({ item }) => {
                const zaten = elleEslesen.some(e => e.ilan?.id === item.id);
                const secili = pendingIlanlar.some(i => i.id === item.id);
                return (
                  <TouchableOpacity
                    style={[styles.ilanKart, { marginHorizontal: Spacing.md, marginBottom: Spacing.sm, opacity: zaten ? 0.5 : 1, backgroundColor: secili ? Colors.primaryFixed : Colors.surfaceContainerLowest }]}
                    onPress={() => !zaten && togglePendingIlan(item)}
                    disabled={zaten}
                  >
                    <View style={[styles.secimKutucuk, { borderColor: secili ? Colors.primary : Colors.outline, backgroundColor: secili ? Colors.primary : 'transparent' }]}>
                      {secili && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>✓</Text>}
                    </View>
                    {item.fotograflar?.[0] ? (
                      <R2Image source={item.fotograflar[0]} style={styles.ilanFoto} resizeMode="cover" size="sm" />
                    ) : (
                      <View style={styles.ilanFotoPlaceholder}>
                        <Text style={{ fontSize: 20 }}>🏠</Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.ilanBaslik} numberOfLines={1}>{item.baslik}</Text>
                        {zaten && <View style={styles.zatenBadge}><Text style={styles.zatenBadgeText}>Eklendi</Text></View>}
                      </View>
                      <Text style={styles.ilanKonum}>📍 {item.konum}{item.ilce ? `, ${item.ilce}` : ''}</Text>
                    </View>
                    <Text style={styles.ilanFiyat}>₺{item.fiyat?.toLocaleString('tr-TR')}</Text>
                  </TouchableOpacity>
                );
              }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingTop: Spacing.sm, paddingBottom: 80 }}
            />
            {/* Footer */}
            <View style={styles.modalFooter}>
              <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>
                {pendingIlanlar.length > 0 ? `${pendingIlanlar.length} ilan seçildi` : 'İlan seçin'}
              </Text>
              <TouchableOpacity
                style={[styles.eslesBulkBtn, { opacity: pendingIlanlar.length === 0 || eslesiyorBulk ? 0.5 : 1 }]}
                onPress={handleEslesBulk}
                disabled={pendingIlanlar.length === 0 || eslesiyorBulk}
              >
                {eslesiyorBulk
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={styles.eslesBulkBtnText}>Eşleştir{pendingIlanlar.length > 0 ? ` (${pendingIlanlar.length})` : ''}</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Konum Seçim Modali */}
      {activeIstekIdx !== null && filterPage !== 'main' && (
        <Modal visible={true} animationType="slide" transparent onRequestClose={() => { setFilterPage('main'); setActiveIstekIdx(null); setKonumSearch(''); }}>
          <KeyboardAvoidingView style={styles.modalOverlay} behavior="padding">
            <TouchableOpacity style={styles.modalDimmer} onPress={() => { setFilterPage('main'); setActiveIstekIdx(null); setKonumSearch(''); }} />
            <View style={[styles.modalPanel, { height: '88%' }]}>
              <View style={styles.modalHeader}>
                <View style={{ flexDirection: 'row', gap: 4 }}>
                  {([['il', 'İl'], ['ilce', 'İlçe'], ['mahalle', 'Mah.']] as ['il'|'ilce'|'mahalle', string][]).map(([p, label]) => {
                    const count = p === 'il' ? ilSayisi : p === 'ilce' ? ilceSayisi : mahSayisi;
                    const disabled = (p === 'ilce' && ilSayisi === 0) || (p === 'mahalle' && ilceSayisi === 0);
                    return (
                      <TouchableOpacity key={p} onPress={() => { if (!disabled) { setFilterPage(p); setKonumSearch(''); } }} disabled={disabled}
                        style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99, backgroundColor: filterPage === p ? Colors.primary : Colors.surfaceContainerHigh, opacity: disabled ? 0.4 : 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: filterPage === p ? '#fff' : Colors.onSurfaceVariant }}>
                          {label}{count > 0 ? ` (${count})` : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <TouchableOpacity onPress={() => { setFilterPage('main'); setActiveIstekIdx(null); setKonumSearch(''); }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: Colors.primary }}>Tamam</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <TextInput
                  style={styles.modalSearch}
                  placeholder="Ara..."
                  placeholderTextColor={Colors.outlineVariant}
                  value={konumSearch}
                  onChangeText={setKonumSearch}
                />
                <FlatList
                  data={filteredBoxList}
                  keyExtractor={(item, i) => `${filterPage}-${i}-${item.type === 'item' ? item.key : item.label}`}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item }) => {
                    if (item.type === 'header') {
                      return <Text style={styles.listeGrupBaslik}>{item.label}</Text>;
                    }
                    const secili =
                      item.kind === 'il' ? ilIsaretli(item.il) :
                      item.kind === 'ilce' ? ilceIsaretli(item.il, item.ilce) :
                      mahIsaretli(item.il, item.ilce, item.mah);
                    return (
                      <TouchableOpacity
                        style={[styles.modalItem, secili && { backgroundColor: Colors.primaryFixed }]}
                        onPress={() => {
                          if (item.kind === 'il') toggleIl(item.il);
                          else if (item.kind === 'ilce') toggleIlce(item.il, item.ilce);
                          else toggleMah(item.il, item.ilce, item.mah);
                        }}
                      >
                        <View style={[styles.konumCheckbox, secili && styles.konumCheckboxAktif]}>
                          {secili && <Text style={styles.konumCheckboxTick}>✓</Text>}
                        </View>
                        <Text style={[styles.modalItemText, secili && { color: Colors.primary, fontWeight: '600' }, { flex: 1 }]}>{item.label}</Text>
                      </TouchableOpacity>
                    );
                  }}
                />
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}

      <YeniIlanlarHaritaModal musteriId={id} visible={yeniIlanlarAcik} onClose={() => setYeniIlanlarAcik(false)} />

      {/* Link Paylaş Modali */}
      <Modal visible={linkModal} animationType="slide" transparent onRequestClose={() => setLinkModal(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={styles.modalDimmer} onPress={() => setLinkModal(false)} />
          <View style={[styles.modalPanel, { maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => setLinkModal(false)}>
                <Text style={styles.modalKapat}>✕</Text>
              </TouchableOpacity>
              <Text style={styles.modalBaslik}>🔗 Link Paylaş</Text>
              <View style={{ width: 32 }} />
            </View>
            {!linkUrl ? (
              <>
                <View style={{ flexDirection: 'row', gap: 8, margin: Spacing.md }}>
                  <TextInput
                    style={[styles.modalSearch, { flex: 1, margin: 0 }]}
                    placeholder="İlan ara..."
                    placeholderTextColor={Colors.outlineVariant}
                    value={linkSearch}
                    onChangeText={setLinkSearch}
                  />
                  <TextInput
                    style={[styles.modalSearch, { width: 120, margin: 0 }]}
                    placeholder="Portföy no..."
                    placeholderTextColor={Colors.outlineVariant}
                    value={linkPortfoySearch}
                    onChangeText={setLinkPortfoySearch}
                    keyboardType="numeric"
                  />
                </View>
                <FlatList
                  data={linkTumIlanlar.filter(i => {
                    const aramaOk = !linkSearch || i.baslik?.toLowerCase().includes(linkSearch.toLowerCase()) || i.konum?.toLowerCase().includes(linkSearch.toLowerCase());
                    const portfoyOk = !linkPortfoySearch || (i.portfoy_no ?? '').toLowerCase().includes(linkPortfoySearch.toLowerCase());
                    return aramaOk && portfoyOk;
                  })}
                  keyExtractor={item => item.id}
                  renderItem={({ item }) => {
                    const secili = linkSecimIds.includes(item.id);
                    return (
                      <TouchableOpacity onPress={() => toggleLinkIlan(item.id)} style={[styles.modalItem, secili && { backgroundColor: Colors.primaryFixed }]}>
                        <View style={[styles.secimKutucuk, { borderColor: secili ? Colors.primary : Colors.outline, backgroundColor: secili ? Colors.primary : Colors.surface }]}>
                          {secili && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>✓</Text>}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.modalItemBaslik} numberOfLines={1}>{item.baslik}{item.portfoy_no ? <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}> #{item.portfoy_no}</Text> : ''}</Text>
                          <Text style={styles.modalItemAlt}>₺{item.fiyat?.toLocaleString('tr-TR')} · {item.kategori}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  }}
                  ListEmptyComponent={linkYukleniyor ? <ActivityIndicator style={{ margin: 24 }} color={Colors.primary} /> : <Text style={styles.modalBosTxt}>Aktif ilan bulunamadı</Text>}
                />
                <View style={{ paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.surfaceContainerLow, backgroundColor: Colors.surface }}>
                  <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    {([1, 24, 72, 168] as const).map(s => (
                      <TouchableOpacity key={s} onPress={() => setLinkSaat(String(s))} style={[styles.saatBtn, linkSaat === String(s) && styles.saatBtnAktif]}>
                        <Text style={[styles.saatBtnText, linkSaat === String(s) && styles.saatBtnTextAktif]}>
                          {s === 1 ? '1 saat' : s === 24 ? '1 gün' : s === 72 ? '3 gün' : '7 gün'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <TextInput
                        style={{ width: 50, borderWidth: 1, borderColor: Colors.outline, borderRadius: Radius.md, paddingHorizontal: 6, paddingVertical: 4, fontSize: 12, textAlign: 'center', color: Colors.onSurface }}
                        value={linkSaat}
                        onChangeText={v => setLinkSaat(v.replace(/\D/g, ''))}
                        onBlur={() => { if (!linkSaat || linkSaat === '0') setLinkSaat('1'); }}
                        keyboardType="numeric"
                      />
                      <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }}>saat</Text>
                    </View>
                  </View>
                  {isGenel && (
                    <TextInput
                      style={{ borderWidth: 1, borderColor: Colors.outline, borderRadius: Radius.md, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: Colors.onSurface, marginBottom: 10 }}
                      value={linkEtiket}
                      onChangeText={setLinkEtiket}
                      placeholder="Etiket (kime gönderiliyor? — opsiyonel)"
                      placeholderTextColor={Colors.outline}
                    />
                  )}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{linkSecimIds.length > 0 ? `${linkSecimIds.length} ilan seçildi` : 'İlan seçin'}</Text>
                    <TouchableOpacity onPress={handleLinkOlustur} disabled={linkSecimIds.length === 0 || linkYukleniyor}
                      style={[styles.eslesBulkBtn, { opacity: linkSecimIds.length === 0 ? 0.4 : 1 }]}>
                      {linkYukleniyor ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.eslesBulkBtnText}>Link Oluştur{linkSecimIds.length > 0 ? ` (${linkSecimIds.length})` : ''}</Text>}
                    </TouchableOpacity>
                  </View>
                </View>
              </>
            ) : (
              <View style={{ padding: Spacing.xl }}>
                <Text style={{ fontSize: 14, color: Colors.primary, fontWeight: '700', marginBottom: 12 }}>✓ Link oluşturuldu</Text>
                <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.md, padding: Spacing.md, marginBottom: 16 }}>
                  <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }} selectable>{linkUrl}</Text>
                </View>
                <TouchableOpacity onPress={() => Share.share({ message: linkUrl! })} style={[styles.eslesBulkBtn, { marginBottom: 10 }]}>
                  <Text style={styles.eslesBulkBtnText}>Paylaş / Kopyala</Text>
                </TouchableOpacity>
                {(() => {
                  const cleaned = (musteri?.telefon ?? '').replace(/\D/g, '').replace(/^0/, '');
                  if (!cleaned || !linkUrl) return null;
                  return (
                    <TouchableOpacity onPress={() => Linking.openURL(`whatsapp://send?phone=${cleaned}&text=${encodeURIComponent(linkUrl)}`).catch(() => Linking.openURL(`https://wa.me/${cleaned}?text=${encodeURIComponent(linkUrl)}`))} style={{ backgroundColor: '#25D366', borderRadius: Radius.md, padding: Spacing.md, alignItems: 'center', marginBottom: 10 }}>
                      <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>WhatsApp'ta Gönder</Text>
                    </TouchableOpacity>
                  );
                })()}
                <TouchableOpacity onPress={() => { setLinkUrl(null); setLinkSecimIds([]); setLinkSaat('24'); }}
                  style={{ padding: Spacing.md, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.outline, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>Yeni Link Oluştur</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Token Süre Uzat Modal */}
      <Modal visible={tokenUzatModal} transparent animationType="fade" onRequestClose={() => setTokenUzatModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, padding: 22, width: '100%', maxWidth: 360 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: Colors.onSurface, marginBottom: 14 }}>Süreyi Uzat</Text>
            <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginBottom: 10 }}>Şu andan itibaren ne kadar süre geçerli olsun?</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              {([1, 24, 72, 168] as const).map(s => (
                <TouchableOpacity key={s} onPress={() => setTokenUzatSaat(String(s))} style={[styles.saatBtn, tokenUzatSaat === String(s) && styles.saatBtnAktif]}>
                  <Text style={[styles.saatBtnText, tokenUzatSaat === String(s) && styles.saatBtnTextAktif]}>
                    {s === 1 ? '1 saat' : s === 24 ? '1 gün' : s === 72 ? '3 gün' : '7 gün'}
                  </Text>
                </TouchableOpacity>
              ))}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <TextInput
                  style={{ width: 50, borderWidth: 1, borderColor: Colors.outline, borderRadius: Radius.md, paddingHorizontal: 6, paddingVertical: 4, fontSize: 12, textAlign: 'center', color: Colors.onSurface }}
                  value={tokenUzatSaat}
                  onChangeText={v => setTokenUzatSaat(v.replace(/\D/g, ''))}
                  onBlur={() => { if (!tokenUzatSaat || tokenUzatSaat === '0') setTokenUzatSaat('1'); }}
                  keyboardType="numeric"
                />
                <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }}>saat</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
              <TouchableOpacity onPress={() => setTokenUzatModal(false)}
                style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontWeight: '500' }}>İptal</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={tokenUzatKaydet} style={{ flex: 1, padding: 12, backgroundColor: '#2563eb', borderRadius: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, color: '#fff', fontWeight: '700' }}>Kaydet</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* AI Görev Önerisi Modal */}
      <Modal visible={!!gorevOneriModal} transparent animationType="fade" onRequestClose={() => setGorevOneriModal(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, padding: 22, width: '100%', maxWidth: 360 }}>
            <Text style={{ fontSize: 13, color: '#c4b5fd', fontWeight: '700', marginBottom: 6 }}>🤖 Görev Önerisi</Text>
            <Text style={{ fontSize: 14, fontWeight: '600', color: Colors.onSurface, marginBottom: 4 }}>{gorevOneriModal?.baslik}</Text>
            {gorevOneriModal?.tarih && (
              <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginBottom: 12 }}>📅 {new Date(gorevOneriModal.tarih).toLocaleDateString('tr-TR')}</Text>
            )}
            <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginBottom: 6 }}>Hatırlatma saati:</Text>
            {!showGorevOneriSaatPicker ? (
              <TouchableOpacity onPress={() => setShowGorevOneriSaatPicker(true)}
                style={{ padding: 10, borderWidth: 1, borderColor: '#7c3aed', borderRadius: 8, alignItems: 'center', marginBottom: 16 }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: '#c4b5fd' }}>
                  ⏰ {String(gorevOneriSaat.getHours()).padStart(2,'0')}:{String(gorevOneriSaat.getMinutes()).padStart(2,'0')}
                </Text>
              </TouchableOpacity>
            ) : (
              <DateTimePicker value={gorevOneriSaat} mode="time" is24Hour display="spinner"
                onChange={(_, d) => { setShowGorevOneriSaatPicker(false); if (d) setGorevOneriSaat(d); }} />
            )}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity onPress={() => setGorevOneriModal(null)}
                style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontWeight: '500' }}>Hayır</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={async () => {
                if (!gorevOneriModal) return;
                const { data: { user: u } } = await supabase.auth.getUser();
                let hedefTarih: string | null = null;
                if (gorevOneriModal.tarih) {
                  const dt = new Date(gorevOneriModal.tarih);
                  dt.setHours(gorevOneriSaat.getHours(), gorevOneriSaat.getMinutes(), 0, 0);
                  hedefTarih = dt.toISOString();
                }
                await supabase.from('musteri_gorevler').insert({
                  musteri_id: id, user_id: u?.id, baslik: gorevOneriModal.baslik,
                  hedef_tarih: hedefTarih, aciklama: 'Nottan önerildi',
                });
                yerelBildirimleriYenile();
                if (gorevOneriModal.rowId) await supabase.from('asistan_oneriler').delete().eq('id', gorevOneriModal.rowId);
                setGorevOneriModal(null);
                refreshGorevler();
              }} style={{ flex: 1, padding: 12, backgroundColor: '#7c3aed', borderRadius: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, color: '#fff', fontWeight: '700' }}>Evet, Ekle</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 🤖 Jarvis: bu müşteri hakkında sohbet (ortak bileşen, müşteri modu) */}
      <Modal visible={jarvisAcik} animationType="slide" presentationStyle="fullScreen" onRequestClose={jarvisKapat}>
        {jarvisAcik && (
          <JarvisSohbet musteri={{ id: musteri.id, ad: `${musteri.ad ?? ''} ${musteri.soyad ?? ''}`.trim(), etiket: musteri.etiketler ?? null }} kapat={jarvisKapat} />
        )}
      </Modal>

      <Modal visible={bildirimPopup} transparent animationType="fade" onRequestClose={() => setBildirimPopup(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', paddingHorizontal: 16 }}>
          <TouchableWithoutFeedback onPress={() => setBildirimPopup(false)}>
            <View style={StyleSheet.absoluteFill} />
          </TouchableWithoutFeedback>
          <View style={{ backgroundColor: Colors.surface, borderRadius: Radius.xl, maxHeight: '80%', overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: Colors.onSurface, flex: 1 }} numberOfLines={1}>🔔 {ad} {soyad}</Text>
              <TouchableOpacity onPress={() => setBildirimPopup(false)}>
                <Text style={{ fontSize: 18, color: Colors.onSurfaceVariant }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 12, gap: 8 }}>
              {bildirimlerOkunmamis > 0 && (
                <TouchableOpacity onPress={tumBildirimleriOkundu} style={{ alignSelf: 'flex-end' }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: Colors.onSurfaceVariant, textDecorationLine: 'underline' }}>Tümünü okundu yap</Text>
                </TouchableOpacity>
              )}
              {bildirimler.map(b => {
                const { ico, baslik, alt } = bildirimLabel(b);
                const okundu = !!b.okundu_at;
                return (
                  <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: okundu ? Colors.surfaceContainerLow : 'rgba(229,57,53,0.14)', borderRadius: Radius.lg, padding: 12 }}>
                    <Text style={{ fontSize: 18 }}>{ico}</Text>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={{ fontSize: 14, fontWeight: okundu ? '500' : '700', color: Colors.onSurface }}>{baslik}</Text>
                        <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>{notTarihGoster(b.created_at)}</Text>
                      </View>
                      {!!alt && <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 }}>{alt}</Text>}
                    </View>
                    {!okundu && (
                      <TouchableOpacity onPress={() => bildirimOkundu(b.id)} style={{ backgroundColor: Colors.primary, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>✓ Okundu</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {duzenle && <SabitKaydetButon top={headerAlt} onPress={handleKaydet} saving={saving} />}
      <PersistentTabBar />
    </SafeAreaView>
  );
}

function Field({ label, value, onChangeText, placeholder, keyboardType, autoCapitalize }: {
  label: string; value: string; onChangeText: (v: string) => void;
  placeholder?: string; keyboardType?: any; autoCapitalize?: any;
}) {
  return (
    <View style={styles.inputContainer}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor={Colors.outlineVariant}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize ?? 'words'}
      />
    </View>
  );
}

function gorevTarihGoster(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  const tarih = `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  return hasTime ? `${tarih} ${pad(d.getHours())}:${pad(d.getMinutes())}` : tarih;
}

function GorevlerBox({
  gorevler, gorevEkle, gorevBaslik, gorevAciklama, gorevHedefTarih, gorevHedefSaat, gorevEditId,
  showGorevPicker, showGorevSaatPicker, setGorevBaslik, setGorevAciklama, setGorevHedefTarih, setGorevHedefSaat, setShowGorevPicker, setShowGorevSaatPicker,
  onEkleAc, onKaydet, onIptal, onTamamla, onDuzenle, onSil,
}: {
  gorevler: MusteriGorev[];
  gorevEkle: boolean;
  gorevBaslik: string;
  gorevAciklama: string;
  gorevHedefTarih: Date | null;
  gorevHedefSaat: Date | null;
  gorevEditId: string | null;
  showGorevPicker: boolean;
  showGorevSaatPicker: boolean;
  setGorevBaslik: (v: string) => void;
  setGorevAciklama: (v: string) => void;
  setGorevHedefTarih: (v: Date | null) => void;
  setGorevHedefSaat: (v: Date | null) => void;
  setShowGorevPicker: (v: boolean) => void;
  setShowGorevSaatPicker: (v: boolean) => void;
  onEkleAc: () => void;
  onKaydet: () => void;
  onIptal: () => void;
  onTamamla: (g: MusteriGorev) => void;
  onDuzenle: (g: MusteriGorev) => void;
  onSil: (id: string) => void;
}) {
  return (
    <View style={gorevStyles.box}>
      <View style={gorevStyles.header}>
        <Text style={gorevStyles.baslik}>✓ Görevler {gorevler.length > 0 ? `(${gorevler.length})` : ''}</Text>
        {!gorevEkle && (
          <TouchableOpacity onPress={onEkleAc} style={gorevStyles.ekleBtn}>
            <Text style={gorevStyles.ekleBtnText}>+ Görev Ekle</Text>
          </TouchableOpacity>
        )}
      </View>

      {gorevEkle && (
        <View style={gorevStyles.form}>
          <TextInput
            style={gorevStyles.input}
            placeholder="Görev başlığı..."
            placeholderTextColor={Colors.outlineVariant}
            value={gorevBaslik}
            onChangeText={setGorevBaslik}
          />
          <TextInput
            style={[gorevStyles.input, { minHeight: 48, marginTop: 6 }]}
            placeholder="Açıklama (isteğe bağlı)..."
            placeholderTextColor={Colors.outlineVariant}
            value={gorevAciklama}
            onChangeText={setGorevAciklama}
            multiline
            textAlignVertical="top"
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowGorevPicker(true); }} style={[gorevStyles.input, { flex: 1, minWidth: 120, justifyContent: 'center' }]}>
              <Text style={{ fontSize: 13, color: gorevHedefTarih ? Colors.onSurface : Colors.outlineVariant }}>
                {gorevHedefTarih ? `📅 ${gorevTarihGoster(gorevHedefTarih.toISOString()).split(' ')[0]}` : '📅 Tarih'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowGorevSaatPicker(true); }} style={[gorevStyles.input, { minWidth: 90, justifyContent: 'center' }]}>
              <Text style={{ fontSize: 13, color: gorevHedefSaat ? Colors.onSurface : Colors.outlineVariant }}>
                {gorevHedefSaat ? `⏰ ${String(gorevHedefSaat.getHours()).padStart(2,'0')}:${String(gorevHedefSaat.getMinutes()).padStart(2,'0')}` : '⏰ Saat'}
              </Text>
            </TouchableOpacity>
            {(gorevHedefTarih || gorevHedefSaat) && (
              <TouchableOpacity onPress={() => { setGorevHedefTarih(null); setGorevHedefSaat(null); }}>
                <Text style={{ fontSize: 12, color: Colors.error }}>Temizle</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onKaydet} style={[gorevStyles.kaydetBtn, !gorevBaslik.trim() && { opacity: 0.5 }]} disabled={!gorevBaslik.trim()}>
              <Text style={gorevStyles.kaydetBtnText}>{gorevEditId ? 'Güncelle' : 'Kaydet'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onIptal} style={gorevStyles.iptalBtn}>
              <Text style={gorevStyles.iptalBtnText}>İptal</Text>
            </TouchableOpacity>
          </View>
          {showGorevPicker && (
            <DateTimePicker
              value={gorevHedefTarih ?? new Date()}
              mode="date"
              display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
              locale="tr-TR"
              onChange={(_, sel) => {
                setShowGorevPicker(Platform.OS === 'ios');
                if (sel) setGorevHedefTarih(sel);
              }}
            />
          )}
          {Platform.OS === 'ios' && showGorevPicker && (
            <TouchableOpacity onPress={() => setShowGorevPicker(false)} style={[gorevStyles.kaydetBtn, { marginTop: 8, alignSelf: 'flex-start' }]}>
              <Text style={gorevStyles.kaydetBtnText}>Tamam</Text>
            </TouchableOpacity>
          )}
          {showGorevSaatPicker && (
            <DateTimePicker
              value={gorevHedefSaat ?? new Date()}
              mode="time"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              is24Hour
              onChange={(_, sel) => {
                setShowGorevSaatPicker(Platform.OS === 'ios');
                if (sel) setGorevHedefSaat(sel);
              }}
            />
          )}
          {Platform.OS === 'ios' && showGorevSaatPicker && (
            <TouchableOpacity onPress={() => setShowGorevSaatPicker(false)} style={[gorevStyles.kaydetBtn, { marginTop: 8, alignSelf: 'flex-start' }]}>
              <Text style={gorevStyles.kaydetBtnText}>Tamam</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {gorevler.length === 0 && !gorevEkle ? (
        <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontStyle: 'italic' }}>Henüz görev yok.</Text>
      ) : (
        gorevler.map(g => (
          <View key={g.id} style={[gorevStyles.satir, g.tamamlandi && gorevStyles.satirTamamlandi]}>
            <TouchableOpacity onPress={() => onTamamla(g)} style={gorevStyles.checkbox} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <View style={[gorevStyles.checkboxBox, g.tamamlandi && gorevStyles.checkboxBoxOn]}>
                {g.tamamlandi ? <Text style={gorevStyles.checkboxTick}>✓</Text> : null}
              </View>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={[gorevStyles.satirBaslik, g.tamamlandi && gorevStyles.satirBaslikTamamlandi]}>{g.baslik}</Text>
              {g.aciklama ? <Text style={gorevStyles.satirAciklama}>{g.aciklama}</Text> : null}
              {g.hedef_tarih ? <Text style={gorevStyles.satirTarih}>📅 {gorevTarihGoster(g.hedef_tarih)}</Text> : null}
            </View>
            <TouchableOpacity onPress={() => Alert.alert('Görev', '', [
              { text: 'Düzenle', onPress: () => onDuzenle(g) },
              { text: 'Sil', style: 'destructive', onPress: () => onSil(g.id) },
              { text: 'İptal', style: 'cancel' },
            ])} style={gorevStyles.menuBtn}>
              <Text style={{ fontSize: 18, color: '#86efac', fontWeight: '700' }}>⋯</Text>
            </TouchableOpacity>
          </View>
        ))
      )}
    </View>
  );
}

type PaylasimGecmisiItem = { id: string; paylasildigi_tarih: string; paket_token: string | null; ilanlar: { id: string; baslik: string; fiyat: number; fotograflar: string[] | null; portfoy_no: string | null; durum: string | null } | null };
type ZiyaretItem = { paket_token: string | null; musteri_token: string | null; ilan_id: string | null; device_id: string; ilk_giris_at: string; son_aktif_at: string; toplam_sure_sn: number; acilis_sayisi: number; user_agent: string | null };
type OturumItem = { paket_token: string | null; ilan_id: string | null; device_id: string; baslama_at: string; son_aktif_at: string; user_agent: string | null };
type KartLogItem = { paket_token: string; ilan_id: string; device_id: string; sn: number; at: string };

type DolmusAcilisItem = { id: string; created_at: string; etiket: string | null; tur: string | null; user_agent: string | null; device_id?: string | null };

function DolmusAcilisKart({ liste, cNo }: { liste: DolmusAcilisItem[]; cNo: Map<string, string> }) {
  const [acik, setAcik] = useState(false);
  if (!liste.length) return null;
  const son = liste[0];
  return (
    <View style={[paylasimStyles.tokenKart, { borderColor: 'rgba(239,68,68,0.5)', backgroundColor: 'rgba(239,68,68,0.08)' }]}>
      <TouchableOpacity onPress={() => setAcik(v => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ fontSize: 20 }}>⛔</Text>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#fca5a5' }}>Süre dolmuşken açmaya çalıştı ({liste.length} kez)</Text>
          <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }} numberOfLines={1}>Son: {paylasimTarihGoster(son.created_at)}{son.etiket ? ` · ${son.etiket}` : ''}</Text>
        </View>
        <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }}>{acik ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {acik && (
        <View style={{ gap: 4, marginTop: 10 }}>
          {liste.map(d => (
            <View key={d.id} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.25)' }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: Colors.onSurface }}>{paylasimTarihKisa(d.created_at)}</Text>
              <Text style={{ flex: 1, fontSize: 11, color: Colors.onSurface }} numberOfLines={1}>{d.tur === 'liste' ? '📋 ' : '🏠 '}{d.etiket || (d.tur === 'liste' ? 'Liste' : 'İlan')}</Text>
              <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant }}>{cihazKisa(d.user_agent)}{d.device_id ? cNo.get(d.device_id) ?? '' : ''}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function PaylasimBox({
  acik, setAcik, yukleniyor, aktifToken, paylasimGecmisi, ekIlanlar, ziyaretler, kartGorunum, kartLog, dolmusAcilis, oturumlari,
  timelinePeriod, setTimelinePeriod, onUzatAc, onDoldur, onLinkOlustur,
  isGenel, paylasilanLinkler, acikLinkler, setAcikLinkler, musteriTel, onLinkUzat, onLinkIptal, onPaylasimSil, onPaketSil,
}: {
  acik: boolean;
  setAcik: (v: boolean) => void;
  yukleniyor: boolean;
  aktifToken: { token: string; expires_at: string } | null;
  paylasimGecmisi: PaylasimGecmisiItem[];
  ekIlanlar: { id: string; baslik: string; fiyat: number; fotograflar: string[] | null; portfoy_no: string | null }[];
  ziyaretler: ZiyaretItem[];
  kartGorunum: { paket_token: string; ilan_id: string; device_id: string; toplam_sure_sn: number; son_gorulme_at: string }[];
  kartLog: KartLogItem[];
  dolmusAcilis: DolmusAcilisItem[];
  oturumlari: OturumItem[];
  timelinePeriod: 1 | 6 | 24 | 168;
  setTimelinePeriod: (v: 1 | 6 | 24 | 168) => void;
  onUzatAc: () => void;
  onDoldur: () => void;
  onLinkOlustur: () => void;
  isGenel: boolean;
  paylasilanLinkler: { token: string; baslik: string | null; ilan_ids: string[]; expires_at: string | null; olusturma_tarihi: string; musteri_token: string | null; emlakci_slug?: string | null; tek_ilan_slug?: string | null }[];
  acikLinkler: string[];
  setAcikLinkler: (fn: (prev: string[]) => string[]) => void;
  musteriTel: string | null;
  onLinkUzat: (token: string) => void;
  onLinkIptal: (token: string) => void;
  onPaylasimSil: (gecmisId: string) => void;
  onPaketSil: (paketToken: string) => void;
}) {
  const cNo = cihazNumaralari(ziyaretler);
  return (
    <View style={paylasimStyles.box}>
      <TouchableOpacity onPress={() => setAcik(!acik)} style={paylasimStyles.header}>
        <Text style={paylasimStyles.baslik}>📊 Paylaşımlar {paylasimGecmisi.length > 0 ? `(${paylasimGecmisi.length})` : ''}</Text>
        <Text style={paylasimStyles.headerOk}>{acik ? '▼' : '▶'}</Text>
      </TouchableOpacity>

      {!acik ? null : yukleniyor ? (
        <ActivityIndicator color={Colors.primary} style={{ marginVertical: 16 }} />
      ) : (
        <View style={{ gap: 12 }}>
          {/* "Genel"de farklı kişilerin bakışları karışık → ilgi özeti çıkmaz */}
          {!isGenel && <IlgiKutusu satirlar={ilgiHesapla(
            [...paylasimGecmisi.map(p => p.ilanlar).filter((x): x is NonNullable<typeof x> => !!x), ...ekIlanlar],
            ziyaretler, oturumlari, kartGorunum,
          )} cihazEtiket={c => cihazAdi(c.user_agent, cNo.get(c.device_id))} />}

          {/* Aktif Token (Genel müşteride gizli — onun yerine link listesi) */}
          {!isGenel && (aktifToken ? (() => {
            const ks = kalanSure(aktifToken.expires_at);
            return (
              <View style={[paylasimStyles.tokenKart, { borderColor: ks.dolmus ? 'rgba(239,68,68,0.5)' : 'rgba(34,197,94,0.5)', backgroundColor: ks.dolmus ? 'rgba(239,68,68,0.08)' : 'rgba(34,197,94,0.08)' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <Text style={{ fontSize: 20 }}>{ks.dolmus ? '⌛' : '🔗'}</Text>
                  <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: ks.dolmus ? '#fca5a5' : '#86efac' }}>{ks.dolmus ? 'Link Süresi Doldu' : 'Aktif Link'}</Text>
                    <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>{paylasimTarihKisa(aktifToken.expires_at)} {ks.dolmus ? '' : `— ${ks.text}`}</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                  <TouchableOpacity onPress={onUzatAc} style={paylasimStyles.tokenBtnPrimary}>
                    <Text style={paylasimStyles.tokenBtnPrimaryText}>Süreyi Uzat</Text>
                  </TouchableOpacity>
                  {!ks.dolmus && (
                    <TouchableOpacity onPress={onDoldur} style={paylasimStyles.tokenBtnDanger}>
                      <Text style={paylasimStyles.tokenBtnDangerText}>Süreyi Doldur</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })() : (
            <View style={[paylasimStyles.tokenKart, { borderColor: Colors.outlineVariant, backgroundColor: Colors.surfaceContainerLow }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 18 }}>🔗</Text>
                <Text style={{ flex: 1, fontSize: 12, color: Colors.onSurfaceVariant, minWidth: 160 }}>Bu müşteriye henüz link gönderilmedi.</Text>
                <TouchableOpacity onPress={onLinkOlustur} style={paylasimStyles.tokenBtnPrimary}>
                  <Text style={paylasimStyles.tokenBtnPrimaryText}>Link Oluştur</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}

          {/* Süresi dolmuşken açmaya çalıştı */}
          <DolmusAcilisKart liste={dolmusAcilis} cNo={cNo} />

          {/* Paylaşılan Linkler (sadece "Genel" müşteride) */}
          {isGenel && (
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={paylasimStyles.bolumBaslik}>🔗 Paylaşılan Linkler{paylasilanLinkler.length > 0 ? ` (${paylasilanLinkler.length})` : ''}</Text>
                <TouchableOpacity onPress={onLinkOlustur} style={[paylasimStyles.tokenBtnPrimary, { paddingVertical: 6, paddingHorizontal: 12 }]}>
                  <Text style={paylasimStyles.tokenBtnPrimaryText}>+ Yeni Link</Text>
                </TouchableOpacity>
              </View>
              {paylasilanLinkler.length === 0 ? (
                <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, fontStyle: 'italic' }}>Henüz link oluşturulmadı. Her "Yeni Link" ayrı süreli bağımsız bir bağlantı üretir.</Text>
              ) : paylasilanLinkler.map(link => {
                const ks = kalanSure(link.expires_at ?? new Date().toISOString());
                const byDevice = new Map<string, ZiyaretItem>();
                const tekIlanId = link.ilan_ids.length === 1 ? link.ilan_ids[0] : null;
                ziyaretler.forEach(z => {
                  // Çoklu liste: paket_token kesin eşleşme (musteri_token tüm linklerde ortak).
                  const matchesPaket = z.paket_token === link.token;
                  // Tek ilanlı link: ziyaret paket_token taşımaz; ilan + link'in musteri_token'ı ile eşleştir.
                  const matchesTek = !!tekIlanId && !z.paket_token && z.ilan_id === tekIlanId && !!link.musteri_token && z.musteri_token === link.musteri_token;
                  if (!matchesPaket && !matchesTek) return;
                  const existing = byDevice.get(z.device_id);
                  if (!existing) { byDevice.set(z.device_id, { ...z }); }
                  else {
                    existing.toplam_sure_sn += z.toplam_sure_sn;
                    existing.acilis_sayisi = Math.max(existing.acilis_sayisi, z.acilis_sayisi);
                    if (new Date(z.son_aktif_at).getTime() > new Date(existing.son_aktif_at).getTime()) {
                      existing.son_aktif_at = z.son_aktif_at;
                      existing.user_agent = z.user_agent;
                    }
                  }
                });
                const linkZiyaretler = Array.from(byDevice.values());
                const cihazSayisi = linkZiyaretler.length;
                const canliSayi = linkZiyaretler.filter(z => sonAktifText(z.son_aktif_at).canli).length;
                const acik2 = acikLinkler.includes(link.token);
                const url = !link.musteri_token ? null
                  : (link.tek_ilan_slug && link.emlakci_slug)
                    ? `https://www.emlak-otomasyon.com/${link.emlakci_slug}/${link.tek_ilan_slug}?t=${link.musteri_token}`
                    : `https://www.emlak-otomasyon.com/ozel-ilanlar/${link.token}/${link.musteri_token}`;
                const waTel = (musteriTel ?? '').replace(/\D/g, '').replace(/^0/, '');
                return (
                  <View key={link.token} style={{ borderWidth: 1, borderColor: ks.dolmus ? 'rgba(239,68,68,0.4)' : Colors.outlineVariant, borderRadius: Radius.md, padding: 12, backgroundColor: ks.dolmus ? 'rgba(239,68,68,0.05)' : Colors.surfaceContainerLow }}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface, marginBottom: 2 }} numberOfLines={1}>
                          {link.baslik || 'Etiketsiz'}
                        </Text>
                        <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>{paylasimTarihKisa(link.olusturma_tarihi)} · {link.ilan_ids.length} ilan</Text>
                      </View>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: ks.dolmus ? '#fca5a5' : '#86efac' }}>{ks.dolmus ? '⌛ Doldu' : `🟢 ${ks.text}`}</Text>
                    </View>
                    {cihazSayisi > 0 ? (
                      <TouchableOpacity onPress={() => setAcikLinkler(prev => prev.includes(link.token) ? prev.filter(t => t !== link.token) : [...prev, link.token])}
                        style={{ alignSelf: 'flex-start', backgroundColor: 'rgba(14,165,233,0.15)', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#7dd3fc' }}>👁️ {cihazSayisi} cihaz{canliSayi > 0 ? ` · 🟢 ${canliSayi}` : ''} {acik2 ? '▲' : '▼'}</Text>
                      </TouchableOpacity>
                    ) : (
                      <Text style={{ fontSize: 11, color: Colors.outline, marginBottom: 8 }}>Henüz açılmadı</Text>
                    )}
                    {acik2 && cihazSayisi > 0 && (
                      <View style={{ gap: 4, marginBottom: 8, padding: 8, backgroundColor: Colors.surface, borderRadius: 6 }}>
                        {linkZiyaretler.map(z => {
                          const sa = sonAktifText(z.son_aktif_at);
                          return (
                            <Text key={z.device_id} style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>
                              <Text style={{ fontWeight: '600', color: Colors.onSurface }}>{cihazAdi(z.user_agent, cNo.get(z.device_id))}</Text>
                              {'  '}<Text style={{ color: sa.canli ? '#86efac' : Colors.onSurfaceVariant, fontWeight: sa.canli ? '700' : '400' }}>{sa.canli ? '🟢 ' : ''}{sa.text}</Text>
                              {`  · Toplam ${formatSure(z.toplam_sure_sn)}`}{z.acilis_sayisi > 1 ? ` · ${z.acilis_sayisi} oturum` : ''}
                            </Text>
                          );
                        })}
                      </View>
                    )}
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      {url && !ks.dolmus && (
                        <TouchableOpacity onPress={() => Share.share({ message: url })} style={paylasimStyles.linkMiniBtn}>
                          <Text style={paylasimStyles.linkMiniBtnText}>Paylaş</Text>
                        </TouchableOpacity>
                      )}
                      {url && !ks.dolmus && waTel ? (
                        <TouchableOpacity onPress={() => Linking.openURL(`whatsapp://send?phone=${waTel}&text=${encodeURIComponent(url)}`).catch(() => Linking.openURL(`https://wa.me/${waTel}?text=${encodeURIComponent(url)}`))} style={[paylasimStyles.linkMiniBtn, { backgroundColor: '#25D366' }]}>
                          <Text style={[paylasimStyles.linkMiniBtnText, { color: '#fff' }]}>WhatsApp</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity onPress={() => onLinkUzat(link.token)} style={paylasimStyles.linkMiniBtn}>
                        <Text style={[paylasimStyles.linkMiniBtnText, { color: '#7dd3fc' }]}>Uzat</Text>
                      </TouchableOpacity>
                      {!ks.dolmus && (
                        <TouchableOpacity onPress={() => onLinkIptal(link.token)} style={[paylasimStyles.linkMiniBtn, { borderWidth: 1, borderColor: 'rgba(239,68,68,0.4)' }]}>
                          <Text style={[paylasimStyles.linkMiniBtnText, { color: '#fca5a5' }]}>İptal Et</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* Zaman Çizelgesi */}
          {oturumlari.length > 0 && <TimelineChart oturumlari={oturumlari} paylasimGecmisi={paylasimGecmisi} ekIlanlar={ekIlanlar} timelinePeriod={timelinePeriod} setTimelinePeriod={setTimelinePeriod} />}

          {/* Geçmiş */}
          <View>
            <Text style={paylasimStyles.bolumBaslik}>Paylaşım Geçmişi {paylasimGecmisi.length > 0 ? `(${paylasimGecmisi.length})` : ''}</Text>
            {paylasimGecmisi.length === 0 ? (
              <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, fontStyle: 'italic', marginTop: 6 }}>Henüz ilan paylaşılmadı.</Text>
            ) : (
              <PaylasimListesi paylasimGecmisi={paylasimGecmisi} ekIlanlar={ekIlanlar} ziyaretler={ziyaretler} kartGorunum={kartGorunum} kartLog={kartLog} oturumlari={oturumlari} paylasilanLinkler={paylasilanLinkler} onPaylasimSil={onPaylasimSil} onPaketSil={onPaketSil} />
            )}
          </View>
        </View>
      )}
    </View>
  );
}

function TimelineChart({ oturumlari, paylasimGecmisi, ekIlanlar, timelinePeriod, setTimelinePeriod }: {
  oturumlari: OturumItem[];
  paylasimGecmisi: PaylasimGecmisiItem[];
  ekIlanlar: { id: string; baslik: string; fiyat: number; fotograflar: string[] | null; portfoy_no: string | null }[];
  timelinePeriod: 1 | 6 | 24 | 168;
  setTimelinePeriod: (v: 1 | 6 | 24 | 168) => void;
}) {
  const [cizelgeAcik, setCizelgeAcik] = useState(false);
  const ilanMap = new Map<string, { baslik: string; portfoy: string | null; fiyat: number; foto: string | null }>();
  paylasimGecmisi.forEach(p => {
    if (p.ilanlar) ilanMap.set(p.ilanlar.id, {
      baslik: p.ilanlar.baslik, portfoy: p.ilanlar.portfoy_no, fiyat: p.ilanlar.fiyat,
      foto: p.ilanlar.fotograflar?.[0] ?? null,
    });
  });
  ekIlanlar.forEach(e => {
    if (!ilanMap.has(e.id)) ilanMap.set(e.id, {
      baslik: e.baslik, portfoy: e.portfoy_no, fiyat: e.fiyat,
      foto: e.fotograflar?.[0] ?? null,
    });
  });
  const palette = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];
  const colorFor = (key: string) => {
    let h = 0;
    for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0;
    return palette[Math.abs(h) % palette.length];
  };
  const nowMs = Date.now();
  const periodMs = timelinePeriod * 3600 * 1000;
  const filterStart = nowMs - periodMs;
  const sortedAll = [...oturumlari].sort((a, b) => new Date(a.baslama_at).getTime() - new Date(b.baslama_at).getTime());
  const sorted = sortedAll.filter(s => new Date(s.son_aktif_at).getTime() >= filterStart && new Date(s.baslama_at).getTime() <= nowMs);

  // X-axis: tight fit to data (boş saatleri gösterme)
  let minT: number, maxT: number;
  if (sorted.length === 0) {
    minT = filterStart;
    maxT = nowMs;
  } else {
    const dataStart = Math.min(...sorted.map(s => new Date(s.baslama_at).getTime()));
    const dataEnd = Math.max(...sorted.map(s => new Date(s.son_aktif_at).getTime()));
    const hasActive = sorted.some(s => sonAktifText(s.son_aktif_at).canli);
    const displayEnd = hasActive ? Math.max(dataEnd, nowMs) : dataEnd;
    const span = Math.max(displayEnd - dataStart, 5 * 60_000);
    const buffer = Math.max(span * 0.05, 60_000);
    minT = dataStart - buffer;
    maxT = displayEnd + buffer;
  }
  const range = maxT - minT;

  const screenW = Dimensions.get('window').width;
  const chartW = Math.max(screenW - 48, 600);
  const CARD_W = 160;
  const LANE_MIN_MS = Math.max(60_000, range * (CARD_W / chartW));

  const laneEnds: number[] = [];
  const sessionLanes: number[] = sorted.map(s => {
    const sStart = Math.max(new Date(s.baslama_at).getTime(), minT);
    const sEnd = Math.min(new Date(s.son_aktif_at).getTime(), maxT);
    const visualEnd = Math.max(sEnd, sStart + LANE_MIN_MS);
    for (let i = 0; i < laneEnds.length; i++) {
      if (laneEnds[i] <= sStart) { laneEnds[i] = visualEnd; return i; }
    }
    laneEnds.push(visualEnd);
    return laneEnds.length - 1;
  });
  const laneCount = Math.max(1, laneEnds.length);

  const tickCount = timelinePeriod === 1 ? 6 : timelinePeriod === 6 ? 6 : timelinePeriod === 24 ? 8 : 7;
  const ticks: number[] = [];
  for (let i = 0; i <= tickCount; i++) ticks.push(minT + (range * i) / tickCount);

  const CARD_H = 56;
  const CONNECTOR_H = 14;
  const BAR_H = 16;
  const cardAreaH = laneCount * (CARD_H + 4);
  const chartH = cardAreaH + CONNECTOR_H + BAR_H + 4;

  if (!cizelgeAcik) return (
    <TouchableOpacity activeOpacity={0.7} onPress={() => setCizelgeAcik(true)} style={[paylasimStyles.timelineKart, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
      <Text style={paylasimStyles.bolumBaslik}>▸ 📊 Zaman Çizelgesi</Text>
      <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>açmak için dokun</Text>
    </TouchableOpacity>
  );
  return (
    <View style={paylasimStyles.timelineKart}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
        <TouchableOpacity onPress={() => setCizelgeAcik(false)}><Text style={paylasimStyles.bolumBaslik}>▾ 📊 Zaman Çizelgesi</Text></TouchableOpacity>
        <View style={paylasimStyles.periodGroup}>
          {([[1, '1 sa'], [6, '6 sa'], [24, '24 sa'], [168, '7 gün']] as const).map(([h, label]) => (
            <TouchableOpacity key={h} onPress={() => setTimelinePeriod(h)} style={[paylasimStyles.periodChip, timelinePeriod === h && paylasimStyles.periodChipActive]}>
              <Text style={[paylasimStyles.periodChipText, timelinePeriod === h && paylasimStyles.periodChipTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <Text style={{ fontSize: 10, color: Colors.outline, marginBottom: 6 }}>🔄 10 sn'de bir güncellenir</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={true}>
        <View style={{ width: chartW, paddingTop: 30, paddingBottom: 18 }}>
          {/* Üst tick label */}
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 28 }}>
            {ticks.map((t, i) => {
              const l = saatLabel(t);
              return (
                <View key={i} style={{ position: 'absolute', left: ((t - minT) / range) * chartW - 22, width: 44, alignItems: 'center' }}>
                  <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant, fontWeight: '700' }}>{l.time}</Text>
                  <Text style={{ fontSize: 9, color: Colors.outline, fontWeight: '500' }}>{l.date}</Text>
                </View>
              );
            })}
          </View>

          {/* Chart */}
          <View style={{ position: 'relative', height: chartH, backgroundColor: Colors.surfaceContainerLow, borderRadius: 6, borderWidth: 1, borderColor: Colors.outlineVariant }}>
            {/* Tick lines */}
            {ticks.map((t, i) => (
              <View key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: ((t - minT) / range) * chartW, width: 1, backgroundColor: i === 0 || i === ticks.length - 1 ? Colors.outlineVariant : 'rgba(255,255,255,0.06)' }} />
            ))}
            {/* Şimdi çizgisi */}
            {nowMs >= minT && nowMs <= maxT && (
              <View style={{ position: 'absolute', top: 0, bottom: 0, left: ((nowMs - minT) / range) * chartW - 1, width: 2, backgroundColor: '#22c55e' }} />
            )}
            {/* Sessions: kart üstte, çizgi ile altta bar'a bağlanır */}
            {sorted.map((s, idx) => {
              const sStartRaw = new Date(s.baslama_at).getTime();
              const sEndRaw = new Date(s.son_aktif_at).getTime();
              const sStart = Math.max(sStartRaw, minT);
              const sEnd = Math.min(sEndRaw, maxT);
              const sa = sonAktifText(s.son_aktif_at);
              const key = s.paket_token ?? s.ilan_id ?? 'unknown';
              const ilan = s.ilan_id ? ilanMap.get(s.ilan_id) : null;
              const label = ilan ? ilan.baslik : (s.paket_token ? '📋 Liste' : 'Bilinmeyen');
              const sureSn = Math.max(1, Math.floor((sEndRaw - sStartRaw) / 1000));
              const leftPx = ((sStart - minT) / range) * chartW;
              const realWidthPx = ((sEnd - sStart) / range) * chartW;
              const barWidthPx = Math.max(realWidthPx, 3);
              const lane = sessionLanes[idx];
              const cardTop = lane * (CARD_H + 4);
              const cardBottom = cardTop + CARD_H;
              const barTop = cardAreaH + CONNECTOR_H;
              const color = colorFor(key);
              const cardLeftPx = Math.min(leftPx, chartW - CARD_W);
              return (
                <Fragment key={idx}>
                  {/* Kart */}
                  <View style={{
                    position: 'absolute', left: cardLeftPx, width: CARD_W, top: cardTop, height: CARD_H,
                    backgroundColor: Colors.surface, borderWidth: 2, borderColor: color, borderRadius: 6,
                    overflow: 'hidden', flexDirection: 'row', zIndex: 2,
                    ...(sa.canli ? { shadowColor: '#22c55e', shadowOpacity: 0.6, shadowRadius: 4, shadowOffset: { width: 0, height: 0 }, elevation: 4 } : {}),
                  }}>
                    {ilan?.foto ? (
                      <R2Image source={ilan.foto} style={{ width: 44, height: '100%' } as any} resizeMode="cover" size="sm" />
                    ) : (
                      <View style={{ width: 44, height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surfaceContainerHigh }}>
                        <Text style={{ fontSize: 18 }}>{s.paket_token ? '📋' : '🏠'}</Text>
                      </View>
                    )}
                    <View style={{ flex: 1, paddingHorizontal: 5, paddingVertical: 3, justifyContent: 'center' }}>
                      <Text numberOfLines={1} style={{ fontSize: 9, fontWeight: '700', color }}>
                        {sa.canli ? '🟢 ' : ''}{cihazKisa(s.user_agent)} · {formatSure(sureSn)}
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: Colors.onSurface }}>{label}</Text>
                      {ilan ? <Text numberOfLines={1} style={{ fontSize: 10, fontWeight: '700', color: Colors.primary }}>₺{ilan.fiyat.toLocaleString('tr-TR')}</Text> : null}
                    </View>
                  </View>
                  {/* Bağlantı çizgisi */}
                  <View style={{ position: 'absolute', left: leftPx - 1, top: cardBottom, width: 2, height: barTop - cardBottom, backgroundColor: color, zIndex: 1 }} />
                  {/* Bar */}
                  <View style={{ position: 'absolute', left: leftPx, top: barTop, width: barWidthPx, height: BAR_H, backgroundColor: color, borderRadius: 3, zIndex: 2 }} />
                </Fragment>
              );
            })}
            {sorted.length === 0 && (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: Colors.outline, fontSize: 12 }}>Bu zaman aralığında oturum yok</Text>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
        <Text style={{ fontSize: 10, color: Colors.outline }}>● = şimdi</Text>
        <Text style={{ fontSize: 10, color: Colors.outline }}>🟢 = aktif oturum</Text>
      </View>
    </View>
  );
}

// Bir listenin hareket logu: aynı cihazın liste oturumu + listeden açılan ilan oturumları (her açılış
// ayrı satır) + kart logları zaman sırasına dizilir; 5 dk'dan uzun boşluk yeni ziyaret. Ziyaret içinde
// ardışık kart logları bir "liste" adımı, her ilan açılışı bir "ilan" adımı olur. (web ile aynı)
type Adim = { tip: 'liste'; bas: number; son: number; kart: Map<string, number> } | { tip: 'ilan'; bas: number; son: number; ilanId: string };
type ListeZiyaret = { device_id: string; ua: string | null; bas: number; son: number; adimlar: Adim[] };
function listeZiyaretleri(oturumlari: OturumItem[], kartLog: KartLogItem[], paketToken: string, deviceFiltre: string | null): ListeZiyaret[] {
  type Olay = { device_id: string; ua: string | null; bas: number; son: number; kartIlan?: string; kartSn?: number; ilanId?: string };
  const olaylar: Olay[] = [];
  oturumlari.forEach(o => {
    if (o.paket_token !== paketToken || (deviceFiltre && o.device_id !== deviceFiltre)) return;
    const bas = new Date(o.baslama_at).getTime();
    olaylar.push({ device_id: o.device_id, ua: o.user_agent, bas, son: new Date(o.son_aktif_at).getTime(), ilanId: o.ilan_id ?? undefined });
  });
  kartLog.forEach(k => {
    if (k.paket_token !== paketToken || (deviceFiltre && k.device_id !== deviceFiltre)) return;
    const t = new Date(k.at).getTime();
    olaylar.push({ device_id: k.device_id, ua: null, bas: t - k.sn * 1000, son: t, kartIlan: k.ilan_id, kartSn: k.sn });
  });
  // kart logu bakmanın BAŞLANGICINA göre dizilir: liste kapanırken giden son flush, ilan
  // açılış kaydından ms'ler sonra sunucuya varsa da tıklamadan önceki listeye düşer
  olaylar.sort((a, b) => a.bas - b.bas);
  const BOSLUK = 5 * 60 * 1000;
  const acik = new Map<string, ListeZiyaret>();
  const sonuc: ListeZiyaret[] = [];
  olaylar.forEach(o => {
    let z = acik.get(o.device_id);
    if (!z || o.bas > z.son + BOSLUK) {
      z = { device_id: o.device_id, ua: o.ua, bas: o.bas, son: o.son, adimlar: [] };
      acik.set(o.device_id, z);
      sonuc.push(z);
    }
    z.bas = Math.min(z.bas, o.bas);
    z.son = Math.max(z.son, o.son);
    if (!z.ua && o.ua) z.ua = o.ua;
    const son = z.adimlar[z.adimlar.length - 1];
    if (o.kartIlan) {
      if (son && son.tip === 'liste') {
        son.kart.set(o.kartIlan, (son.kart.get(o.kartIlan) ?? 0) + (o.kartSn ?? 0));
        son.son = Math.max(son.son, o.son);
      } else {
        z.adimlar.push({ tip: 'liste', bas: o.bas, son: o.son, kart: new Map([[o.kartIlan, o.kartSn ?? 0]]) });
      }
    } else if (o.ilanId) {
      z.adimlar.push({ tip: 'ilan', bas: o.bas, son: o.son, ilanId: o.ilanId });
    }
  });
  return sonuc.sort((a, b) => b.bas - a.bas);
}

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const gunBaslik = (ms: number) => { const d = new Date(ms); return `${d.getDate()} ${AYLAR[d.getMonth()]} ${GUNLER[d.getDay()]}`; };
const saatKisa = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function HareketFoto({ foto, w, h }: { foto: string | null | undefined; w: number; h: number }) {
  return foto
    ? <R2Image source={foto} style={{ width: w, height: h, borderRadius: 4 } as any} resizeMode="cover" size="sm" />
    : <View style={{ width: w, height: h, borderRadius: 4, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 10 }}>🏠</Text></View>;
}

type IlanOzet = { id: string; baslik: string; fiyat: number; fotograflar: string[] | null; portfoy_no: string | null; durum?: string | null };
function ZiyaretGecmisi({ oturumlari, kartLog, paketToken, deviceFiltre, ilanBilgi, listeIds, cihazEtiket }: { oturumlari: OturumItem[]; kartLog: KartLogItem[]; paketToken: string; deviceFiltre: string | null; ilanBilgi: Map<string, IlanOzet>; listeIds: Set<string>; cihazEtiket: (z: { device_id: string; user_agent: string | null }) => string }) {
  // en son ziyaret varsayılan açık; dokunma tersine çevirir
  const [ters, setTers] = useState<Set<string>>(new Set());
  const liste = listeZiyaretleri(oturumlari, kartLog, paketToken, deviceFiltre);
  if (liste.length === 0) return <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }}>Hareket kaydı yok</Text>;
  const cokCihaz = new Set(liste.map(z => z.device_id)).size > 1;
  const gunler: { key: string; ziyaretler: ListeZiyaret[] }[] = [];
  liste.forEach(z => {
    const key = gunBaslik(z.bas);
    const g = gunler[gunler.length - 1];
    if (g && g.key === key) g.ziyaretler.push(z); else gunler.push({ key, ziyaretler: [z] });
  });
  let sira = 0;
  return (
    <View style={{ gap: 6, marginBottom: 8, padding: 8, backgroundColor: 'rgba(167,139,250,0.08)', borderRadius: 6 }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: '#c4b5fd' }}>🕘 Hareket Geçmişi · {liste.length} ziyaret</Text>
      {gunler.map(g => (
        <View key={g.key} style={{ gap: 4 }}>
          <Text style={{ fontSize: 11, fontWeight: '800', color: '#ddd6fe', borderBottomWidth: 1, borderBottomColor: 'rgba(167,139,250,0.3)', paddingBottom: 2 }}>📆 {g.key}</Text>
          {g.ziyaretler.map(z => {
            const i = sira++;
            const zKey = `${z.device_id}-${z.bas}`;
            const acik = (i === 0) !== ters.has(zKey);
            const canli = Date.now() - z.son < 8000;
            const sure = Math.max(0, Math.round((z.son - z.bas) / 1000));
            const ilanSayi = z.adimlar.filter(a => a.tip === 'ilan').length;
            return (
              <View key={zKey}>
                <TouchableOpacity activeOpacity={0.6} onPress={() => setTers(prev => { const n = new Set(prev); n.has(zKey) ? n.delete(zKey) : n.add(zKey); return n; })}
                  style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Text style={{ fontSize: 11, color: '#c4b5fd' }}>{acik ? '▾' : '▸'}</Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: Colors.onSurface }}>📱 {saatKisa(z.bas)} – {canli ? 'şu an' : saatKisa(z.son)}</Text>
                  <Text style={{ fontSize: 11, color: canli ? '#86efac' : Colors.onSurfaceVariant, fontWeight: canli ? '700' : '400' }}>{canli ? '🟢 bakıyor' : formatSure(sure)}</Text>
                  {cokCihaz ? <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>· {cihazEtiket({ device_id: z.device_id, user_agent: z.ua })}</Text> : null}
                  <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>· 🏠 {ilanSayi} ilan açtı</Text>
                </TouchableOpacity>
                {acik && (
                  <View style={{ gap: 4, marginTop: 4, marginLeft: 12, paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: 'rgba(167,139,250,0.35)' }}>
                    {z.adimlar.length === 0 ? <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant }}>Sadece listeyi açtı</Text> : null}
                    {z.adimlar.map((a, ai) => a.tip === 'liste' ? (
                      <View key={ai} style={{ gap: 2 }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#c4b5fd' }}>📋 Listede · {saatKisa(a.bas)}–{saatKisa(a.son)}</Text>
                        {Array.from(a.kart.entries()).map(([iid, sn]) => (
                          <View key={iid} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                            <HareketFoto foto={ilanBilgi.get(iid)?.fotograflar?.[0]} w={56} h={42} />
                            <Text numberOfLines={1} style={{ flex: 1, fontSize: 10, color: Colors.onSurfaceVariant }}>{ilanBilgi.get(iid)?.baslik ?? 'İlan'}</Text>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#c4b5fd' }}>{formatSure(sn)}</Text>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <View key={ai} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 5, backgroundColor: 'rgba(14,165,233,0.12)', borderWidth: 1, borderColor: 'rgba(14,165,233,0.35)', borderRadius: 6 }}>
                        <HareketFoto foto={ilanBilgi.get(a.ilanId)?.fotograflar?.[0]} w={72} h={54} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: '#7dd3fc' }}>
                            🏠 İlanı açtı · {saatKisa(a.bas)}
                            {!listeIds.has(a.ilanId) ? <Text style={{ fontSize: 9, color: '#fcd34d' }}>  ↪ listede yok · benzerden</Text> : null}
                          </Text>
                          <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '600', color: Colors.onSurface }}>{ilanBilgi.get(a.ilanId)?.baslik ?? 'İlan'}</Text>
                        </View>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#7dd3fc' }}>{formatSure(Math.max(0, Math.round((a.son - a.bas) / 1000)))}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function PaylasimListesi({ paylasimGecmisi, ekIlanlar, ziyaretler, kartGorunum, kartLog, oturumlari, paylasilanLinkler, onPaylasimSil, onPaketSil }: { paylasimGecmisi: PaylasimGecmisiItem[]; ekIlanlar: IlanOzet[]; ziyaretler: ZiyaretItem[]; kartGorunum: { paket_token: string; ilan_id: string; device_id: string; toplam_sure_sn: number; son_gorulme_at: string }[]; kartLog: KartLogItem[]; oturumlari: OturumItem[]; paylasilanLinkler: { token: string; baslik: string | null; musteri_token: string | null }[]; onPaylasimSil: (gecmisId: string) => void; onPaketSil: (paketToken: string) => void }) {
  const cNo = cihazNumaralari(ziyaretler);
  const [acikPaketler, setAcikPaketler] = useState<Set<string>>(new Set());
  const [paketCihazFiltre, setPaketCihazFiltre] = useState<Record<string, string | null>>({});
  const [paketSekme, setPaketSekme] = useState<Record<string, 'ilgi' | 'hareket' | 'cihaz'>>({});
  const [acikGrup, setAcikGrup] = useState<Set<string>>(new Set());
  const [popupIlanId, setPopupIlanId] = useState<string | null>(null);
  // bilinen tüm ilanlar (paylaşılanlar + paylaşılmayıp açılanlar) — liste dışı açılışlar da adıyla görünsün
  const ilanBilgi = new Map<string, IlanOzet>();
  paylasimGecmisi.forEach(p => { if (p.ilanlar) ilanBilgi.set(p.ilanlar.id, p.ilanlar); });
  ekIlanlar.forEach(e => { if (!ilanBilgi.has(e.id)) ilanBilgi.set(e.id, e); });
  const groups: Array<{ key: string; type: 'single' | 'paket'; date: string; items: PaylasimGecmisiItem[] }> = [];
  const seen = new Map<string, number>();
  paylasimGecmisi.forEach((p, i) => {
    if (p.paket_token) {
      const existingIdx = seen.get(p.paket_token);
      if (existingIdx !== undefined) {
        groups[existingIdx].items.push(p);
      } else {
        seen.set(p.paket_token, groups.length);
        groups.push({ key: `paket-${p.paket_token}`, type: 'paket', date: p.paylasildigi_tarih, items: [p] });
      }
    } else {
      groups.push({ key: `single-${i}`, type: 'single', date: p.paylasildigi_tarih, items: [p] });
    }
  });

  return (
    <View style={{ gap: 6, marginTop: 6 }}>
      {groups.map(g => {
        if (g.type === 'single') {
          const p = g.items[0];
          const ilan = p.ilanlar;
          if (!ilan) return null;
          const ilanZ = ziyaretler.filter(z => z.ilan_id === ilan.id && !z.paket_token);
          const canliN = ilanZ.filter(z => sonAktifText(z.son_aktif_at).canli).length;
          // Genel: aynı ilan birden çok kişiye/linke gitmiş olabilir; cihazları link bazında ayır.
          const ilanLinkGruplari = (() => {
            const m = new Map<string, { label: string; visits: typeof ilanZ }>();
            ilanZ.forEach(z => {
              const key = z.musteri_token ?? '_';
              if (!m.has(key)) {
                const lnk = paylasilanLinkler.find(l => l.musteri_token === z.musteri_token);
                m.set(key, { label: lnk?.baslik || 'Etiketsiz link', visits: [] });
              }
              m.get(key)!.visits.push(z);
            });
            return Array.from(m.values());
          })();
          return (
            <TouchableOpacity key={g.key} onPress={() => setPopupIlanId(ilan.id)} style={paylasimStyles.gecmisKartSingle}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {ilan.fotograflar?.[0] ? (
                  <R2Image source={ilan.fotograflar[0]} style={{ width: 56, height: 46, borderRadius: 6 } as any} resizeMode="cover" size="sm" />
                ) : (
                  <View style={{ width: 56, height: 46, borderRadius: 6, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}><Text>🏠</Text></View>
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2, flexWrap: 'wrap' }}>
                    <View style={paylasimStyles.chipBlue}><Text style={paylasimStyles.chipBlueText}>🏠 Tek İlan</Text></View>
                    {ilan.portfoy_no ? <View style={paylasimStyles.chipRed}><Text style={paylasimStyles.chipRedText}>#{ilan.portfoy_no}</Text></View> : null}
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface }}>{ilan.baslik}</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 2, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>📅 {paylasimTarihGoster(p.paylasildigi_tarih)}</Text>
                    <Text style={{ fontSize: 11, color: Colors.primary, fontWeight: '700' }}>₺{ilan.fiyat.toLocaleString('tr-TR')}</Text>
                    {ilan.durum && ilan.durum !== 'Aktif' ? <Text style={{ fontSize: 9, color: '#fca5a5', backgroundColor: 'rgba(239,68,68,0.15)', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3, fontWeight: '700' }}>{ilan.durum}</Text> : null}
                  </View>
                </View>
                <TouchableOpacity onPress={() => onPaylasimSil(p.id)} hitSlop={8} style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: 'rgba(239,68,68,0.15)' }}>
                  <Text style={{ fontSize: 13 }}>🗑</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                {ilanZ.length > 0 ? (
                  <>
                    <View style={paylasimStyles.chipBlue}><Text style={paylasimStyles.chipBlueText}>👁️ {ilanZ.length} cihaz açtı</Text></View>
                    {canliN > 0 ? <View style={paylasimStyles.chipGreen}><Text style={paylasimStyles.chipGreenText}>🟢 {canliN} şu an bakıyor</Text></View> : null}
                  </>
                ) : (
                  <View style={paylasimStyles.chipGray}><Text style={paylasimStyles.chipGrayText}>Henüz açılmadı</Text></View>
                )}
              </View>
              {ilanZ.length > 0 && (
                <View style={{ gap: 6, marginTop: 6 }}>
                  {ilanLinkGruplari.map((grp, gi) => (
                    <View key={gi} style={paylasimStyles.cihazListe}>
                      {ilanLinkGruplari.length > 1 ? (
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#c4b5fd' }}>🔗 {grp.label} · {grp.visits.length} cihaz</Text>
                      ) : null}
                      {grp.visits.map(z => {
                        const sa = sonAktifText(z.son_aktif_at);
                        return (
                          <View key={z.device_id} style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <Text style={{ fontSize: 11, fontWeight: '600', color: Colors.onSurface }}>{cihazAdi(z.user_agent, cNo.get(z.device_id))}</Text>
                            <Text style={{ fontSize: 11, color: sa.canli ? '#86efac' : Colors.onSurfaceVariant, fontWeight: sa.canli ? '700' : '400' }}>{sa.canli ? '🟢 ' : ''}{sa.text}</Text>
                            <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>· Toplam {formatSure(z.toplam_sure_sn)}</Text>
                            {z.acilis_sayisi > 1 ? <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>· {z.acilis_sayisi} oturum</Text> : null}
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </View>
              )}
            </TouchableOpacity>
          );
        }
        // Paket
        const gPaketToken = g.items[0].paket_token;
        // Aynı müşterinin farklı listeleri musteri_token'ı paylaşır; sadece paket_token ile
        // eşleştir. Yoksa ilanı yeni listeden açan cihaz, o ilanı içeren eski listede de sayılır.
        const byDevice = new Map<string, typeof ziyaretler[number]>();
        ziyaretler.forEach(z => {
          if (z.paket_token !== gPaketToken) return;
          const existing = byDevice.get(z.device_id);
          if (!existing) {
            byDevice.set(z.device_id, { ...z });
          } else {
            existing.toplam_sure_sn += z.toplam_sure_sn;
            existing.acilis_sayisi = Math.max(existing.acilis_sayisi, z.acilis_sayisi);
            if (new Date(z.son_aktif_at).getTime() > new Date(existing.son_aktif_at).getTime()) {
              existing.son_aktif_at = z.son_aktif_at;
              existing.user_agent = z.user_agent;
            }
          }
        });
        const paketZ = Array.from(byDevice.values()).sort((a, b) => new Date(b.son_aktif_at).getTime() - new Date(a.son_aktif_at).getTime());
        // aynı model telefonlar ayırt edilsin: ilk girişe göre #1, #2...
        // numara müşteri başına tek (cihazNumaralari) — her bölümde aynı cihaz aynı ad
        const cihazEtiket = (z: { device_id: string; user_agent: string | null }) => cihazAdi(z.user_agent, cNo.get(z.device_id));
        const canliN = paketZ.filter(z => sonAktifText(z.son_aktif_at).canli).length;
        const listedeGorulen = new Set(kartGorunum.filter(k => k.paket_token === gPaketToken && k.toplam_sure_sn > 0).map(k => k.ilan_id)).size;
        const selDevice = paketCihazFiltre[g.key] && byDevice.has(paketCihazFiltre[g.key]!) ? paketCihazFiltre[g.key]! : null;
        const acik = acikPaketler.has(g.key);
        const togglePaket = () => setAcikPaketler(prev => { const n = new Set(prev); n.has(g.key) ? n.delete(g.key) : n.add(g.key); return n; });
        const sekme = paketSekme[g.key] ?? 'ilgi';
        const listeIds = new Set(g.items.map(p => p.ilanlar?.id).filter((x): x is string => !!x));
        // İlgi: listedeki ilanlar + bu listeden (benzer ilanlar üstünden) açılan liste dışı ilanlar
        const ilgiIds = new Set(listeIds);
        ziyaretler.forEach(z => { if (z.paket_token === gPaketToken && z.ilan_id) ilgiIds.add(z.ilan_id); });
        const ilgi = Array.from(ilgiIds).map(iid => {
          const zs = ziyaretler.filter(z => z.paket_token === gPaketToken && z.ilan_id === iid && (!selDevice || z.device_id === selDevice));
          const gorunmeSn = kartGorunum
            .filter(k => k.paket_token === gPaketToken && k.ilan_id === iid && (!selDevice || k.device_id === selDevice))
            .reduce((t, k) => t + k.toplam_sure_sn, 0);
          return {
            id: iid, ilan: ilanBilgi.get(iid), listede: listeIds.has(iid),
            acilis: zs.reduce((t, z) => t + Math.max(1, z.acilis_sayisi), 0),
            sure: zs.reduce((t, z) => t + z.toplam_sure_sn, 0),
            cihaz: zs.length, canli: zs.some(z => sonAktifText(z.son_aktif_at).canli), gorunmeSn,
          };
        });
        const acilanlar = ilgi.filter(r => r.cihaz > 0).sort((a, b) => (Number(b.canli) - Number(a.canli)) || (b.sure - a.sure) || (b.gorunmeSn - a.gorunmeSn));
        const sadeceListe = ilgi.filter(r => r.cihaz === 0 && r.gorunmeSn > 0).sort((a, b) => b.gorunmeSn - a.gorunmeSn);
        const bakmadi = ilgi.filter(r => r.cihaz === 0 && r.gorunmeSn === 0 && r.listede && r.ilan);
        const acilanSayi = new Set(ziyaretler.filter(z => z.paket_token === gPaketToken && z.ilan_id).map(z => z.ilan_id)).size;
        // katlanır kompakt ilan grubu (sadece listede gördü / hiç bakmadı)
        const kompaktGrup = (anahtar: string, baslik: string, rows: typeof ilgi, sag: ((r: typeof ilgi[number]) => string) | null, varsayilanAcik = false) => {
          if (rows.length === 0) return null;
          const gKey = `${g.key}-grp-${anahtar}`;
          const grpAcik = varsayilanAcik !== acikGrup.has(gKey);
          return (
            <View style={{ marginTop: 4 }}>
              <TouchableOpacity activeOpacity={0.6} onPress={() => setAcikGrup(prev => { const n = new Set(prev); n.has(gKey) ? n.delete(gKey) : n.add(gKey); return n; })} style={{ paddingVertical: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant }}>{grpAcik ? '▾' : '▸'} {baslik} ({rows.length})</Text>
              </TouchableOpacity>
              {grpAcik && (
                <View style={{ gap: 4, paddingLeft: 12 }}>
                  {rows.map(r => (
                    <TouchableOpacity key={r.id} activeOpacity={0.6} onPress={() => setPopupIlanId(r.id)} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                      <HareketFoto foto={r.ilan?.fotograflar?.[0]} w={56} h={42} />
                      <Text numberOfLines={1} style={{ flex: 1, fontSize: 11, color: Colors.onSurface }}>
                        {r.ilan?.portfoy_no ? <Text style={{ color: '#fca5a5', fontWeight: '700' }}>#{r.ilan.portfoy_no} </Text> : null}{r.ilan?.baslik ?? 'İlan'}
                      </Text>
                      {r.ilan ? <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant }}>₺{r.ilan.fiyat.toLocaleString('tr-TR')}</Text> : null}
                      {sag ? <Text style={{ fontSize: 11, fontWeight: '700', color: '#c4b5fd', minWidth: 40, textAlign: 'right' }}>{sag(r)}</Text> : null}
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          );
        };
        return (
          <View key={g.key} style={paylasimStyles.gecmisKartPaket}>
            <TouchableOpacity activeOpacity={0.7} onPress={togglePaket}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 12, color: '#b45309', transform: [{ rotate: acik ? '90deg' : '0deg' }] }}>▶</Text>
                <View style={paylasimStyles.chipAmber}><Text style={paylasimStyles.chipAmberText}>📋 Liste — {g.items.length} ilan</Text></View>
                <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>📅 {paylasimTarihGoster(g.date)}</Text>
                <TouchableOpacity onPress={() => { const t = g.items[0].paket_token; if (t) onPaketSil(t); }} hitSlop={8} style={{ marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: 'rgba(239,68,68,0.15)' }}>
                  <Text style={{ fontSize: 13 }}>🗑</Text>
                </TouchableOpacity>
              </View>
              {paketZ.length === 0 ? (
                <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant, marginTop: 4, marginLeft: 18 }}>Henüz açılmadı</Text>
              ) : (
                <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant, marginTop: 4, marginLeft: 18 }}>
                  📱 {paketZ.length} cihaz
                  {canliN > 0 ? <Text style={{ color: '#86efac', fontWeight: '700' }}> · 🟢 {canliN} şu an bakıyor</Text> : null}
                  {' · 🏠 '}<Text style={{ color: '#7dd3fc', fontWeight: '700' }}>{acilanSayi}</Text> ilanı açtı
                  {listedeGorulen > 0 ? <Text> · 👀 <Text style={{ color: '#c4b5fd', fontWeight: '700' }}>{listedeGorulen}</Text> ilana listede baktı</Text> : null}
                </Text>
              )}
            </TouchableOpacity>
            {acik && paketZ.length === 0 ? (
              <View style={{ marginTop: 6 }}>{kompaktGrup('hepsi', 'Gönderilen ilanlar', ilgi.filter(r => r.ilan), null, true)}</View>
            ) : null}
            {acik && paketZ.length > 0 && (
              <View style={{ marginTop: 8 }}>
                <View style={[paylasimStyles.periodGroup, { alignSelf: 'flex-start', marginBottom: 8 }]}>
                  {([['ilgi', `İlgi (${acilanlar.length})`], ['hareket', 'Hareket'], ['cihaz', `Cihazlar (${paketZ.length})`]] as const).map(([k, l]) => (
                    <TouchableOpacity key={k} onPress={() => setPaketSekme(prev => ({ ...prev, [g.key]: k }))} style={[paylasimStyles.periodChip, sekme === k && paylasimStyles.periodChipActive]}>
                      <Text style={[paylasimStyles.periodChipText, { fontSize: 12 }, sekme === k && paylasimStyles.periodChipTextActive]}>{l}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {selDevice ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: 6, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(59,130,246,0.5)', backgroundColor: 'rgba(59,130,246,0.12)', marginBottom: 8 }}>
                    <Text style={{ flex: 1, fontSize: 11, color: '#93c5fd' }}>📱 Sadece <Text style={{ fontWeight: '700' }}>{cihazEtiket(byDevice.get(selDevice)!)}</Text></Text>
                    <TouchableOpacity onPress={() => setPaketCihazFiltre(prev => ({ ...prev, [g.key]: null }))}><Text style={{ fontSize: 11, fontWeight: '700', color: '#93c5fd' }}>✕ Tüm cihazlar</Text></TouchableOpacity>
                  </View>
                ) : null}
                {sekme === 'ilgi' && (
                  <View style={{ gap: 6 }}>
                    {acilanlar.length === 0 ? <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }}>Hiç ilan açmadı{sadeceListe.length > 0 ? ' — sadece listede baktı' : ''}</Text> : null}
                    {acilanlar.map(r => (
                      <TouchableOpacity key={r.id} activeOpacity={0.7} onPress={() => setPopupIlanId(r.id)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 6, borderRadius: 8, borderWidth: 1, borderColor: r.canli ? 'rgba(134,239,172,0.6)' : Colors.outlineVariant, backgroundColor: r.canli ? 'rgba(34,197,94,0.08)' : Colors.surfaceContainer }}>
                        <HareketFoto foto={r.ilan?.fotograflar?.[0]} w={84} h={63} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
                            {r.ilan?.portfoy_no ? <View style={paylasimStyles.chipRedSmall}><Text style={paylasimStyles.chipRedTextSmall}>#{r.ilan.portfoy_no}</Text></View> : null}
                            <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, fontWeight: '600', color: Colors.onSurface }}>{r.ilan?.baslik ?? 'Silinmiş ilan'}</Text>
                          </View>
                          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 1 }}>
                            {r.ilan ? <Text style={{ fontSize: 11, color: Colors.primary, fontWeight: '700' }}>₺{r.ilan.fiyat.toLocaleString('tr-TR')}</Text> : null}
                            {!r.listede ? <Text style={{ fontSize: 9, fontWeight: '700', color: '#fcd34d', backgroundColor: 'rgba(245,158,11,0.18)', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3 }}>↪ listede yok · benzerden</Text> : null}
                            {r.ilan?.durum && r.ilan.durum !== 'Aktif' ? <Text style={{ fontSize: 9, color: '#fca5a5', backgroundColor: 'rgba(239,68,68,0.15)', paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3, fontWeight: '700' }}>{r.ilan.durum}</Text> : null}
                          </View>
                          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                            <Text style={{ fontSize: 11, color: '#7dd3fc', fontWeight: '700' }}>🏠 {r.acilis > 1 ? `${r.acilis} kez açtı` : 'açtı'} · {formatSure(r.sure)}</Text>
                            {r.gorunmeSn > 0 ? <Text style={{ fontSize: 11, color: '#c4b5fd', fontWeight: '600' }}>👀 listede {formatSure(r.gorunmeSn)}</Text> : null}
                            {!selDevice && r.cihaz > 1 ? <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>📱 {r.cihaz} cihaz</Text> : null}
                            {r.canli ? <Text style={{ fontSize: 11, color: '#86efac', fontWeight: '700' }}>🟢 şu an bakıyor</Text> : null}
                          </View>
                        </View>
                      </TouchableOpacity>
                    ))}
                    {kompaktGrup('liste', '👀 Açmadı, sadece listede gördü', sadeceListe, r => formatSure(r.gorunmeSn))}
                    {kompaktGrup('bakmadi', listedeGorulen > 0 ? '⚪ Hiç bakmadı' : '⚪ Açmadığı ilanlar', bakmadi, null)}
                  </View>
                )}
                {sekme === 'hareket' && gPaketToken ? (
                  <ZiyaretGecmisi oturumlari={oturumlari} kartLog={kartLog} paketToken={gPaketToken} deviceFiltre={selDevice} ilanBilgi={ilanBilgi} listeIds={listeIds} cihazEtiket={cihazEtiket} />
                ) : null}
                {sekme === 'cihaz' && (
                  <View style={{ gap: 4 }}>
                    {paketZ.length > 1 ? <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant }}>Cihaza dokun → İlgi ve Hareket sadece o cihaza göre gösterilir</Text> : null}
                    {paketZ.map(z => {
                      const sa = sonAktifText(z.son_aktif_at);
                      const secili = selDevice === z.device_id;
                      const secilebilir = paketZ.length > 1;
                      const oKey = `${g.key}-${z.device_id}`;
                      const oAcik = acikGrup.has(oKey);
                      // geliş = Hareket'teki ziyaret (5 dk boşluk = yeni geliş)
                      const gelisler = gPaketToken ? listeZiyaretleri(oturumlari, kartLog, gPaketToken, z.device_id) : [];
                      const cihazIlan = new Set(ziyaretler.filter(x => x.paket_token === gPaketToken && x.device_id === z.device_id && x.ilan_id).map(x => x.ilan_id)).size;
                      return (
                        <View key={z.device_id} style={{ padding: 6, borderRadius: 6, backgroundColor: secili ? 'rgba(59,130,246,0.15)' : Colors.surfaceContainer, borderWidth: 1, borderColor: secili ? '#3b82f6' : 'transparent' }}>
                          <TouchableOpacity activeOpacity={secilebilir ? 0.6 : 1} onPress={secilebilir ? () => setPaketCihazFiltre(prev => ({ ...prev, [g.key]: secili ? null : z.device_id })) : undefined}
                            style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.onSurface }}>📱 {cihazEtiket(z)}</Text>
                            <Text style={{ fontSize: 11, color: sa.canli ? '#86efac' : Colors.onSurfaceVariant, fontWeight: sa.canli ? '700' : '400' }}>{sa.canli ? '🟢 ' : ''}{sa.text}</Text>
                            <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>· Toplam {formatSure(z.toplam_sure_sn)}</Text>
                            <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>· 🏠 {cihazIlan} ilan</Text>
                          </TouchableOpacity>
                          {gelisler.length > 0 ? (
                            <TouchableOpacity activeOpacity={0.6} onPress={() => setAcikGrup(prev => { const n = new Set(prev); n.has(oKey) ? n.delete(oKey) : n.add(oKey); return n; })} style={{ marginTop: 3 }}>
                              <Text style={{ fontSize: 11, color: '#7dd3fc', fontWeight: '600' }}>{gelisler.length} kez geldi {oAcik ? '▾' : '▸'}</Text>
                            </TouchableOpacity>
                          ) : null}
                          {oAcik && (
                            <View style={{ gap: 2, marginTop: 3, paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: Colors.outlineVariant }}>
                              {gelisler.map(v => {
                                const vCanli = Date.now() - v.son < 8000;
                                const vIlan = v.adimlar.filter(a => a.tip === 'ilan').length;
                                return (
                                  <Text key={v.bas} style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>
                                    🕐 {paylasimTarihKisa(new Date(v.bas).toISOString())} · <Text style={{ color: vCanli ? '#86efac' : Colors.onSurfaceVariant, fontWeight: vCanli ? '700' : '400' }}>{vCanli ? '🟢 bakıyor' : formatSure(Math.max(0, Math.round((v.son - v.bas) / 1000)))}</Text> · {vIlan > 0 ? `🏠 ${vIlan} ilan açtı` : 'sadece listeye baktı'}
                                  </Text>
                                );
                              })}
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}
          </View>
        );
      })}
      <IlanDetayPopupModal ilanId={popupIlanId} onClose={() => setPopupIlanId(null)} />
    </View>
  );
}

function IlgiKutusu({ satirlar, cihazEtiket }: { satirlar: IlgiSatir[]; cihazEtiket: (c: IlgiCihaz) => string }) {
  const [tumu, setTumu] = useState(false);
  const [popupIlanId, setPopupIlanId] = useState<string | null>(null);
  if (satirlar.length === 0) return null;
  const liste = tumu ? satirlar : satirlar.slice(0, 5);
  const oz = ilgiOzet(satirlar);
  const enUzun = Math.max(1, ...satirlar.map(r => r.sure));
  return (
    <View style={{ borderWidth: 1, borderColor: 'rgba(251,146,60,0.4)', borderRadius: 10, padding: 10, gap: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface }}>🔥 İlgilenebileceği ilanlar</Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {([[oz.ilan, 'ilan açtı'], [oz.giris, 'giriş'], [sureYaz(oz.sure), 'toplam'], [oz.cihaz, 'cihaz']] as const).map(([d, l]) => (
          <View key={l} style={{ flex: 1, backgroundColor: Colors.surfaceContainerHigh, borderRadius: 8, paddingVertical: 6, alignItems: 'center' }}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface }}>{d}</Text>
            <Text style={{ fontSize: 10, color: Colors.onSurfaceVariant }}>{l}</Text>
          </View>
        ))}
      </View>
      {liste.map(r => {
        const iptal = r.ilan.durum === 'İptal';
        return (
          <TouchableOpacity key={r.ilan.id} activeOpacity={0.6} onPress={() => setPopupIlanId(r.ilan.id)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', opacity: iptal ? 0.5 : r.zayif ? 0.75 : 1 }}>
            <HareketFoto foto={r.ilan.fotograflar?.[0]} w={80} h={62} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: Colors.onSurface }}>{r.ilan.baslik}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#fca5a5' }}>₺{Number(r.ilan.fiyat ?? 0).toLocaleString('tr-TR')}{iptal ? ' · İptal' : ''}</Text>
              <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>{ilgiNeden(r)}</Text>
              {r.sure > 0 ? (
                <View style={{ height: 4, borderRadius: 2, backgroundColor: Colors.surfaceContainerHigh, marginVertical: 4 }}>
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: '#fb923c', width: `${Math.max(3, (r.sure / enUzun) * 100)}%` }} />
                </View>
              ) : null}
              <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>son: {ilgiSon(r.son)}{!r.zayif && r.listede > 0 ? ` · 👀 listede ${sureYaz(r.listede)}` : ''}</Text>
              {r.cihazlar.map(c => (
                <View key={c.device_id} style={{ flexDirection: 'row', gap: 6 }}>
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 11, color: Colors.onSurfaceVariant }}>📱 {cihazEtiket(c)}</Text>
                  <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>{c.giris} kez · {sureYaz(c.sure)}</Text>
                </View>
              ))}
            </View>
          </TouchableOpacity>
        );
      })}
      {satirlar.length > 5 ? (
        <TouchableOpacity onPress={() => setTumu(v => !v)} style={{ paddingVertical: 6, alignItems: 'center' }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: '#7dd3fc' }}>{tumu ? 'Daha az göster' : `Tümünü göster (${satirlar.length})`}</Text>
        </TouchableOpacity>
      ) : null}
      <IlanDetayPopupModal ilanId={popupIlanId} onClose={() => setPopupIlanId(null)} />
    </View>
  );
}

function IlanDetayPopupModal({ ilanId, onClose }: { ilanId: string | null; onClose: () => void }) {
  const [ilan, setIlan] = useState<Ilan | null>(null);
  const [ozellikler, setOzellikler] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [aktifFoto, setAktifFoto] = useState(0);

  useEffect(() => {
    if (!ilanId) return;
    let cancelled = false;
    setLoading(true); setIlan(null); setOzellikler([]); setAktifFoto(0);
    (async () => {
      const { data } = await supabase.from('ilanlar').select('*').eq('id', ilanId).single();
      if (cancelled) return;
      if (data) setIlan(data as Ilan);
      const { data: ozData } = await supabase.from('ilan_ozellikler').select('ozellikler!inner(ad)').eq('ilan_id', ilanId);
      if (cancelled) return;
      setOzellikler((ozData ?? []).map((r: any) => r.ozellikler?.ad).filter(Boolean));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [ilanId]);

  const fotolar = ilan?.fotograflar ?? [];
  const lokasyon = ilan ? [ilan.mahalle, ilan.ilce, ilan.konum].filter(Boolean).join(', ') : '';
  const detaylar = ilan ? ([
    ilan.portfoy_no && { label: 'Portföy No', value: String(ilan.portfoy_no) },
    ilan.kategori && { label: 'Kategori', value: ilan.kategori },
    ilan.tip && { label: 'Tip', value: ilan.tip },
    ilan.metrekare && { label: 'Net m²', value: `${ilan.metrekare} m²` },
    ilan.brut_metrekare && { label: 'Brüt m²', value: `${ilan.brut_metrekare} m²` },
    ilan.oda_sayisi && { label: 'Oda Sayısı', value: String(ilan.oda_sayisi) },
    ilan.banyo_sayisi != null && Number(ilan.banyo_sayisi) > 0 && { label: 'Banyo Sayısı', value: String(ilan.banyo_sayisi) },
    ilan.bina_yasi && { label: 'Bina Yaşı', value: String(ilan.bina_yasi) },
    ilan.kat_sayisi && { label: 'Kat Sayısı', value: String(ilan.kat_sayisi) },
    ilan.bulundugu_kat && { label: 'Bulunduğu Kat', value: String(ilan.bulundugu_kat) },
    lokasyon && { label: 'Konum', value: lokasyon },
  ].filter(Boolean) as { label: string; value: string }[]) : [];

  return (
    <Modal visible={!!ilanId} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: Colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '92%', overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderBottomWidth: 1, borderBottomColor: Colors.outlineVariant }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant, letterSpacing: 0.5 }}>İLAN DETAYI{ilan?.portfoy_no ? ` • ${ilan.portfoy_no}` : ''}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {ilan ? (
                <TouchableOpacity onPress={() => { const id = ilan.id; onClose(); router.push(`/ilan/${id}` as any); }} style={{ backgroundColor: '#E53935', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>İlana Git →</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={onClose} style={{ width: 32, height: 32, backgroundColor: Colors.surfaceContainerHigh, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 18, fontWeight: '700', color: Colors.onSurface }}>×</Text>
              </TouchableOpacity>
            </View>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            {loading ? (
              <ActivityIndicator color={Colors.primary} style={{ paddingVertical: 40 }} />
            ) : !ilan ? (
              <Text style={{ textAlign: 'center', color: Colors.onSurfaceVariant, paddingVertical: 40 }}>İlan bulunamadı.</Text>
            ) : (
              <>
                {fotolar.length > 0 ? (
                  <View style={{ marginBottom: 16 }}>
                    <View style={{ width: '100%', aspectRatio: 4 / 3, backgroundColor: '#000', borderRadius: 12, overflow: 'hidden' }}>
                      <R2Image source={fotolar[aktifFoto]} style={{ width: '100%', height: '100%' } as any} resizeMode="cover" size="md" />
                      {fotolar.length > 1 ? (
                        <View style={{ position: 'absolute', bottom: 10, right: 10, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{aktifFoto + 1} / {fotolar.length}</Text>
                        </View>
                      ) : null}
                    </View>
                    {fotolar.length > 1 ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                        {fotolar.map((f, i) => (
                          <TouchableOpacity key={i} onPress={() => setAktifFoto(i)} style={{ width: 72, height: 54, borderRadius: 8, overflow: 'hidden', marginRight: 6, borderWidth: 2, borderColor: i === aktifFoto ? '#E53935' : 'transparent', opacity: i === aktifFoto ? 1 : 0.65 }}>
                            <R2Image source={f} style={{ width: '100%', height: '100%' } as any} resizeMode="cover" size="sm" />
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    ) : null}
                  </View>
                ) : null}

                {ilan.tip ? <Text style={{ alignSelf: 'flex-start', fontSize: 10, fontWeight: '700', color: '#fff', backgroundColor: '#1a1b21', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 4, letterSpacing: 0.5, marginBottom: 8, overflow: 'hidden' }}>{ilan.tip.toUpperCase()}</Text> : null}
                <Text style={{ fontSize: 19, fontWeight: '700', color: Colors.onSurface, marginBottom: 6 }}>{ilan.baslik}</Text>
                {lokasyon ? <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, marginBottom: 10 }}>📍 {lokasyon}</Text> : null}
                <Text style={{ fontSize: 22, fontWeight: '700', color: Colors.onSurface, marginBottom: 16 }}>₺{Number(ilan.fiyat).toLocaleString('tr-TR')}</Text>

                {detaylar.length > 0 ? (
                  <View style={{ backgroundColor: 'rgba(34,197,94,0.08)', borderWidth: 1.5, borderColor: 'rgba(34,197,94,0.3)', borderRadius: 12, paddingHorizontal: 14, marginBottom: 16 }}>
                    {detaylar.map(({ label, value }, i) => (
                      <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 10, borderBottomWidth: i < detaylar.length - 1 ? 1 : 0, borderBottomColor: 'rgba(255,255,255,0.08)' }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface }}>{label}</Text>
                        <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, flexShrink: 1, textAlign: 'right' }}>{value}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {ozellikler.length > 0 ? (
                  <View style={{ backgroundColor: Colors.surfaceContainerHigh, borderRadius: 10, padding: 14, marginBottom: 16 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: Colors.onSurfaceVariant, letterSpacing: 0.5, marginBottom: 10 }}>ÖZELLİKLER</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {ozellikler.map(o => (
                        <View key={o} style={{ backgroundColor: 'rgba(34,197,94,0.12)', borderWidth: 1, borderColor: 'rgba(34,197,94,0.3)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: '#4ade80' }}>✓ {o}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {ilan.musteri_aciklamasi ? (
                  <View style={{ backgroundColor: Colors.surfaceContainerHigh, borderRadius: 10, padding: 14, marginBottom: 16 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: Colors.onSurfaceVariant, letterSpacing: 0.5, marginBottom: 8 }}>MÜŞTERİYE GÖSTERİLEN AÇIKLAMA</Text>
                    <Text style={{ fontSize: 13, color: Colors.onSurface, lineHeight: 20 }}>{ilan.musteri_aciklamasi}</Text>
                  </View>
                ) : null}

                {ilan.aciklama ? (
                  <View style={{ backgroundColor: 'rgba(245,158,11,0.1)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.3)', borderRadius: 10, padding: 14 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#fbbf24', letterSpacing: 0.5, marginBottom: 8 }}>📝 NOTLAR (SADECE SEN GÖRÜYORSUN)</Text>
                    <Text style={{ fontSize: 13, color: Colors.onSurface, lineHeight: 20 }}>{ilan.aciklama}</Text>
                  </View>
                ) : null}
                <View style={{ height: 20 }} />
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const paylasimStyles = StyleSheet.create({
  box: { backgroundColor: 'rgba(59,130,246,0.10)', borderWidth: 1, borderColor: 'rgba(96,165,250,0.4)', borderRadius: Radius.lg, padding: 14, marginTop: Spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  baslik: { fontSize: 13, fontWeight: '700', color: '#93c5fd', letterSpacing: 0.3 },
  headerOk: { fontSize: 12, color: '#93c5fd' },
  bolumBaslik: { fontSize: 13, fontWeight: '700', color: Colors.onSurface },
  tokenKart: { borderWidth: 1, borderRadius: 10, padding: 12 },
  tokenBtnPrimary: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#2563eb', borderRadius: 6 },
  tokenBtnPrimaryText: { fontSize: 12, color: '#fff', fontWeight: '700' },
  tokenBtnDanger: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(239,68,68,0.5)', backgroundColor: 'rgba(239,68,68,0.1)' },
  tokenBtnDangerText: { fontSize: 12, color: '#fca5a5', fontWeight: '700' },
  linkMiniBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, backgroundColor: Colors.surfaceContainerHigh },
  linkMiniBtnText: { fontSize: 12, fontWeight: '600', color: Colors.onSurfaceVariant },
  timelineKart: { backgroundColor: Colors.surfaceContainerLowest, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 10, padding: 10 },
  periodGroup: { flexDirection: 'row', backgroundColor: Colors.surfaceContainerHigh, padding: 3, borderRadius: 7, gap: 2 },
  periodChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 5 },
  periodChipActive: { backgroundColor: Colors.surfaceContainerHighest },
  periodChipText: { fontSize: 11, fontWeight: '700', color: Colors.onSurfaceVariant },
  periodChipTextActive: { color: Colors.onSurface },
  gecmisKartSingle: { backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 10, padding: 10 },
  gecmisKartPaket: { backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: 'rgba(245,158,11,0.5)', borderRadius: 10, padding: 10 },
  chipBlue: { backgroundColor: 'rgba(59,130,246,0.18)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  chipBlueText: { fontSize: 10, fontWeight: '700', color: '#93c5fd' },
  chipGreen: { backgroundColor: 'rgba(34,197,94,0.18)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  chipGreenText: { fontSize: 10, fontWeight: '700', color: '#86efac' },
  chipRed: { backgroundColor: 'rgba(229,57,53,0.18)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  chipRedText: { fontSize: 10, fontWeight: '700', color: '#fca5a5' },
  chipRedSmall: { backgroundColor: 'rgba(229,57,53,0.18)', paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3 },
  chipRedTextSmall: { fontSize: 9, fontWeight: '700', color: '#fca5a5' },
  chipAmber: { backgroundColor: 'rgba(245,158,11,0.18)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 },
  chipAmberText: { fontSize: 11, fontWeight: '700', color: '#fcd34d' },
  chipGray: { backgroundColor: Colors.surfaceContainerHigh, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  chipGrayText: { fontSize: 10, color: Colors.onSurfaceVariant },
  cihazListe: { backgroundColor: Colors.surfaceContainer, padding: 8, borderRadius: 6, gap: 3, marginTop: 6 },
});

const gorevStyles = StyleSheet.create({
  box: { backgroundColor: 'rgba(34,197,94,0.12)', borderWidth: 1, borderColor: 'rgba(134,239,172,0.5)', borderRadius: Radius.lg, padding: 14, marginTop: Spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  baslik: { fontSize: 13, fontWeight: '700', color: '#86efac', letterSpacing: 0.3 },
  ekleBtn: { paddingHorizontal: 10, paddingVertical: 4, backgroundColor: '#16a34a', borderRadius: Radius.sm },
  ekleBtnText: { fontSize: 12, color: '#fff', fontWeight: '600' },
  form: { marginBottom: 8 },
  input: { backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: 'rgba(134,239,172,0.5)', borderRadius: Radius.sm, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: Colors.onSurface },
  kaydetBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#16a34a', borderRadius: Radius.sm },
  kaydetBtnText: { fontSize: 12, color: '#fff', fontWeight: '600' },
  iptalBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.sm },
  iptalBtnText: { fontSize: 12, color: Colors.onSurfaceVariant },
  satir: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: 'rgba(34,197,94,0.4)' },
  satirTamamlandi: { opacity: 0.6 },
  checkbox: { paddingTop: 2 },
  checkboxBox: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: '#86efac', backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  checkboxBoxOn: { backgroundColor: '#16a34a', borderColor: '#16a34a' },
  checkboxTick: { color: '#fff', fontSize: 13, fontWeight: '800', lineHeight: 15 },
  satirBaslik: { fontSize: 13, fontWeight: '600', color: Colors.onSurface },
  satirBaslikTamamlandi: { textDecorationLine: 'line-through', color: Colors.onSurfaceVariant },
  satirAciklama: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 },
  satirTarih: { fontSize: 11, color: '#16a34a', marginTop: 3 },
  menuBtn: { paddingHorizontal: 6 },
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: Spacing.lg, gap: Spacing.sm, paddingBottom: 32 },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md,
    borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow,
  },
  geri: { fontSize: 22, color: Colors.onSurface },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '600', color: Colors.onSurface },
  headerActions: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
  duzenleBtn: { backgroundColor: Colors.primaryFixed, borderRadius: Radius.full, paddingHorizontal: 10, paddingVertical: 6 },
  duzenleBtnText: { fontSize: 12, color: Colors.primary, fontWeight: '600' },
  silBtn: { backgroundColor: 'rgba(239,68,68,0.15)', borderRadius: Radius.full, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  silBtnText: { fontSize: 14 },
  linkBtn: { backgroundColor: Colors.primaryFixed, borderRadius: Radius.full, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  linkBtnText: { fontSize: 14 },
  saatBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: Radius.full, borderWidth: 1.5, borderColor: Colors.outline, backgroundColor: Colors.surface },
  saatBtnAktif: { borderColor: Colors.primary, backgroundColor: Colors.primaryFixed },
  saatBtnText: { fontSize: 12, fontWeight: '600', color: Colors.onSurfaceVariant },
  saatBtnTextAktif: { color: Colors.primary },

  profilBox: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: Radius.xl, padding: Spacing.lg,
  },
  avatar: { width: 56, height: 56, borderRadius: Radius.full, backgroundColor: Colors.primaryFixed, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: Colors.primary, fontWeight: '700', fontSize: 20 },
  profilAd: { fontSize: 16, fontWeight: '700', color: Colors.onSurface },
  profilTelefon: { fontSize: 13, color: Colors.primary },
  profilEmail: { fontSize: 13, color: Colors.onSurfaceVariant },
  durumBadge: { borderRadius: Radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  durumBadgeText: { fontSize: 11, fontWeight: '700' },

  infoBox: { backgroundColor: Colors.surfaceContainerLowest, borderRadius: Radius.xl, overflow: 'hidden' },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.lg, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow },
  infoLabel: { fontSize: 13, color: Colors.onSurfaceVariant },
  infoDeger: { fontSize: 13, fontWeight: '600', color: Colors.onSurface },

  sectionTitle: { fontSize: 16, fontWeight: '700', color: Colors.onSurface },
  eslesBtn: { backgroundColor: Colors.primaryFixed, borderRadius: Radius.full, paddingHorizontal: 12, paddingVertical: 6 },
  eslesBtnText: { fontSize: 12, color: Colors.primary, fontWeight: '700' },

  eslesGosterBtn: { backgroundColor: Colors.primary, paddingVertical: 14, borderRadius: Radius.md, alignItems: 'center', marginTop: Spacing.md, marginBottom: Spacing.sm },
  eslesGosterText: { color: '#fff', fontWeight: '700', fontSize: 15 },

  ilanKartWrap: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  ilanKart: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.surfaceContainerLowest, borderRadius: Radius.lg,
    overflow: 'hidden', gap: Spacing.sm,
    shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  elleBadge: { backgroundColor: Colors.primaryFixed, borderRadius: Radius.full, paddingHorizontal: 6, paddingVertical: 2 },
  elleBadgeText: { fontSize: 10, color: Colors.primary, fontWeight: '700' },
  zatenBadge: { backgroundColor: 'rgba(234,179,8,0.18)', borderRadius: Radius.full, paddingHorizontal: 6, paddingVertical: 2 },
  zatenBadgeText: { fontSize: 10, color: '#fcd34d', fontWeight: '700' },
  iptalBtn: { width: 32, height: 32, borderRadius: Radius.full, backgroundColor: 'rgba(239,68,68,0.15)', alignItems: 'center', justifyContent: 'center' },
  iptalBtnText: { fontSize: 14, color: '#ef4444' },
  ilanFoto: { width: 64, height: 64 },
  ilanFotoPlaceholder: { width: 64, height: 64, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' },
  ilanBaslik: { fontSize: 14, fontWeight: '600', color: Colors.onSurface },
  ilanKonum: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 },
  ilanFiyat: { fontSize: 14, fontWeight: '700', color: Colors.primary, paddingRight: Spacing.md },

  satir: { flexDirection: 'row', gap: Spacing.sm },
  inputContainer: { gap: 6 },
  label: { fontSize: 12, fontWeight: '600', color: Colors.onSurfaceVariant },
  input: { backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: 8, fontSize: 13, color: Colors.onSurface },
  dateBtn: { backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dateBtnText: { fontSize: 13, color: Colors.onSurface },
  textarea: { minHeight: 70, paddingTop: 8 },
  durumRow: { flexDirection: 'row', gap: Spacing.sm },
  durumBtn: { flex: 1, backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.full, paddingVertical: 7, alignItems: 'center' },
  durumBtnAktif: { backgroundColor: Colors.primary },
  durumBtnText: { fontSize: 12, fontWeight: '600', color: Colors.onSurfaceVariant },
  durumBtnTextAktif: { color: '#fff' },

  emptyBox: { backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, padding: Spacing.xl, alignItems: 'center' },
  emptyText: { color: Colors.onSurfaceVariant, fontSize: 14 },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radius.full, backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: Colors.outline },
  chipActive: { backgroundColor: Colors.primaryFixed, borderColor: Colors.primary },
  chipHaric: { backgroundColor: 'rgba(239,68,68,0.15)', borderColor: '#ef4444' },
  chipText: { fontSize: 12, color: Colors.onSurfaceVariant, fontWeight: '500' },
  chipTextActive: { color: Colors.primary, fontWeight: '700' },
  chipHaricText: { color: '#fca5a5', fontWeight: '600', textDecorationLine: 'line-through' },

  secimBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: 8 },
  secimBtnText: { fontSize: 13, color: Colors.onSurface },
  secimBtnPlaceholder: { fontSize: 13, color: Colors.outline },
  secimChevron: { fontSize: 20, color: Colors.onSurfaceVariant },
  mahalleSatir: { flexDirection: 'row', gap: Spacing.sm, marginTop: 6, alignItems: 'center' },
  temizleBtn: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full, backgroundColor: Colors.surfaceContainerLow },
  temizleBtnText: { fontSize: 13, color: Colors.onSurfaceVariant },
  konumChip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Colors.primaryFixed, borderRadius: Radius.lg, paddingHorizontal: Spacing.lg, paddingVertical: 10, marginBottom: 6 },
  konumChipText: { fontSize: 14, color: Colors.primary, flex: 1 },
  konumChipSil: { fontSize: 14, color: Colors.primary, paddingLeft: 8 },
  konumBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: 10, borderWidth: 1, borderColor: 'transparent' },
  konumBoxAktif: { backgroundColor: Colors.primaryFixed, borderColor: Colors.primary },
  konumBoxText: { fontSize: 13, color: Colors.onSurfaceVariant, flex: 1 },
  konumBoxTextAktif: { color: Colors.primary, fontWeight: '600' },
  konumBoxChevron: { fontSize: 14, color: Colors.onSurfaceVariant },
  listeGrupBaslik: { fontSize: 11, fontWeight: '700', color: Colors.onSurfaceVariant, paddingHorizontal: Spacing.xl, paddingVertical: 6, backgroundColor: Colors.surfaceContainerLow, textTransform: 'uppercase', letterSpacing: 0.5 },
  konumCheckbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: Colors.outlineVariant, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  konumCheckboxAktif: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  konumCheckboxTick: { color: '#fff', fontSize: 12, fontWeight: '700' },

  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalDimmer: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalPanel: { backgroundColor: Colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '75%' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow },
  modalKapat: { fontSize: 20, color: Colors.onSurface, width: 32 },
  modalBaslik: { fontSize: 16, fontWeight: '700', color: Colors.onSurface },
  modalSearch: { margin: Spacing.md, backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, paddingHorizontal: Spacing.lg, paddingVertical: 10, fontSize: 14, color: Colors.onSurface },
  modalItem: { paddingHorizontal: Spacing.xl, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerLow, flexDirection: 'row', alignItems: 'center', gap: 10 },
  modalItemText: { fontSize: 15, color: Colors.onSurface },
  sectionHeader: { backgroundColor: Colors.surfaceContainerLow, paddingVertical: 8, paddingHorizontal: Spacing.xl },
  sectionHeaderText: { fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant, textTransform: 'uppercase', letterSpacing: 0.5 },
  modalItemBaslik: { fontSize: 14, fontWeight: '600', color: Colors.onSurface },
  modalItemAlt: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 },
  modalBosTxt: { textAlign: 'center', color: Colors.onSurfaceVariant, fontSize: 13, padding: Spacing.xl },
  modalFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.surfaceContainerLow, backgroundColor: Colors.surface },

  secimKutucuk: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  eslesBulkBtn: { backgroundColor: Colors.primary, borderRadius: Radius.full, paddingHorizontal: 16, paddingVertical: 9 },
  eslesBulkBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },

  etiketInputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.md, paddingHorizontal: Spacing.md, width: 80 },
  etiketHash: { fontSize: 15, fontWeight: '700', color: Colors.primary, marginRight: 1 },
  etiketInput: { flex: 1, paddingVertical: 8, fontSize: 13, color: Colors.onSurface },
  etiketBadge: { backgroundColor: Colors.primaryFixed, borderRadius: Radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  etiketBadgeText: { fontSize: 11, fontWeight: '700', color: Colors.primary },

  notlarBox: { backgroundColor: 'rgba(234,179,8,0.10)', borderWidth: 1, borderColor: 'rgba(234,179,8,0.4)', borderRadius: Radius.lg, padding: 14, marginTop: Spacing.sm },
  notlarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  notlarBaslik: { fontSize: 13, fontWeight: '700', color: '#fcd34d', letterSpacing: 0.3 },
  notEkleBtn: { backgroundColor: '#92400e', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
  notEkleBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  notForm: { backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: 'rgba(234,179,8,0.4)', borderRadius: 8, padding: 10, marginBottom: 8 },
  notInput: { borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: Colors.onSurface, backgroundColor: Colors.surfaceContainerLow },
  notKaydetBtn: { backgroundColor: '#92400e', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  notKaydetBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  notIptalBtn: { backgroundColor: 'transparent', borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 8 },
  notIptalBtnText: { color: Colors.onSurfaceVariant, fontSize: 12, fontWeight: '600' },
  notSatir: { backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(234,179,8,0.4)', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 4, gap: 4 },
  notSatirHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  notTarih: { fontSize: 11, fontWeight: '700', color: '#fcd34d' },
  notIcerik: { fontSize: 13, color: '#fde68a', lineHeight: 18 },
  notTelLink: { color: '#60a5fa', textDecorationLine: 'underline', fontWeight: '700' },
  notIcon: { padding: 2 },
});
