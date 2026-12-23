import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { supabase } from '../lib/supabase';
import { notParcala } from '../lib/notIlan';
import { Colors } from '../constants/theme';

// Müşterinin kısa detayı (Jarvis panelindeki müşteri penceresiyle aynı bilgi). Web karşılığı: ilan-web panel/_components/MusteriPopup.tsx
const fiyatYaz = (f: number | null) => (f ? '₺' + Math.round(f).toLocaleString('tr-TR') : '—');
const tarihYaz = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
};

function Telefon({ tel }: { tel: string }) {
  const no = tel.replace(/\D/g, '').replace(/^0+/, '');
  return (
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
      <Pressable hitSlop={8} onPress={() => Linking.openURL(`whatsapp://send?phone=${no}`).catch(() => Linking.openURL(`https://wa.me/${no}`))}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: '#25D366' }}>💬 {tel}</Text>
      </Pressable>
      <Pressable hitSlop={8} onPress={() => Linking.openURL(`tel:${tel}`)}><Text style={{ fontSize: 16 }}>📞</Text></Pressable>
    </View>
  );
}

export default function MusteriPopup({ musteriId, onClose }: { musteriId: string | null; onClose: () => void }) {
  const [m, setM] = useState<any>(null);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    setM(null); setHata(false);
    if (!musteriId) return;
    let iptal = false;
    (async () => {
      try {
        const [{ data }, { data: rpc }, { data: istekler }] = await Promise.all([
          supabase.from('musteriler').select('id, ad, soyad, etiketler, durum, telefon').eq('id', musteriId).maybeSingle(),
          supabase.rpc('get_musteri_detay', { mid: musteriId }),
          supabase.from('musteri_istekler').select('*').eq('musteri_id', musteriId),
        ]);
        if (iptal) return;
        if (!data) { setHata(true); return; }
        const r = rpc as any;
        setM({ ...data, notlar: (r?.notlar ?? []).slice(0, 5), iletisim: r?.iletisim ?? [], istekler: istekler ?? [] });
      } catch { if (!iptal) setHata(true); }
    })();
    return () => { iptal = true; };
  }, [musteriId]);

  async function ilanAc(no: string) {
    const { data } = await supabase.from('ilanlar').select('id').eq('portfoy_no', no).maybeSingle();
    if (!data?.id) { Alert.alert('Bulunamadı', `#${no} numaralı ilan yok.`); return; }
    onClose();
    router.push(`/ilan/${data.id}` as any);
  }

  return (
    <Modal visible={!!musteriId} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.perde}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={s.kutu}>
          <View style={s.ust}>
            <View style={{ flex: 1, gap: 4 }}>
              {m ? <>
                <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.onSurface }}>
                  {!!m.etiketler && <Text style={{ color: Colors.onSurfaceVariant }}>#{String(m.etiketler).trim()} </Text>}
                  {[m.ad, m.soyad].filter(Boolean).join(' ')}
                  {!!m.durum && <Text style={{ fontSize: 12, fontWeight: '600', color: m.durum === 'Aktif' ? '#34d399' : Colors.onSurfaceVariant }}>  {m.durum}</Text>}
                </Text>
                {!!m.telefon && <Telefon tel={m.telefon} />}
              </> : hata ? <Text style={s.soluk}>Müşteri açılamadı.</Text> : <ActivityIndicator color={Colors.primary} style={{ alignSelf: 'flex-start' }} />}
            </View>
            <Pressable onPress={() => { const id = musteriId; onClose(); router.push(`/musteri/${id}` as any); }} style={s.detay}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Detay →</Text>
            </Pressable>
            <Pressable onPress={onClose} hitSlop={10}><Text style={{ fontSize: 20, color: Colors.onSurfaceVariant }}>✕</Text></Pressable>
          </View>
          {m && (
            <ScrollView contentContainerStyle={{ padding: 14, gap: 16 }}>
              {m.iletisim.length > 0 && <View>
                <Text style={s.baslik}>Ek kişiler</Text>
                {m.iletisim.map((k: any) => (
                  <View key={k.id} style={{ paddingVertical: 6, gap: 4 }}>
                    <Text style={s.yazi}>{k.ad}{k.tip ? ` · ${k.tip}` : ''}</Text>
                    {!!k.telefon && <Telefon tel={k.telefon} />}
                  </View>
                ))}
              </View>}
              {m.istekler.length > 0 && <View>
                <Text style={s.baslik}>İstekler</Text>
                {m.istekler.map((i: any) => (
                  <View key={i.id} style={s.istek}>
                    <Text style={s.yazi}>
                      {[i.satilik_kiralik, (i.butce_min || i.butce_max) ? `${fiyatYaz(i.butce_min)} – ${fiyatYaz(i.butce_max)}` : null,
                        i.tip, i.tercih_konum ? String(i.tercih_konum).split('|').join(', ') : null, i.min_oda ? `Min ${i.min_oda}` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                ))}
              </View>}
              <View>
                <Text style={s.baslik}>Son notlar</Text>
                {m.notlar.length === 0 ? <Text style={s.soluk}>Not yok.</Text> : m.notlar.map((n: any) => (
                  <View key={n.id} style={s.not}>
                    {!!n.tarih && <Text style={{ fontSize: 12, fontWeight: '600', color: '#fbbf24', marginBottom: 3 }}>{tarihYaz(n.tarih)}</Text>}
                    <Text style={{ fontSize: 13, lineHeight: 19, color: '#fde68a' }}>{notParcala(n.icerik ?? '').map((p, i) => p.no
                      ? <Text key={i} style={{ color: '#38bdf8', fontWeight: '700' }} onPress={() => ilanAc(p.no!)}>{p.t}</Text> : p.t)}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  perde: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 16 },
  kutu: { maxHeight: '80%', backgroundColor: Colors.surfaceContainer, borderRadius: 14, borderWidth: 1, borderColor: Colors.outlineVariant, overflow: 'hidden' },
  ust: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderBottomWidth: 1, borderBottomColor: Colors.outlineVariant },
  detay: { backgroundColor: Colors.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  baslik: { fontSize: 12, fontWeight: '700', color: Colors.onSurfaceVariant, marginBottom: 6 },
  yazi: { fontSize: 14, lineHeight: 20, color: Colors.onSurface },
  soluk: { fontSize: 13, color: Colors.onSurfaceVariant },
  istek: { padding: 10, borderRadius: 8, borderWidth: 1, borderColor: Colors.outlineVariant, marginBottom: 6 },
  not: { padding: 10, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(234,179,8,0.3)', backgroundColor: 'rgba(234,179,8,0.08)', marginBottom: 6 },
});
