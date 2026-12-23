import { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { supabase } from '../lib/supabase';
import { Colors, Radius } from '../constants/theme';

// Web'deki _components/KaynakSecici.tsx ile aynı
export const KAYNAKLAR = ['Reklam', 'Sahibinden', 'Instagram', 'Tavsiye', 'Tabela', 'Diğer'];
const HAZIR_REKLAMLAR = ['Villa', 'Daire'];
export type Kaynak = { kaynak: string | null; reklam: string | null };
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
  const reklamMi = value.kaynak === 'Reklam';
  useEffect(() => {
    if (!reklamMi) return;
    supabase.rpc('reklam_kaynaklar').then(({ data }) => setAdlar(((data as Sonuc[] | null) ?? []).map(s => s.reklam).filter((r): r is string => !!r)));
  }, [reklamMi]);
  const secenekler = Array.from(new Set([...HAZIR_REKLAMLAR, ...adlar]));

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {KAYNAKLAR.map(k => <Chip key={k} yazi={k} secili={value.kaynak === k} onPress={() => onChange({ kaynak: value.kaynak === k ? null : k, reklam: null })} />)}
      </View>
      {reklamMi && (
        <>
          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>Hangi reklam?</Text>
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

/** Reklam ekranı: hangi reklamdan / nereden kaç kişi geldi, ne oldu */
export function KaynakSonuc({ yenile }: { yenile?: unknown }) {
  const [liste, setListe] = useState<Sonuc[] | null>(null);
  const [hata, setHata] = useState(false);
  useEffect(() => { supabase.rpc('reklam_kaynaklar').then(({ data, error }) => { setHata(!!error); setListe((data as Sonuc[] | null) ?? []); }); }, [yenile]);
  if (!liste) return null;
  return (
    <View style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: Radius.lg, padding: 12, gap: 8 }}>
      <Text style={{ fontSize: 14, fontWeight: '800', color: Colors.onSurface }}>📊 Nereden kaç kişi geldi</Text>
      {!liste.length && <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{hata ? 'Yüklenemedi, aşağı çekip yenile.' : 'Henüz yok. Müşteri eklerken "Nereden geldi"yi seçince burada görünür.'}</Text>}
      {liste.map(s => (
        <View key={`${s.kaynak}|${s.reklam}`} style={{ borderTopWidth: 1, borderTopColor: Colors.surfaceContainerHigh, paddingTop: 8 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.onSurface }}>{s.kaynak === 'Reklam' ? `📣 ${s.reklam ?? 'Reklam (adı yok)'}` : s.kaynak} · {s.toplam} kişi</Text>
          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant, marginTop: 2 }}>{s.aktif} aktif · {s.iptal} iptal · {s.benden} senden aldı{s.baska > 0 ? ` · ${s.baska} başkasından aldı` : ''}</Text>
        </View>
      ))}
    </View>
  );
}
