import { useEffect, useState, useCallback, useMemo } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator,
  TextInput, Modal, Alert, RefreshControl, Linking,
} from 'react-native';
import { router } from 'expo-router';
import { supabase } from '../lib/supabase';
import { KaynakSonuc } from '../components/KaynakSecici';
import { MusteriSatir, useReklamListe, type ReklamMusteri } from '../components/ReklamMusteri';
import TelefonInput from '../components/TelefonInput';
import { VARSAYILAN_TELEFON_KODU, ayirTelefon, birlestirTelefon, normalizeNumara } from '../constants/telefonKodlari';
import { Colors, Radius, Spacing } from '../constants/theme';

type Kisi = {
  id: string;
  grup: string;
  isim: string | null;
  soyisim: string | null;
  telefon: string;
  notlar: string | null;
  created_at: string;
};

type MetaDurum = { liste: string; aktif: boolean; son_hata: string | null };
type Sekme = 'arayan' | 'alan' | 'gosterme' | 'sonuc';
const kucuk = (t: string) => t.toLocaleLowerCase('tr');

const SAYFA = 30; // kaydırdıkça eklenen kişi sayısı
const HAZIR_GRUPLAR = ['Emlakçı', 'Yakın Çevre', 'Diğer'];
const adSoyad = (k: Kisi) => [k.isim, k.soyisim].filter(Boolean).join(' ');

export default function ReklamHaricScreen() {
  const [kayitlar, setKayitlar] = useState<Kisi[]>([]);
  const [search, setSearch] = useState('');
  const [yuklemeHata, setYuklemeHata] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [yenile, setYenile] = useState(0);
  const [sekme, setSekme] = useState<Sekme>('arayan');
  const [suz, setSuz] = useState('Hepsi');
  const [soruAcik, setSoruAcik] = useState(false);
  const [limit, setLimit] = useState(SAYFA);
  const { liste, mesgul, hata: listeHata, yaz } = useReklamListe(yenile);

  const [modal, setModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [grup, setGrup] = useState('');
  const [isim, setIsim] = useState('');
  const [soyisim, setSoyisim] = useState('');
  const [telKod, setTelKod] = useState(VARSAYILAN_TELEFON_KODU);
  const [telNumara, setTelNumara] = useState('');
  const [hata, setHata] = useState('');
  const [meta, setMeta] = useState<MetaDurum[]>([]);
  const [notlar, setNotlar] = useState('');
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => { fetchKayitlar(); }, []);

  const fetchKayitlar = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const hepsi: Kisi[] = [];
    for (let bas = 0; ; bas += 1000) {
      const { data, error } = await supabase.from('reklam_haric')
        .select('id, grup, isim, soyisim, telefon, notlar, created_at')
        .eq('user_id', user.id)
        .order('grup').order('isim').order('id')
        .range(bas, bas + 999);
      if (error) { setYuklemeHata(true); setLoading(false); return; }
      hepsi.push(...((data ?? []) as Kisi[]));
      if ((data ?? []).length < 1000) break;
    }
    const { data: durum } = await supabase.from('reklam_meta_durum')
      .select('liste, aktif, son_hata').eq('user_id', user.id);
    setYuklemeHata(false);
    setKayitlar(hepsi);
    setMeta((durum as MetaDurum[] | null) ?? []);
    setLoading(false);
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setYenile(n => n + 1);
    await fetchKayitlar();
    setRefreshing(false);
  }, [fetchKayitlar]);

  const gruplar = useMemo(() => Array.from(new Set(kayitlar.map(k => k.grup))).sort((a, b) => a.localeCompare(b, 'tr')), [kayitlar]);

  function acModal(k?: Kisi) {
    const tel = ayirTelefon(k?.telefon);
    setEditId(k?.id ?? null);
    setGrup(k?.grup ?? 'Emlakçı');
    setIsim(k?.isim ?? '');
    setSoyisim(k?.soyisim ?? '');
    setTelKod(tel.kod);
    setTelNumara(tel.numara);
    setNotlar(k?.notlar ?? '');
    setHata('');
    setModal(true);
  }

  async function kaydet() {
    const telefon = birlestirTelefon(telKod, telNumara);
    if (!telefon || !/^\+[0-9]{8,15}$/.test(telefon) || (telKod === '+90' && telefon.length !== 13)) { setHata('Telefon numarası eksik veya hatalı.'); return; }
    const ayni = kayitlar.find(k => k.telefon === telefon && k.id !== editId);
    if (ayni) { setHata(`Bu numara zaten listede: ${adSoyad(ayni) || ayni.grup}`); return; }
    setHata('');
    setKaydediliyor(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setKaydediliyor(false); return; }
    const payload = {
      grup: grup.trim() || 'Emlakçı',
      isim: isim.trim() || null,
      soyisim: soyisim.trim() || null,
      telefon,
      notlar: notlar.trim() || null,
    };
    const { error } = editId
      ? await supabase.from('reklam_haric').update(payload).eq('id', editId)
      : await supabase.from('reklam_haric').insert({ ...payload, user_id: user.id });
    setKaydediliyor(false);
    if (error) { setHata(error.code === '23505' ? 'Bu numara zaten listede.' : 'Kaydedilemedi, tekrar dene.'); return; }
    setModal(false);
    fetchKayitlar();
  }

  function silSor(k: Kisi) {
    Alert.alert('Sil', `${adSoyad(k) || 'Kayıt'} silinsin mi?`, [
      { text: 'İptal', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('reklam_haric').delete().eq('id', k.id);
        if (error) { Alert.alert('Silinemedi', 'Tekrar dene.'); return; }
        setKayitlar(prev => prev.filter(x => x.id !== k.id));
      } },
    ]);
  }

  const q = kucuk(search.trim());
  const qTel = /^[\d\s()+-]+$/.test(q) ? normalizeNumara('+90', q) : '';
  const uyar = (yazi: string, telefon: string | null) => !q || kucuk(yazi).includes(q) || (!!qTel && !!telefon?.includes(qTel));
  const musteriUyar = (m: ReklamMusteri) => uyar(`${m.ad} #${m.etiket ?? ''}`, m.telefon);
  const secenekler = Array.from(new Set([...HAZIR_GRUPLAR, ...gruplar]));

  const tum = liste ?? [];
  const arayan = tum.filter(m => m.aktif && (m.villa || m.daire));
  const alan = tum.filter(m => m.aldi && (m.villa || m.daire));
  const gosterme = tum.filter(m => m.gosterme);
  const turSorusu = tum.filter(m => m.belirsiz && (sekme === 'alan' ? m.aldi : m.aktif));
  const aldiSorusu = sekme === 'alan' ? tum.filter(m => m.aday) : [];
  const soruSayisi = sekme === 'arayan' || sekme === 'alan' ? turSorusu.length + aldiSorusu.length : 0;

  const sekmeler: { key: Sekme; ad: string; sayi?: number }[] = [
    { key: 'arayan', ad: '🔎 Arayanlar', sayi: arayan.length },
    { key: 'alan', ad: '💰 Satın alanlar', sayi: alan.length },
    { key: 'gosterme', ad: '🚫 Gösterme', sayi: gosterme.length + kayitlar.length },
    { key: 'sonuc', ad: '📊 Sonuçlar' },
  ];
  const aciklama = {
    arayan: 'Durumu Aktif olup villa ya da daire arayan müşterilerin.',
    alan: 'Ev almış müşterilerin. Reklamını görmezler, onlara benzeyenleri bulmak için kullanılır.',
    gosterme: 'Reklamını görmeyecek kişiler. Müşteri eklemek için: Müşteriler → ☑ Seç.',
    sonuc: 'Müşterilerin nereden geldi, ne oldu.',
  }[sekme];

  const kaynak = sekme === 'alan' ? alan : arayan;
  const suzgecler: { ad: string; sayi: number }[] = sekme === 'gosterme'
    ? [{ ad: 'Hepsi', sayi: gosterme.length + kayitlar.length }, { ad: 'Müşterilerim', sayi: gosterme.length }, ...gruplar.map(g => ({ ad: g, sayi: kayitlar.filter(k => k.grup === g).length }))]
    : [{ ad: 'Hepsi', sayi: kaynak.length }, { ad: 'Villa', sayi: kaynak.filter(m => m.villa).length }, { ad: 'Daire', sayi: kaynak.filter(m => m.daire).length }];
  const suzgec = suzgecler.some(f => f.ad === suz) ? suz : 'Hepsi'; // son kişi silinince grup kaybolabilir

  const musteriler = sekme === 'gosterme'
    ? (suzgec === 'Hepsi' || suzgec === 'Müşterilerim' ? gosterme : []).filter(musteriUyar)
    : kaynak.filter(m => (suzgec === 'Hepsi' || (suzgec === 'Villa' ? m.villa : m.daire)) && musteriUyar(m));
  const kisiler = sekme === 'gosterme' && suzgec !== 'Müşterilerim'
    ? kayitlar.filter(k => (suzgec === 'Hepsi' || k.grup === suzgec) && uyar(`${k.grup} ${adSoyad(k)} ${k.notlar ?? ''}`, k.telefon))
    : [];
  const toplam = musteriler.length + kisiler.length;

  const metaHata = meta.find(d => d.son_hata)?.son_hata;
  const metaBagli = meta.some(d => d.aktif);
  function sekmeSec(k: Sekme) { setSekme(k); setSuz('Hepsi'); setSoruAcik(false); setLimit(SAYFA); }


  // Listenin sonuna yaklaşınca sıradaki parçayı ekle
  function kaydirildi(kalan: number) {
    if (kalan < 400 && toplam > limit) setLimit(l => l + SAYFA);
  }

  const kaydetDisabled = kaydediliyor || !telNumara;

  if (loading || (!liste && !listeHata)) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}><ActivityIndicator color={Colors.primary} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backBtnText}>‹</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>📣 Reklam</Text>
          <Text style={{ fontSize: 12, fontWeight: '600', marginTop: 2, color: metaHata ? '#f87171' : metaBagli ? '#22c55e' : Colors.onSurfaceVariant }}>
            {metaHata ? "⚠️ Meta'ya gönderilemedi" : metaBagli ? "● Meta'ya bağlı" : 'Meta bağlantısı beklemede'}
          </Text>
        </View>
        {sekme === 'gosterme' && (
          <TouchableOpacity onPress={() => acModal()} style={styles.addBtn}>
            <Text style={styles.addBtnText}>＋ Kişi ekle</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: Spacing.lg, gap: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        onScroll={({ nativeEvent: e }) => kaydirildi(e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height)}
      >
        {metaHata ? <Text style={{ fontSize: 12, color: '#f87171' }}>{metaHata}</Text> : null}

        {/* Sekmeler (2×2) */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {sekmeler.map(t => {
            const secili = sekme === t.key;
            return (
              <TouchableOpacity key={t.key} onPress={() => sekmeSec(t.key)}
                style={{ flexGrow: 1, flexBasis: '45%', alignItems: 'center', paddingVertical: 11, borderRadius: Radius.lg, borderWidth: 1.5, borderColor: secili ? Colors.primary : 'transparent', backgroundColor: secili ? Colors.surfaceContainerHigh : Colors.surfaceContainerLow }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: secili ? Colors.onSurface : Colors.onSurfaceVariant }}>{t.ad}{t.sayi !== undefined ? `  ${t.sayi}` : ''}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{aciklama}</Text>
        {listeHata ? <Text style={{ fontSize: 13, color: '#f87171' }}>{listeHata}</Text> : null}

        {sekme !== 'sonuc' && <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {suzgecler.map(f => {
              const secili = suzgec === f.ad;
              return (
                <TouchableOpacity key={f.ad} onPress={() => { setSuz(f.ad); setLimit(SAYFA); }}
                  style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: Radius.full, backgroundColor: secili ? Colors.primary : Colors.surfaceContainerHigh }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: secili ? '#fff' : Colors.onSurface }}>{f.ad} {f.sayi}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, paddingHorizontal: 12 }}>
            <Text style={{ fontSize: 14, color: Colors.onSurfaceVariant, marginRight: 6 }}>🔍</Text>
            <TextInput style={{ flex: 1, fontSize: 14, color: Colors.onSurface, paddingVertical: 10 }} placeholder="İsim ya da telefon ara" placeholderTextColor={Colors.outlineVariant}
              value={search} onChangeText={t => { setSearch(t); setLimit(SAYFA); }} autoCapitalize="none" returnKeyType="search" />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}><Text style={{ fontSize: 16, color: Colors.onSurfaceVariant }}>×</Text></TouchableOpacity>
            )}
          </View>
        </>}

        {/* Senden cevap bekleyenler */}
        {soruSayisi > 0 && (
          <View style={{ borderWidth: 1, borderColor: 'rgba(251,191,36,0.5)', borderRadius: Radius.lg, overflow: 'hidden' }}>
            <TouchableOpacity onPress={() => setSoruAcik(a => !a)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, backgroundColor: 'rgba(251,191,36,0.12)' }}>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: '#fbbf24' }}>⚠️ {sekme === 'arayan' ? `${soruSayisi} kişinin ne aradığı belli değil` : `${soruSayisi} kişi için cevabın bekleniyor`}</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#fbbf24' }}>{soruAcik ? 'Kapat ▴' : 'Cevapla ▾'}</Text>
            </TouchableOpacity>
            {soruAcik && <>
              {turSorusu.length > 0 && sekme === 'alan' && <Text style={styles.soruBaslik}>Ne aldığı belli değil</Text>}
              {turSorusu.map(m => <MusteriSatir key={m.id} m={m} mesgul={mesgul} yaz={yaz} soru="tur" />)}
              {aldiSorusu.length > 0 && <Text style={styles.soruBaslik}>Notunda "aldı / almış" geçiyor, satın aldı mı?</Text>}
              {aldiSorusu.map(m => <MusteriSatir key={m.id} m={m} mesgul={mesgul} yaz={yaz} soru="aldi" />)}
            </>}
          </View>
        )}

        {/* Liste */}
        <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, overflow: 'hidden' }}>
          {sekme === 'sonuc' ? <KaynakSonuc yenile={yenile} /> : toplam === 0 ? (
            <Text style={{ padding: 24, textAlign: 'center', fontSize: 13, color: Colors.onSurfaceVariant }}>
              {q ? 'Aramaya uyan yok.' : yuklemeHata && sekme === 'gosterme' ? 'Liste yüklenemedi, aşağı çekip yenile.' : 'Bu listede kimse yok.'}
            </Text>
          ) : <>
            {musteriler.slice(0, limit).map((m, i) => <MusteriSatir key={m.id} ilk={i === 0} m={m} mesgul={mesgul} yaz={yaz} sag={sekme === 'gosterme' ? 'goster' : 'tur'} />)}
            {kisiler.slice(0, Math.max(0, limit - musteriler.length)).map((k, i) => (
              <View key={k.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderTopWidth: i || musteriler.length ? 1 : 0, borderTopColor: Colors.surfaceContainerHigh }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{adSoyad(k) || '—'} <Text style={{ fontSize: 11, fontWeight: '600', color: Colors.onSurfaceVariant }}> {k.grup}</Text></Text>
                  <TouchableOpacity onPress={() => Linking.openURL(`tel:${k.telefon}`)}><Text style={{ fontSize: 12, color: '#60a5fa', marginTop: 2 }}>{k.telefon}</Text></TouchableOpacity>
                  {k.notlar ? <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 }}>{k.notlar}</Text> : null}
                </View>
                <TouchableOpacity onPress={() => acModal(k)} style={styles.ikonBtn}><Text style={{ fontSize: 14 }}>✏️</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => silSor(k)} style={styles.ikonBtn}><Text style={{ fontSize: 14 }}>🗑</Text></TouchableOpacity>
              </View>
            ))}
          </>}
        </View>
      </ScrollView>

      {/* Ekle / Düzenle Modal */}
      <Modal visible={modal} transparent animationType="fade" onRequestClose={() => setModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, padding: 22, width: '100%', maxWidth: 400 }}>
            <Text style={{ fontWeight: '700', fontSize: 15, marginBottom: 14, color: Colors.onSurface }}>{editId ? '✏️ Kaydı Düzenle' : '＋ Kişi Ekle'}</Text>

            <Text style={styles.fieldLabel}>Grup</Text>
            <TextInput value={grup} onChangeText={setGrup} placeholder="ör. Emlakçı" placeholderTextColor={Colors.outlineVariant} style={styles.input} />
            {secenekler.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                {secenekler.map(g => (
                  <TouchableOpacity key={g} onPress={() => setGrup(g)} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: grup === g ? Colors.primary : Colors.surfaceContainerHigh }}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: grup === g ? '#fff' : Colors.onSurfaceVariant }}>{g}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <Text style={styles.fieldLabel}>İsim</Text>
            <TextInput value={isim} onChangeText={setIsim} placeholder="İsim" placeholderTextColor={Colors.outlineVariant} style={styles.input} />

            <Text style={styles.fieldLabel}>Soyisim</Text>
            <TextInput value={soyisim} onChangeText={setSoyisim} placeholder="Soyisim" placeholderTextColor={Colors.outlineVariant} style={styles.input} />

            <Text style={styles.fieldLabel}>Telefon</Text>
            <View style={{ marginBottom: 12 }}>
              <TelefonInput kod={telKod} numara={telNumara} onChange={(k, n) => { setTelKod(k); setTelNumara(n); setHata(''); }} />
            </View>

            <Text style={styles.fieldLabel}>Not</Text>
            <TextInput value={notlar} onChangeText={setNotlar} placeholder="Sadece sen görürsün (ör. şunun arkadaşı)" placeholderTextColor={Colors.outlineVariant} multiline style={[styles.input, { minHeight: 70, textAlignVertical: 'top' }]} />

            {hata ? <Text style={{ fontSize: 13, color: '#ef4444', marginBottom: 8 }}>{hata}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
              <TouchableOpacity onPress={() => setModal(false)} style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, fontWeight: '500' }}>İptal</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={kaydet} disabled={kaydetDisabled} style={{ flex: 1, padding: 12, backgroundColor: kaydetDisabled ? Colors.outlineVariant : '#16a34a', borderRadius: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, color: kaydetDisabled ? Colors.onSurfaceVariant : '#fff', fontWeight: '700' }}>{kaydediliyor ? '...' : 'Kaydet'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm, paddingBottom: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.outlineVariant,
  },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  backBtnText: { fontSize: 28, color: Colors.onSurface, lineHeight: 30 },
  title: { fontSize: 18, fontWeight: '800', color: Colors.onSurface },
  soruBaslik: { fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant, paddingHorizontal: 12, paddingTop: 10 },
  ikonBtn: { paddingHorizontal: 10, paddingVertical: 7, backgroundColor: Colors.surfaceContainerHigh, borderRadius: 8 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(59,130,246,0.18)' },
  addBtnText: { fontSize: 12, fontWeight: '700', color: '#93c5fd' },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, padding: 10, fontSize: 14, marginBottom: 12, color: Colors.onSurface },
});
