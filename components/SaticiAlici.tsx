import { useEffect, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { Colors } from '../constants/theme';

// İptal → Satıldı: "Kim sattı" + "Kim aldı" (ikisi de opsiyonel). Kim aldı: kayıtlı müşteri seçilir ya da serbest yazılır.
// Web karşılığı: ilan-web/app/panel/_components/SaticiAlici.tsx
export type Alici = { musteri: string | null; yazi: string };
export const BOS_ALICI: Alici = { musteri: null, yazi: '' };
const kucuk = (s: string) => s.toLocaleLowerCase('tr');
const BASLIK = { fontSize: 13, fontWeight: '600' as const, color: Colors.onSurface, marginBottom: 6 };

export default function SaticiAlici({ kim, setKim, alici, setAlici, inputStyle }: { kim: string; setKim: (v: string) => void; alici: Alici; setAlici: (a: Alici) => void; inputStyle: any }) {
  const [musteriler, setMusteriler] = useState<{ id: string; ad: string }[]>([]);
  useEffect(() => {
    supabase.from('musteriler').select('id, ad, soyad, etiketler').order('ad').then(({ data }) =>
      setMusteriler((data ?? []).map((m: any) => ({ id: m.id, ad: `${m.etiketler ? `#${String(m.etiketler).trim()} ` : ''}${[m.ad, m.soyad].filter(Boolean).join(' ')}` }))));
  }, []);
  const ara = kucuk(alici.yazi.trim());
  const bulunan = !alici.musteri && ara ? musteriler.filter(m => kucuk(m.ad).includes(ara)).slice(0, 5) : [];
  const biz = kim === 'Biz';
  return (
    <>
      <View>
        <Text style={BASLIK}>Kim sattı? (opsiyonel)</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TouchableOpacity onPress={() => setKim(biz ? '' : 'Biz')}
            style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: biz ? Colors.primary : Colors.outline, backgroundColor: biz ? Colors.primary : 'transparent' }}>
            <Text style={{ fontSize: 13, color: biz ? '#fff' : Colors.onSurface }}>Biz</Text>
          </TouchableOpacity>
          <TextInput style={[inputStyle, { flex: 1 }]} value={kim} maxLength={300} onChangeText={setKim} placeholder="Örn. Tuğçe, sahibi" placeholderTextColor={Colors.outlineVariant} />
        </View>
      </View>
      <View>
        <Text style={BASLIK}>Kim aldı? (opsiyonel)</Text>
        {alici.musteri ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: Colors.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 }}>
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: Colors.onSurface }}>👤 {alici.yazi}</Text>
            <TouchableOpacity onPress={() => setAlici(BOS_ALICI)} hitSlop={10}><Text style={{ fontSize: 15, color: Colors.onSurfaceVariant }}>✕</Text></TouchableOpacity>
          </View>
        ) : (
          <TextInput style={inputStyle} value={alici.yazi} maxLength={300} onChangeText={v => setAlici({ musteri: null, yazi: v })} placeholder="Müşteri ara ya da isim yaz" placeholderTextColor={Colors.outlineVariant} />
        )}
        {bulunan.map(m => (
          <TouchableOpacity key={m.id} onPress={() => setAlici({ musteri: m.id, yazi: m.ad })} style={{ paddingVertical: 9, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: Colors.outlineVariant }}>
            <Text style={{ fontSize: 14, color: Colors.onSurface }}>👤 {m.ad}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </>
  );
}
