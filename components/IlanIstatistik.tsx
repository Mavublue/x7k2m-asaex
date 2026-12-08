import { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet } from 'react-native';
import { supabase } from '../lib/supabase';
import { musteriSirala } from '../lib/musteriSirala';
import { Colors } from '../constants/theme';

type M = { id: string; ad: string | null; soyad: string | null; telefon: string | null; etiketler: string | null; durum: string | null };
type Oturum = { paket_token: string | null; ilan_id: string | null; device_id: string | null; baslama_at: string; son_aktif_at: string };
type Kart = { ilan_id: string; device_id: string | null; toplam_sure_sn: number };

function sureYaz(sn: number): string {
  if (sn < 60) return `${sn} sn`;
  const d = Math.floor(sn / 60), s = sn % 60;
  return s ? `${d} dk ${s} sn` : `${d} dk`;
}
function tarihSaat(iso: string): string {
  return new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/[\s()+-]/g, '');
const mAd = (m: M) => `${m.etiketler ? `#${m.etiketler.trim()} ` : ''}${[m.ad, m.soyad].filter(Boolean).join(' ')}`;

export default function IlanIstatistik({ ilanId }: { ilanId: string }) {
  const [acik, setAcik] = useState(false);
  const [musteriler, setMusteriler] = useState<M[]>([]);
  const [ara, setAra] = useState('');
  const [secili, setSecili] = useState<M | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [oturumlar, setOturumlar] = useState<Oturum[]>([]);
  const [kartlar, setKartlar] = useState<Kart[]>([]);
  const [hata, setHata] = useState('');

  useEffect(() => {
    if (!acik || musteriler.length) return;
    supabase.from('musteriler').select('id, ad, soyad, telefon, etiketler, durum').order('ad')
      .then(({ data }) => { if (data) setMusteriler(musteriSirala(data as M[])); });
  }, [acik, musteriler.length]);

  async function sec(m: M) {
    setSecili(m); setAra(''); setYukleniyor(true); setHata('');
    const [o, k] = await Promise.all([
      supabase.rpc('get_musteri_oturumlari', { p_musteri_id: m.id }),
      supabase.rpc('get_musteri_kart_gorunumleri', { p_musteri_id: m.id }),
    ]);
    if (o.error || k.error) setHata((o.error ?? k.error)!.message);
    setOturumlar(((o.data ?? []) as Oturum[]).filter(x => x.ilan_id === ilanId));
    setKartlar(((k.data ?? []) as Kart[]).filter(x => x.ilan_id === ilanId));
    setYukleniyor(false);
  }

  const sonuclar = useMemo(() => {
    const q = ara.trim();
    if (!q) return [];
    const ql = q.toLocaleLowerCase('tr'), qn = norm(q);
    return musteriler.filter(m => {
      const ad = `${m.ad ?? ''} ${m.soyad ?? ''}`.toLocaleLowerCase('tr');
      const etk = (m.etiketler ?? '').toLocaleLowerCase('tr');
      return ad.includes(ql) || etk.includes(ql.replace('#', '')) || (qn.length >= 3 && norm(m.telefon ?? '').includes(qn));
    }).slice(0, 8);
  }, [ara, musteriler]);

  const oturumSn = (o: Oturum) => Math.max(0, Math.round((new Date(o.son_aktif_at).getTime() - new Date(o.baslama_at).getTime()) / 1000));
  const toplamSn = oturumlar.reduce((t, o) => t + oturumSn(o), 0);
  const kartSn = kartlar.reduce((t, k) => t + k.toplam_sure_sn, 0);
  const cihaz = new Set(oturumlar.map(o => o.device_id).filter(Boolean)).size;
  const bakti = oturumlar.length > 0 || kartSn > 0;
  const son = oturumlar.length ? oturumlar.reduce((a, b) => (a.baslama_at > b.baslama_at ? a : b)).baslama_at : null;

  return (
    <View style={{ marginBottom: 24 }}>
      <TouchableOpacity onPress={() => setAcik(a => !a)} style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={s.title}>📊 İstatistikler</Text>
        <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginLeft: 6, flex: 1 }}>müşteri bu ilana baktı mı?</Text>
        <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>{acik ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {acik && (
        <View style={{ marginTop: 12 }}>
          {secili ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Text style={{ fontWeight: '700', fontSize: 15, color: Colors.onSurface, flexShrink: 1 }}>{mAd(secili)}</Text>
              <TouchableOpacity onPress={() => { setSecili(null); setOturumlar([]); setKartlar([]); }} style={s.degistir}>
                <Text style={{ fontSize: 12, color: Colors.onSurface }}>Değiştir</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View>
              <TextInput value={ara} onChangeText={setAra} placeholder="Müşteri ara (ad, #etiket, telefon)…" placeholderTextColor={Colors.outline} style={s.input} />
              {sonuclar.map(m => (
                <TouchableOpacity key={m.id} onPress={() => sec(m)} style={s.satir}>
                  <Text style={{ fontSize: 14, color: Colors.onSurface }}>
                    <Text style={{ fontWeight: '700' }}>{mAd(m)}</Text>{m.telefon ? ` · ${m.telefon}` : ''}
                  </Text>
                </TouchableOpacity>
              ))}
              {ara.trim() !== '' && sonuclar.length === 0 && <Text style={s.soluk}>Müşteri bulunamadı</Text>}
            </View>
          )}
          {secili && yukleniyor && <Text style={s.soluk}>Yükleniyor…</Text>}
          {secili && !yukleniyor && !!hata && <Text style={{ fontSize: 13, color: Colors.error }}>Hata: {hata}</Text>}
          {secili && !yukleniyor && !hata && (bakti ? (
            <View style={{ gap: 6 }}>
              <Text style={{ fontWeight: '700', fontSize: 14, color: '#4ade80' }}>
                👁 Baktı{oturumlar.length ? ` · toplam ${sureYaz(toplamSn)} · ${oturumlar.length} kez açtı` : ''}
              </Text>
              {kartSn > 0 && <Text style={s.metin}>👀 Listede kartı {sureYaz(kartSn)} gördü</Text>}
              {son && <Text style={s.soluk}>Son bakış: {tarihSaat(son)} · {cihaz} cihaz</Text>}
              {[...oturumlar].sort((a, b) => b.baslama_at.localeCompare(a.baslama_at)).map((o, i) => (
                <Text key={i} style={[s.metin, { fontSize: 13 }]}>🕐 {tarihSaat(o.baslama_at)} · {sureYaz(oturumSn(o))}</Text>
              ))}
            </View>
          ) : (
            <Text style={s.metin}>Bu müşteri bu ilana bakmadı.</Text>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '700', color: Colors.onSurface },
  input: { borderWidth: 1, borderColor: Colors.outlineVariant, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: Colors.onSurface, backgroundColor: Colors.surfaceContainer },
  satir: { paddingVertical: 10, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: Colors.outlineVariant },
  degistir: { backgroundColor: Colors.surfaceContainerHigh, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  soluk: { fontSize: 13, color: Colors.onSurfaceVariant, marginTop: 6 },
  metin: { fontSize: 14, color: Colors.onSurface },
});
