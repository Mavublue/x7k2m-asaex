import { useEffect, useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { Colors } from '../constants/theme';
import SaticiAlici, { BOS_ALICI, type Alici } from './SaticiAlici';

// İlan İptal sebebi — ayrı tablo ilan_iptal_sebep (müşteri RPC'leri ilanlar.* döndürür → orada tutulmaz).
// Satıldı ise yaklaşık zaman (net tarih bilinmez) + opsiyonel gerçek fiyat. Jarvis okur. Web: IlanForm.tsx
export const SEBEPLER: [string, string][] = [['satildi', 'Satıldı'], ['kaldirildi', 'Satıştan kaldırıldı'], ['bilinmiyor', 'Bilmiyorum']];
export const ZAMANLAR: [string, string][] = [['bu_hafta', 'Bu hafta'], ['1_hafta', '1 hafta önce'], ['2_3_hafta', '2-3 hafta önce'], ['1_ay', '1 ay önce'], ['2_3_ay', '2-3 ay önce'], ['4_6_ay', '4-6 ay önce']];
const binlik = (s: string) => s.replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

const anahtarYap = (s: string, z: string, f: string, k: string, a: Alici) => JSON.stringify(s === 'satildi' ? [s, z, f, k.trim(), a.musteri, a.musteri ? '' : a.yazi.trim()] : [s]);

export function useIptalSebep(ilanId: string | undefined) {
  const [sebep, setSebep] = useState('');
  const [zaman, setZaman] = useState('');
  const [fiyat, setFiyat] = useState('');
  const [kim, setKim] = useState('');
  const [alici, setAlici] = useState<Alici>(BOS_ALICI);
  const ilk = useRef('');
  useEffect(() => {
    if (!ilanId) return;
    supabase.from('ilan_iptal_sebep').select('sebep, zaman, satis_fiyati, kim, alan, musteri_id, musteriler(ad, soyad, etiketler)').eq('ilan_id', ilanId).maybeSingle().then(({ data }) => {
      if (!data) return;
      const f = data.satis_fiyati ? binlik(String(Math.round(Number(data.satis_fiyati)))) : '';
      setSebep(data.sebep); setZaman(data.zaman ?? ''); setFiyat(f);
      const m = data.musteriler as any;
      const a: Alici = data.musteri_id ? { musteri: data.musteri_id, yazi: `${m?.etiketler ? `#${String(m.etiketler).trim()} ` : ''}${[m?.ad, m?.soyad].filter(Boolean).join(' ') || 'Müşteri'}` } : { musteri: null, yazi: data.alan ?? '' };
      setKim(data.kim ?? ''); setAlici(a);
      ilk.current = anahtarYap(data.sebep, data.zaman ?? '', f, data.kim ?? '', a);
    });
  }, [ilanId]);
  // İlan kaydı BAŞARILI olduktan sonra, durum İptal ise çağır
  async function kaydet() {
    if (!ilanId || !sebep) return;
    const satildi = sebep === 'satildi';
    const anahtar = anahtarYap(sebep, zaman, fiyat, kim, alici);
    if (anahtar === ilk.current) return;
    const { error } = await supabase.rpc('ilan_iptal_sebep_kaydet', {
      p_ilan: ilanId, p_sebep: sebep, p_zaman: satildi ? (zaman || null) : null,
      p_fiyat: satildi && fiyat ? parseFloat(fiyat.replace(/\./g, '')) : null,
      ...(satildi ? { p_kim: kim, p_musteri: alici.musteri, p_alan: alici.musteri ? '' : alici.yazi } : {}),
    });
    if (error) console.error('iptal sebebi kaydedilemedi', error.message);
    else ilk.current = anahtar;
  }
  return { sebep, setSebep, zaman, setZaman, fiyat, setFiyat, kim, setKim, alici, setAlici, kaydet };
}

function Chip({ label, aktif, onPress }: { label: string; aktif: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress}
      style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: aktif ? Colors.primary : Colors.outline, backgroundColor: aktif ? Colors.primary : 'transparent' }}>
      <Text style={{ fontSize: 13, color: aktif ? '#fff' : Colors.onSurface }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function IptalSebepAlani({ s, inputStyle, fiyatGizle }: { s: ReturnType<typeof useIptalSebep>; inputStyle: any; fiyatGizle?: boolean }) {
  const etiket = { fontSize: 13, fontWeight: '600' as const, color: Colors.onSurface, marginBottom: 6 };
  return (
    <View style={{ gap: 12, marginTop: 4 }}>
      <View>
        <Text style={etiket}>Neden iptal? 🔒</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {SEBEPLER.map(([k, l]) => <Chip key={k} label={l} aktif={s.sebep === k} onPress={() => s.setSebep(s.sebep === k ? '' : k)} />)}
        </View>
      </View>
      {s.sebep === 'satildi' && (
        <>
          <View>
            <Text style={etiket}>Ne zaman satıldı? (yaklaşık)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {ZAMANLAR.map(([k, l]) => <Chip key={k} label={l} aktif={s.zaman === k} onPress={() => s.setZaman(s.zaman === k ? '' : k)} />)}
            </View>
          </View>
          {!fiyatGizle && (
            <View>
              <Text style={etiket}>Gerçek satış fiyatı (biliyorsan, opsiyonel)</Text>
              <TextInput style={inputStyle} keyboardType="numeric" value={s.fiyat} onChangeText={v => s.setFiyat(binlik(v))}
                placeholder="Örn. 6.350.000" placeholderTextColor={Colors.outlineVariant} />
            </View>
          )}
          <SaticiAlici kim={s.kim} setKim={s.setKim} alici={s.alici} setAlici={s.setAlici} inputStyle={inputStyle} />
        </>
      )}
      <Text style={{ fontSize: 12, color: Colors.outline }}>Sadece sen ve Jarvis görürsün; müşteri sayfalarında çıkmaz.</Text>
    </View>
  );
}
