import { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Modal, Linking } from 'react-native';
import { Image } from 'expo-image';
import { supabase } from '../lib/supabase';
import { Colors, Radius } from '../constants/theme';

// Web'deki _components/KaynakSecici.tsx ile aynı
export const KAYNAKLAR = ['Reklam', 'Sahibinden', 'Instagram', 'Tavsiye', 'Tabela', 'Diğer'];
const HAZIR_REKLAMLAR = ['Villa', 'Daire'];
export type Kaynak = { kaynak: string | null; reklam: string | null };
type ReklamKart = { id: string; baslik: string; metin: string | null; gorsel: string; video: boolean; link: string | null; aktif: boolean; son_aktif: string | null; ilk_tarih: string; adlar: string[] };
const R2 = process.env.EXPO_PUBLIC_R2_PUBLIC_URL;
const trKucuk = (s: string) => s.toLocaleLowerCase('tr');
// Yayındaki ya da son 30 günde yayında olan
const guncelMi = (k: ReklamKart) => k.aktif || (!!k.son_aktif && Date.now() - new Date(k.son_aktif).getTime() < 30 * 86400e3);
const SAYFA = 20;
type Sonuc = { kaynak: string; reklam: string | null; toplam: number; aktif: number; iptal: number; benden: number; baska: number };

function Chip({ yazi, secili, onPress }: { yazi: string; secili: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radius.full, backgroundColor: secili ? Colors.primary : Colors.surfaceContainerHigh }}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: secili ? '#fff' : Colors.onSurface }}>{yazi}</Text>
    </TouchableOpacity>
  );
}

export default function KaynakSecici({ value, onChange }: { value: Kaynak; onChange: (k: Kaynak) => void }) {
  const [adlar, setAdlar] = useState<string[]>([]);
  const [kartlar, setKartlar] = useState<ReklamKart[]>([]);
  const [tumu, setTumu] = useState(false);
  const [adet, setAdet] = useState(SAYFA);
  const [ara, setAra] = useState('');
  const [buyuk, setBuyuk] = useState<ReklamKart | null>(null);
  const reklamMi = value.kaynak === 'Reklam';
  useEffect(() => {
    if (!reklamMi) return;
    supabase.rpc('reklam_kaynaklar').then(({ data }) => setAdlar(((data as Sonuc[] | null) ?? []).map(s => s.reklam).filter((r): r is string => !!r)));
    supabase.from('reklam_kart').select('id, baslik, metin, gorsel, video, link, aktif, son_aktif, ilk_tarih, adlar')
      .order('aktif', { ascending: false }).order('ilk_tarih', { ascending: false }).then(({ data }) => setKartlar((data as ReklamKart[] | null) ?? []));
  }, [reklamMi]);
  const secenekler = Array.from(new Set([...HAZIR_REKLAMLAR, ...adlar])).filter(a => !kartlar.some(k => k.baslik === a));
  const eskiVar = kartlar.some(k => !guncelMi(k));
  const q = trKucuk(ara.trim());
  const gorunen = kartlar.filter(k => (tumu || guncelMi(k) || k.baslik === value.reklam) && (!tumu || !q || trKucuk([k.baslik, ...k.adlar, k.metin ?? ''].join(' ')).includes(q)));

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {KAYNAKLAR.map(k => <Chip key={k} yazi={k} secili={value.kaynak === k} onPress={() => onChange({ kaynak: value.kaynak === k ? null : k, reklam: null })} />)}
      </View>
      {reklamMi && kartlar.length > 0 && (
        <View style={{ gap: 10 }}>
          {tumu && <TextInput value={ara} onChangeText={t => { setAra(t); setAdet(SAYFA); }} placeholder="Reklamlarda ara (ad ya da yazı)" placeholderTextColor={Colors.outlineVariant}
            style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, padding: 10, fontSize: 14, color: Colors.onSurface }} />}
          {gorunen.slice(0, adet).map(k => {
            const secili = value.reklam === k.baslik;
            const digerAdlar = k.adlar.filter(a => a !== k.baslik);
            return (
              <TouchableOpacity key={k.id} activeOpacity={0.8} onPress={() => onChange({ kaynak: 'Reklam', reklam: secili ? null : k.baslik })}
                style={{ flexDirection: 'row', gap: 10, padding: 8, borderRadius: Radius.lg, borderWidth: 2, borderColor: secili ? Colors.primary : Colors.surfaceContainerHigh }}>
                <TouchableOpacity onPress={() => setBuyuk(k)}>
                  <Image source={{ uri: `${R2}/${k.gorsel}` }} style={{ width: 88, height: 88, borderRadius: 8 }} contentFit="cover" />
                  {k.video && <Text style={{ position: 'absolute', left: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.65)', color: '#fff', borderRadius: 6, overflow: 'hidden', fontSize: 11, paddingHorizontal: 6, paddingVertical: 1 }}>▶ Video</Text>}
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{secili ? '✓ ' : ''}{k.baslik}</Text>
                  {!!k.metin && <Text numberOfLines={2} style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 }}>{k.metin}</Text>}
                  {digerAdlar.length > 0 && <Text numberOfLines={1} style={{ fontSize: 11, color: Colors.onSurfaceVariant, marginTop: 2 }}>Aynı gönderi: {digerAdlar.join(', ')}</Text>}
                  <Text style={{ fontSize: 11, fontWeight: '600', marginTop: 3, color: k.aktif ? '#22c55e' : Colors.onSurfaceVariant }}>{k.aktif ? '🟢 Yayında' : `Durdu · ${new Date(k.ilk_tarih).toLocaleDateString('tr-TR')}`}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
          {!gorunen.length && <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{tumu ? 'Aramaya uyan reklam yok.' : 'Şu an yayında reklam yok.'}</Text>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {gorunen.length > adet && <Chip yazi={`Devamını göster (${gorunen.length - adet})`} secili={false} onPress={() => setAdet(a => a + SAYFA)} />}
            {eskiVar && <Chip yazi={tumu ? 'Eskileri gizle' : `Tümünü göster (${kartlar.length})`} secili={false} onPress={() => { setTumu(t => !t); setAra(''); setAdet(SAYFA); }} />}
          </View>
        </View>
      )}
      <Modal visible={!!buyuk} transparent animationType="fade" onRequestClose={() => setBuyuk(null)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setBuyuk(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.88)', alignItems: 'center', justifyContent: 'center', padding: 20, gap: 14 }}>
          {buyuk && <>
            <Image source={{ uri: `${R2}/${buyuk.gorsel}` }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12 }} contentFit="contain" />
            <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>{buyuk.baslik}</Text>
            {!!buyuk.link && <TouchableOpacity onPress={() => Linking.openURL(buyuk.link!)} style={{ backgroundColor: '#fff', borderRadius: Radius.full, paddingHorizontal: 20, paddingVertical: 11 }}>
              <Text style={{ color: '#1a1b21', fontWeight: '700' }}>{buyuk.video ? '▶ Videoyu aç' : 'Gönderiyi aç'}</Text>
            </TouchableOpacity>}
          </>}
        </TouchableOpacity>
      </Modal>
      {reklamMi && (
        <>
          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{kartlar.length ? 'Listede yoksa:' : 'Hangi reklam?'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {secenekler.map(r => <Chip key={r} yazi={r} secili={value.reklam === r} onPress={() => onChange({ kaynak: 'Reklam', reklam: value.reklam === r ? null : r })} />)}
          </View>
          <TextInput value={value.reklam ?? ''} maxLength={80} onChangeText={t => onChange({ kaynak: 'Reklam', reklam: t || null })}
            placeholder="ya da adını yaz" placeholderTextColor={Colors.outlineVariant}
            style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, padding: 10, fontSize: 14, color: Colors.onSurface }} />
        </>
      )}
    </View>
  );
}

/** Reklam ekranı "Sonuçlar" sekmesi: hangi reklamdan / nereden kaç kişi geldi, ne oldu */
export function KaynakSonuc({ yenile }: { yenile?: unknown }) {
  const [liste, setListe] = useState<Sonuc[] | null>(null);
  const [gorseller, setGorseller] = useState<Record<string, string>>({});
  const [hata, setHata] = useState(false);
  useEffect(() => {
    supabase.rpc('reklam_kaynaklar').then(({ data, error }) => { setHata(!!error); setListe((data as Sonuc[] | null) ?? []); });
    supabase.from('reklam_kart').select('baslik, gorsel').then(({ data }) => setGorseller(Object.fromEntries((data ?? []).map(k => [k.baslik, k.gorsel]))));
  }, [yenile]);
  if (!liste?.length) return (
    <Text style={{ padding: 24, textAlign: 'center', fontSize: 13, color: Colors.onSurfaceVariant }}>
      {!liste ? 'Yükleniyor...' : hata ? 'Yüklenemedi, aşağı çekip yenile.' : 'Henüz sonuç yok. Müşteri eklerken "Nereden geldi"yi seçtikçe hangi reklamın kaç müşteri getirdiği burada çıkar.'}
    </Text>
  );
  return <>{liste.map((s, i) => {
    const gorsel = s.reklam ? gorseller[s.reklam] : undefined;
    const kutu = { width: 52, height: 52, borderRadius: 8 };
    return (
      <View key={`${s.kaynak}|${s.reklam}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: Colors.surfaceContainerHigh }}>
        {gorsel
          ? <Image source={{ uri: `${R2}/${gorsel}` }} style={kutu} contentFit="cover" />
          : <View style={{ ...kutu, backgroundColor: Colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 20 }}>{s.kaynak === 'Reklam' ? '📣' : '📍'}</Text></View>}
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{s.kaynak === 'Reklam' ? s.reklam ?? 'Reklam (adı yok)' : s.kaynak}</Text>
          <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 }}>
            {s.aktif} aktif · {s.iptal} iptal{s.baska > 0 ? ` · ${s.baska} başkasından aldı` : ''}
            {s.benden > 0 ? <Text style={{ color: '#22c55e', fontWeight: '700' }}> · {s.benden} senden aldı</Text> : null}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: Colors.onSurface }}>{s.toplam}</Text>
          <Text style={{ fontSize: 11, color: Colors.onSurfaceVariant }}>kişi</Text>
        </View>
      </View>
    );
  })}</>;
}
