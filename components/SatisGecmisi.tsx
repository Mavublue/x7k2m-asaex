import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { SEBEPLER, ZAMANLAR } from './IptalSebepAlani';

// İlanın satış/iptal kaydı: güncel (id null) + tekrar satışa çıkmadan önceki eskiler. Kayıttaki HER alan görünür. Müşteri görmez.
// Veri: RPC ilan_satis_gecmisi. Web karşılığı: ilan-web/app/panel/_components/SatisGecmisi.tsx
const gun = (d?: string | null) => d ? String(d).slice(0, 10).split('-').reverse().join('.') : '';
const ml = (f: any) => `${(Number(f) / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ml`;
const KALIN = { fontWeight: '700' as const };

export default function SatisGecmisi({ ilanId, durum, onMusteri, kutuStyle }: { ilanId: string; durum?: string; onMusteri: (id: string) => void; kutuStyle: any }) {
  const [kayitlar, setKayitlar] = useState<any[]>([]);
  const yukle = useCallback(() => supabase.rpc('ilan_satis_gecmisi', { p_ilan: ilanId }).then(({ data, error }) => {
    if (error) console.error('satış geçmişi okunamadı', error.message);
    else setKayitlar((data as any[]) ?? []);
  }), [ilanId]);
  useFocusEffect(useCallback(() => { yukle(); }, [yukle, durum])); // düzenlemeden dönünce de tazelenir

  function sil(k: any) {
    Alert.alert('Satış kaydı silinsin mi?', 'Geri alınamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        const { error } = await supabase.rpc('ilan_satis_gecmis_sil', { p_ilan: ilanId, p_id: k.id });
        if (error) Alert.alert('Silinemedi', error.message);
        yukle();
      } },
    ]);
  }

  return (
    <>
      {kayitlar.map(k => {
        const eski = !!k.id;
        const satildi = k.sebep === 'satildi' || !!k.satis_tarih;
        const [zemin, cizgi, renk] = eski ? ['#f9fafb', '#e5e7eb', '#374151'] : k.satis_tarih ? ['#ecfdf5', '#a7f3d0', '#065f46'] : ['#fef2f2', '#fecaca', '#991b1b'];
        const yazi = { fontSize: 14, color: renk, lineHeight: 22 };
        const baslik = k.sebep ? (SEBEPLER.find(([x]) => x === k.sebep)?.[1] ?? k.sebep) : 'Anlaşma var';
        const zaman = ZAMANLAR.find(([x]) => x === k.zaman)?.[1];
        const alan = k.musteri_ad ? `${k.musteri_etiket ? `#${String(k.musteri_etiket).trim()} ` : ''}${k.musteri_ad}` : '';
        const fiyat = [
          k.satis_fiyati > 0 ? `Satış: ${ml(k.satis_fiyati)}` : '',
          k.ilan_fiyati > 0 ? `O günkü ilan fiyatı: ${ml(k.ilan_fiyati)}` : '',
          k.satis_fiyati > 0 && k.pazarlik != null ? `pazarlık %${String(k.pazarlik).replace('.', ',')}` : '',
        ].filter(Boolean).join(' · ');
        return (
          <View key={k.id ?? 'guncel'} style={[kutuStyle, { backgroundColor: zemin, borderColor: cizgi, borderWidth: 1, flexDirection: 'row', gap: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text style={yazi}>
                {eski ? '🕘 Önceki kayıt: ' : satildi ? '💰 ' : '⛔ '}<Text style={KALIN}>{baslik}</Text>
                {k.satis_tarih ? ` · ${gun(k.satis_tarih)}` : ''}
                {zaman ? ` · kayıt sırasında: ${zaman.toLowerCase()} (${gun(k.tarih_en_erken)} – ${gun(k.tarih_en_gec)} arası)` : ''}
              </Text>
              {!!(alan || k.alan) && (
                <Text style={yazi}>Alan: {!!alan && <Text style={[KALIN, { color: '#1d4ed8', textDecorationLine: 'underline' }]} onPress={() => onMusteri(k.musteri_id)}>{alan}</Text>}{alan && k.alan ? ' · ' : ''}{k.alan ?? ''}</Text>
              )}
              {!!k.kim && <Text style={yazi}>Satan / not: <Text style={KALIN}>{k.kim}</Text></Text>}
              {!!fiyat && <Text style={yazi}>{fiyat}</Text>}
              {!!k.aciklama && <Text style={yazi}>📝 {k.aciklama}</Text>}
              {eski && <Text style={{ fontSize: 13, color: '#6b7280' }}>{k.kopya ? '⧉ Çoğaltılan ilandan geldi; farklı evse sil' : `↻ ${gun(k.kapandi_at)} tekrar satışa çıktı`}</Text>}
            </View>
            <TouchableOpacity onPress={() => sil(k)} hitSlop={10}><Text style={{ fontSize: 16 }}>🗑</Text></TouchableOpacity>
          </View>
        );
      })}
    </>
  );
}
