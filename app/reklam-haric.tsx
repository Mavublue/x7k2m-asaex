import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator,
  TextInput, Modal, Alert, RefreshControl, Linking,
} from 'react-native';
import { router } from 'expo-router';
import { supabase } from '../lib/supabase';
import { KaynakSonuc } from '../components/KaynakSecici';
import { ReklamListeler } from '../components/ReklamMusteri';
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

type MetaDurum = { aktif: boolean; gonderilen: string[]; son_gonderim: string | null; son_hata: string | null };

const SAYFA = 30; // açılan grupta kaydırdıkça eklenen kişi sayısı
const HAZIR_GRUPLAR = ['Emlakçı', 'Yakın Çevre', 'Diğer'];
const adSoyad = (k: Kisi) => [k.isim, k.soyisim].filter(Boolean).join(' ');

export default function ReklamHaricScreen() {
  const [kayitlar, setKayitlar] = useState<Kisi[]>([]);
  const [search, setSearch] = useState('');
  const [yuklemeHata, setYuklemeHata] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [yenile, setYenile] = useState(0);
  const [acikGruplar, setAcikGruplar] = useState<Record<string, boolean>>({});
  const [limitler, setLimitler] = useState<Record<string, number>>({});
  const grupAlt = useRef<Record<string, number>>({}); // grubun alt kenarı (kaydırma konumu)

  const [modal, setModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [grup, setGrup] = useState('');
  const [isim, setIsim] = useState('');
  const [soyisim, setSoyisim] = useState('');
  const [telKod, setTelKod] = useState(VARSAYILAN_TELEFON_KODU);
  const [telNumara, setTelNumara] = useState('');
  const [hata, setHata] = useState('');
  const [meta, setMeta] = useState<MetaDurum | null>(null);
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
      .select('aktif, gonderilen, son_gonderim, son_hata').eq('user_id', user.id).eq('liste', 'haric').maybeSingle();
    setYuklemeHata(false);
    setKayitlar(hepsi);
    setMeta(durum as MetaDurum | null);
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

  const q = search.trim().toLocaleLowerCase('tr');
  const qTel = /^[\d\s()+-]+$/.test(q) ? normalizeNumara('+90', q) : '';
  const filtreli = q
    ? kayitlar.filter(k => `${k.grup} ${adSoyad(k)} ${k.notlar ?? ''}`.toLocaleLowerCase('tr').includes(q) || (!!qTel && k.telefon.includes(qTel)))
    : kayitlar;
  const secenekler = Array.from(new Set([...HAZIR_GRUPLAR, ...gruplar]));
  const metaYazi = !meta?.aktif
    ? '⏸ Meta bağlantısı beklemede. Kayıtlar burada birikir, bağlanınca hepsi gönderilir.'
    : meta.son_hata
      ? `⚠️ Meta'ya gönderilemedi: ${meta.son_hata}`
      : `✅ Meta'ya bağlı: ${meta.gonderilen.length} numara gönderildi. Değişiklikler birkaç dakikada gider.`;

  const grupluGoster = gruplar
    .map(g => ({ grup: g, items: filtreli.filter(k => k.grup === g) }))
    .filter(x => x.items.length > 0);

  // Açık grubun sonuna yaklaşınca sıradaki parçayı ekle
  function kaydirildi(ekranAlt: number) {
    for (const { grup: g, items } of grupluGoster) {
      const limit = limitler[g] ?? SAYFA;
      if ((q || acikGruplar[g]) && items.length > limit && ekranAlt + 400 > (grupAlt.current[g] ?? Infinity)) {
        setLimitler(prev => ({ ...prev, [g]: limit + SAYFA }));
      }
    }
  }

  const kaydetDisabled = kaydediliyor || !telNumara;

  if (loading) {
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
          <Text style={styles.subtitle}>Hedef kitle ve hariç listeleri</Text>
        </View>
        <TouchableOpacity onPress={() => acModal()} style={styles.addBtn}>
          <Text style={styles.addBtnText}>＋ Ekle</Text>
        </TouchableOpacity>
      </View>

      {/* Arama */}
      <View style={{ paddingHorizontal: Spacing.lg, paddingVertical: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, paddingHorizontal: 12 }}>
          <Text style={{ fontSize: 14, color: Colors.onSurfaceVariant, marginRight: 6 }}>🔍</Text>
          <TextInput
            style={{ flex: 1, fontSize: 14, color: Colors.onSurface, paddingVertical: 10 }}
            placeholder="Grup, isim, telefon veya not ara..."
            placeholderTextColor={Colors.outlineVariant}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            returnKeyType="search"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}>
              <Text style={{ fontSize: 16, color: Colors.onSurfaceVariant }}>×</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: Spacing.lg, gap: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        onScroll={e => kaydirildi(e.nativeEvent.contentOffset.y + e.nativeEvent.layoutMeasurement.height)}
      >
        <KaynakSonuc yenile={yenile} />
        <ReklamListeler yenile={yenile} />
        <Text style={{ fontSize: 15, fontWeight: '800', color: Colors.onSurface, marginTop: 8 }}>🚫 Diğer hariç tutulanlar</Text>
        <View style={{ padding: 12, backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg }}>
          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}><Text style={{ fontWeight: '800', color: Colors.onSurface }}>{kayitlar.length} kişi</Text> · {metaYazi}</Text>
        </View>
        {grupluGoster.length === 0 ? (
          <View style={{ padding: 24, backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, alignItems: 'center' }}>
            <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, textAlign: 'center' }}>
              {q ? 'Eşleşen kayıt yok' : yuklemeHata ? 'Liste yüklenemedi, sayfayı yenile.' : 'Henüz kayıt yok. Reklamlarını görmesini istemediğin kişileri ＋ Ekle ile yaz.'}
            </Text>
          </View>
        ) : grupluGoster.map(({ grup: g, items }) => {
          const kapali = !q && !acikGruplar[g];
          const limit = limitler[g] ?? SAYFA;
          return (
            <View key={g} onLayout={e => { grupAlt.current[g] = e.nativeEvent.layout.y + e.nativeEvent.layout.height; }}
              style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: Radius.lg, overflow: 'hidden' }}>
              <TouchableOpacity onPress={() => setAcikGruplar(prev => ({ ...prev, [g]: !prev[g] }))}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, backgroundColor: Colors.surfaceContainerHigh }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: Colors.onSurface }}>{g} <Text style={{ color: Colors.onSurfaceVariant, fontWeight: '600' }}>({items.length})</Text></Text>
                <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }}>{kapali ? '▸' : '▾'}</Text>
              </TouchableOpacity>
              {!kapali && items.slice(0, limit).map(k => (
                <View key={k.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderTopWidth: 1, borderTopColor: Colors.surfaceContainerLow }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{adSoyad(k) || '—'}</Text>
                    {k.telefon ? (
                      <TouchableOpacity onPress={() => Linking.openURL(`tel:${k.telefon}`)}>
                        <Text style={{ fontSize: 13, color: '#60a5fa', fontWeight: '600', marginTop: 2 }}>📞 {k.telefon}</Text>
                      </TouchableOpacity>
                    ) : null}
                    {k.notlar ? <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, marginTop: 4 }}>{k.notlar}</Text> : null}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity onPress={() => acModal(k)} style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: Colors.surfaceContainerHigh, borderRadius: 6 }}>
                      <Text style={{ fontSize: 14 }}>✏️</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => silSor(k)} style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(239,68,68,0.12)', borderRadius: 6 }}>
                      <Text style={{ fontSize: 14 }}>🗑</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          );
        })}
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
  subtitle: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(59,130,246,0.18)' },
  addBtnText: { fontSize: 12, fontWeight: '700', color: '#93c5fd' },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, padding: 10, fontSize: 14, marginBottom: 12, color: Colors.onSurface },
});
