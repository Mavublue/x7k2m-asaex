import { useEffect, useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View, type StyleProp, type TextStyle } from 'react-native';
import { supabase } from '../lib/supabase';
import { Colors } from '../constants/theme';

// İlanın bulunduğu site — ayrı tablo ilan_site (müşteri RPC'leri ilanlar.* döndürür → orada tutulmaz).
// Müşteri sayfalarında ASLA görünmez; Jarvis aynı sitedeki satışları kıyaslamak için kullanır. Web: IlanForm.tsx
export function useSiteAdi(ilanId: string | undefined) {
  const [siteAdi, setSiteAdi] = useState('');
  const [oneriler, setOneriler] = useState<string[]>([]);
  const ilk = useRef('');
  useEffect(() => {
    if (!ilanId) return;
    supabase.from('ilan_site').select('ilan_id, site_adi').then(({ data }) => {
      if (!data) return;
      const bu = data.find(r => r.ilan_id === ilanId)?.site_adi ?? '';
      ilk.current = bu;
      setSiteAdi(bu);
      setOneriler([...new Set(data.map(r => r.site_adi as string))].sort((a, b) => a.localeCompare(b, 'tr')));
    });
  }, [ilanId]);
  // İlan kaydı BAŞARILI olduktan sonra çağır (yeni ilanda satır önce oluşmalı)
  async function kaydet() {
    if (!ilanId || siteAdi.trim() === ilk.current) return;
    const { error } = await supabase.rpc('ilan_site_kaydet', { p_ilan: ilanId, p_site: siteAdi });
    if (error) console.error('site adı kaydedilemedi', error.message);
    else ilk.current = siteAdi.trim();
  }
  return { siteAdi, setSiteAdi, oneriler, kaydet };
}

export default function SiteAdiAlani({ siteAdi, setSiteAdi, oneriler, inputStyle }: {
  siteAdi: string; setSiteAdi: (v: string) => void; oneriler: string[]; inputStyle: StyleProp<TextStyle>;
}) {
  const [odak, setOdak] = useState(false);
  const q = siteAdi.trim().toLocaleLowerCase('tr');
  const eslesen = odak ? oneriler.filter(x => x.toLocaleLowerCase('tr') !== q && (!q || x.toLocaleLowerCase('tr').includes(q))).slice(0, 6) : [];
  return (
    <View>
      <TextInput style={inputStyle} value={siteAdi} onChangeText={setSiteAdi} maxLength={120}
        onFocus={() => setOdak(true)} onBlur={() => setTimeout(() => setOdak(false), 200)}
        placeholder="Örn. Mavi Koy Sitesi (yoksa boş bırak)" placeholderTextColor={Colors.outlineVariant} />
      {eslesen.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          {eslesen.map(x => (
            <TouchableOpacity key={x} onPress={() => setSiteAdi(x)}
              style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, borderWidth: 1, borderColor: Colors.outline }}>
              <Text style={{ fontSize: 12, color: Colors.onSurface }}>{x}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <Text style={{ marginTop: 6, fontSize: 12, color: Colors.outline }}>🔒 Sadece sen görürsün; müşteri sayfalarında hiçbir yerde çıkmaz.</Text>
    </View>
  );
}
