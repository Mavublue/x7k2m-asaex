import { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { router } from 'expo-router';
import { supabase } from '../lib/supabase';
import { Colors, Radius } from '../constants/theme';

// Web'deki _components/ReklamMusteri.tsx ile aynı. Listeler veritabanında hesaplanır (reklam_listeleri).
export type ReklamMusteri = {
  id: string; ad: string; etiket: string | null; telefon: string | null; durum: string;
  aldi: boolean; kimden: 'benden' | 'baska' | null; aktif: boolean; villa: boolean; daire: boolean;
  belirsiz: boolean; elle: boolean; gosterme: boolean; baska_aldi: boolean | null; telefonVar: boolean; satisli: boolean; aday: string | null;
  kaynak: string | null; kaynak_reklam: string | null;
};
type Alan = { gosterme?: boolean; baska_aldi?: boolean | null; tur?: string[] | null };
const TURLER = ['Villa', 'Daire'] as const;
const PARCA = 30;

/** Seçilen müşterilere yazar; hata varsa mesaj döner */
export async function reklamKaydet(ids: string[], alan: Alan): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return 'Oturum kapanmış, tekrar giriş yap.';
  const { error } = await supabase.from('musteri_reklam')
    .upsert(ids.map(musteri_id => ({ musteri_id, user_id: session.user.id, ...alan })), { onConflict: 'musteri_id' });
  return error ? 'Kaydedilemedi, tekrar dene.' : null;
}

function Btn({ yazi, onPress, secili, kirmizi, disabled }: { yazi: string; onPress: () => void; secili?: boolean; kirmizi?: boolean; disabled?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled}
      style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: kirmizi ? (secili ? '#dc2626' : 'rgba(239,68,68,0.15)') : secili ? '#2563eb' : Colors.surfaceContainerHigh }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: secili ? '#fff' : kirmizi ? '#fca5a5' : Colors.onSurface }}>{yazi}</Text>
    </TouchableOpacity>
  );
}

/** Müşteri detayındaki kutu: hangi listede, ne aldı/arıyor, reklam göster/gösterme */
export function ReklamKutu({ musteriId, yenile }: { musteriId: string; yenile?: unknown }) {
  const [m, setM] = useState<ReklamMusteri | null>(null);
  const [mesgul, setMesgul] = useState(false);

  const getir = useCallback(async () => {
    const { data } = await supabase.rpc('reklam_listeleri', { p_musteri: musteriId });
    setM((data as ReklamMusteri[] | null)?.[0] ?? null);
  }, [musteriId]);
  useEffect(() => { getir(); }, [getir, yenile]);

  async function yaz(alan: Alan) {
    setMesgul(true);
    const h = await reklamKaydet([musteriId], alan);
    await getir();
    setMesgul(false);
    if (h) Alert.alert('Reklam', h);
  }

  if (!m) return null;
  const tur = [m.villa && 'Villa', m.daire && 'Daire'].filter(Boolean).join(' + ');
  const sabit = m.satisli && !!tur; // satış kaydından geliyor
  const soru = sabit ? '' : m.kimden === 'benden' ? 'Senden ne aldı?' : m.aktif ? 'Ne arıyor?' : 'Başka yerden aldı mı?';
  const yazi = m.aldi
    ? `💰 Satın aldı (${m.kimden === 'benden' ? 'senden' : 'başka yerden'})${tur ? `: ${tur}` : ''}`
    : '';
  // Aktif: istekten dolu gelir, elle değişir, ikisi birden seçilebilir (en az biri kalır). Satın alan: tek tür.
  function turSec(t: 'Villa' | 'Daire') {
    if (!m) return;
    if (!m.aktif) { yaz(m.kimden === 'benden' ? { tur: [t] } : { baska_aldi: true, tur: [t] }); return; }
    const yeni = TURLER.filter(x => (x === 'Villa' ? m.villa : m.daire) !== (x === t));
    if (yeni.length) yaz({ tur: yeni });
  }

  return (
    <View style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: Radius.lg, padding: 12, gap: 8, marginBottom: 12 }}>
      <Text style={{ fontSize: 13, color: Colors.onSurface }}><Text style={{ fontWeight: '800' }}>📣 Reklam</Text>{m.kaynak ? `  📍 ${m.kaynak}${m.kaynak_reklam ? `: ${m.kaynak_reklam}` : ''}` : ''}{yazi ? `  ${yazi}` : ''}</Text>
      {soru ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{soru}</Text>
          {TURLER.map(t => (
            <Btn key={t} yazi={`${m.aktif && (t === 'Villa' ? m.villa : m.daire) ? '✓ ' : ''}${t}`} disabled={mesgul} secili={(m.aldi || m.aktif) && (t === 'Villa' ? m.villa : m.daire)}
              onPress={() => turSec(t)} />
          ))}
          {m.aktif && m.elle && <Btn yazi="↩ İsteğe göre" disabled={mesgul} onPress={() => yaz({ tur: null })} />}
          {soru === 'Başka yerden aldı mı?' && <Btn yazi="Almadı" disabled={mesgul} secili={m.baska_aldi === false} onPress={() => yaz({ baska_aldi: false, tur: null })} />}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row' }}>
        <Btn kirmizi secili={m.gosterme} disabled={mesgul} yazi={m.gosterme ? '🚫 Reklam gösterilmiyor (kaldır)' : '🚫 Reklam gösterme'} onPress={() => yaz({ gosterme: !m.gosterme })} />
      </View>
    </View>
  );
}

/** Reklam ekranı: hesaplanan listeler. yenile değişince tekrar çeker */
export function ReklamListeler({ yenile }: { yenile?: unknown }) {
  const [liste, setListe] = useState<ReklamMusteri[] | null>(null);
  const [acik, setAcik] = useState<Record<string, boolean>>({});
  const [limit, setLimit] = useState<Record<string, number>>({});
  const [mesgul, setMesgul] = useState('');
  const [hata, setHata] = useState('');

  const getir = useCallback(async () => {
    const { data, error } = await supabase.rpc('reklam_listeleri');
    if (error) { setHata('Listeler yüklenemedi, aşağı çekip yenile.'); return; }
    setHata('');
    setListe(data as ReklamMusteri[]);
  }, []);
  useEffect(() => { getir(); }, [getir, yenile]);

  async function yaz(id: string, alan: Alan) {
    setMesgul(id);
    const h = await reklamKaydet([id], alan);
    if (h) Alert.alert('Reklam', h); else await getir();
    setMesgul('');
  }

  if (!liste) return <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{hata || 'Listeler yükleniyor...'}</Text>;

  const bolumler: { key: string; baslik: string; aciklama: string; items: ReklamMusteri[] }[] = [
    { key: 'av', baslik: '🏡 Satın aldı: Villa', aciklama: 'Benzer kitle kaynağı. Kendileri reklamı görmez.', items: liste.filter(m => m.aldi && m.villa) },
    { key: 'ad', baslik: '🏢 Satın aldı: Daire', aciklama: 'Benzer kitle kaynağı. Kendileri reklamı görmez.', items: liste.filter(m => m.aldi && m.daire) },
    { key: 'kv', baslik: '🔎 Aktif: Villa', aciklama: 'Durumu Aktif, villa arayanlar.', items: liste.filter(m => m.aktif && m.villa) },
    { key: 'kd', baslik: '🔎 Aktif: Daire', aciklama: 'Durumu Aktif, daire arayanlar.', items: liste.filter(m => m.aktif && m.daire) },
    { key: 'g', baslik: '🚫 Reklam gösterme: müşteriler', aciklama: 'Senin seçtiklerin. Eklemek için: Müşteriler → ☑ Seç.', items: liste.filter(m => m.gosterme) },
    { key: 'b', baslik: '❓ Türü belli olmayanlar', aciklama: 'Villa mı daire mi seçersen listesine girer.', items: liste.filter(m => m.belirsiz) },
    { key: 'a', baslik: '💡 Satın almış olabilir', aciklama: 'Notunda "aldı / almış" geçiyor. Sen onaylamadan listeye girmez.', items: liste.filter(m => m.aday) },
  ].filter(b => b.items.length > 0 || !['b', 'a'].includes(b.key));

  return (
    <View style={{ gap: 10 }}>
      {hata ? <Text style={{ fontSize: 13, color: '#fca5a5' }}>{hata}</Text> : null}
      {bolumler.map(b => {
        const n = limit[b.key] ?? PARCA;
        return (
          <View key={b.key} style={{ borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: Radius.lg, overflow: 'hidden' }}>
            <TouchableOpacity onPress={() => setAcik(p => ({ ...p, [b.key]: !p[b.key] }))}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, backgroundColor: Colors.surfaceContainerHigh }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: Colors.onSurface }}>{b.baslik} <Text style={{ color: Colors.onSurfaceVariant, fontWeight: '600' }}>({b.items.length})</Text></Text>
                <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 }}>{b.aciklama}</Text>
              </View>
              <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant }}>{acik[b.key] ? '▾' : '▸'}</Text>
            </TouchableOpacity>
            {acik[b.key] && b.items.slice(0, n).map(m => (
              <View key={m.id} style={{ padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: Colors.surfaceContainerLow, opacity: mesgul === m.id ? 0.5 : 1 }}>
                <TouchableOpacity onPress={() => router.push(`/musteri/${m.id}` as any)}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{m.ad}{m.etiket ? <Text style={{ color: Colors.onSurfaceVariant }}> #{m.etiket}</Text> : null}</Text>
                  <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 }}>
                    {m.telefonVar ? m.telefon : "⚠️ Telefon yok, Meta'ya gidemez"}
                    {m.aldi ? ` · ${m.kimden === 'benden' ? 'senden aldı' : 'başka yerden aldı'}` : ''}
                    {m.gosterme && b.key !== 'g' ? ' · 🚫 reklam gösterilmiyor' : ''}
                  </Text>
                  {b.key === 'a' ? <Text style={{ fontSize: 13, color: Colors.onSurface, marginTop: 4 }}>{m.aday}</Text> : null}
                </TouchableOpacity>
                {['a', 'b', 'g'].includes(b.key) && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {b.key !== 'g' && TURLER.map(t => (
                      <Btn key={t} disabled={!!mesgul} yazi={b.key === 'a' ? `${t} aldı` : t} onPress={() => yaz(m.id, b.key === 'a' ? { baska_aldi: true, tur: [t] } : { tur: [t] })} />
                    ))}
                    {b.key === 'b' && m.aktif && <Btn disabled={!!mesgul} yazi="İkisi de" onPress={() => yaz(m.id, { tur: [...TURLER] })} />}
                    {b.key === 'a' && <Btn disabled={!!mesgul} yazi="Almadı" onPress={() => yaz(m.id, { baska_aldi: false })} />}
                    {b.key === 'g' && <Btn disabled={!!mesgul} yazi="↩ Göster" onPress={() => yaz(m.id, { gosterme: false })} />}
                  </View>
                )}
              </View>
            ))}
            {acik[b.key] && b.items.length > n && (
              <TouchableOpacity onPress={() => setLimit(p => ({ ...p, [b.key]: n + PARCA }))} style={{ padding: 12, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#60a5fa' }}>Devamını göster ({b.items.length - n})</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
    </View>
  );
}
