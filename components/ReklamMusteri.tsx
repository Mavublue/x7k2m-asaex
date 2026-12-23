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
type Tur = (typeof TURLER)[number];
const varMi = (m: ReklamMusteri, t: Tur) => (t === 'Villa' ? m.villa : m.daire);

/** Villa/Daire butonu ne yazar. Aktif: ikisi birden seçilebilir, en az biri kalır. Satın alan: tek tür. */
function turAlani(m: ReklamMusteri, t: Tur): Alan | null {
  if (!m.aktif) return m.kimden === 'benden' ? { tur: [t] } : { baska_aldi: true, tur: [t] };
  const yeni = TURLER.filter(x => varMi(m, x) !== (x === t));
  return yeni.length ? { tur: yeni } : null;
}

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
  const turSec = (t: Tur) => { const alan = turAlani(m, t); if (alan) yaz(alan); };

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

/** Reklam ekranının listeleri. Hata olursa mesaj döner, eski liste ekranda kalır */
export function useReklamListe(yenile?: unknown) {
  const [liste, setListe] = useState<ReklamMusteri[] | null>(null);
  const [mesgul, setMesgul] = useState('');
  const [hata, setHata] = useState('');
  const getir = useCallback(async () => {
    const { data, error } = await supabase.rpc('reklam_listeleri');
    if (error) { setHata('Listeler yüklenemedi, aşağı çekip yenile.'); return; }
    setHata('');
    setListe(data as ReklamMusteri[]);
  }, []);
  useEffect(() => { getir(); }, [getir, yenile]);
  const yaz = useCallback(async (id: string, alan: Alan) => {
    setMesgul(id);
    const h = await reklamKaydet([id], alan);
    if (h) Alert.alert('Reklam', h); else await getir();
    setMesgul('');
  }, [getir]);
  return { liste, mesgul, hata, yaz };
}

/** Tek müşteri satırı. soru: cevap bekleyen satır (tür ya da "satın aldı mı") */
export function MusteriSatir({ m, mesgul, yaz, soru, sag, ilk }: {
  m: ReklamMusteri; mesgul: string; yaz: (id: string, alan: Alan) => void; soru?: 'tur' | 'aldi'; sag?: 'tur' | 'goster'; ilk?: boolean;
}) {
  const kapali = !!mesgul;
  const alt = [
    m.telefonVar ? m.telefon : "⚠️ Telefon yok, Meta'ya gidemez",
    m.aldi && (m.kimden === 'benden' ? 'Senden aldı' : 'Başka yerden aldı'),
    m.gosterme && sag !== 'goster' && '🚫 Reklam gösterilmiyor',
  ].filter(Boolean).join(' · ');
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 12, borderTopWidth: ilk ? 0 : 1, borderTopColor: Colors.surfaceContainerHigh, opacity: mesgul === m.id ? 0.5 : 1 }}>
      <TouchableOpacity onPress={() => router.push(`/musteri/${m.id}` as any)} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150 }}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{m.ad}{m.etiket ? <Text style={{ color: Colors.onSurfaceVariant }}> #{m.etiket}</Text> : null}</Text>
        <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 }}>{alt}</Text>
        {soru === 'aldi' ? <Text style={{ fontSize: 13, color: Colors.onSurface, marginTop: 4 }}>{m.aday}</Text> : null}
      </TouchableOpacity>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {soru === 'aldi' && <>
          {TURLER.map(t => <Btn key={t} disabled={kapali} yazi={`${t} aldı`} onPress={() => yaz(m.id, { baska_aldi: true, tur: [t] })} />)}
          <Btn disabled={kapali} yazi="Almadı" onPress={() => yaz(m.id, { baska_aldi: false })} />
        </>}
        {soru === 'tur' && <>
          {TURLER.map(t => <Btn key={t} disabled={kapali} yazi={t} onPress={() => yaz(m.id, { tur: [t] })} />)}
          {m.aktif && <Btn disabled={kapali} yazi="İkisi de" onPress={() => yaz(m.id, { tur: [...TURLER] })} />}
        </>}
        {sag === 'tur' && <>
          {m.aktif && m.elle && <Btn disabled={kapali} yazi="↩ İsteğe göre" onPress={() => yaz(m.id, { tur: null })} />}
          {TURLER.filter(t => !m.satisli || varMi(m, t)).map(t => ( // satış kaydından gelen tür değişmez
            <Btn key={t} disabled={kapali || m.satisli} secili={varMi(m, t)} yazi={`${varMi(m, t) ? '✓ ' : ''}${t}`} onPress={() => { const alan = turAlani(m, t); if (alan) yaz(m.id, alan); }} />
          ))}
        </>}
        {sag === 'goster' && <Btn disabled={kapali} yazi="↩ Göster" onPress={() => yaz(m.id, { gosterme: false })} />}
      </View>
    </View>
  );
}
