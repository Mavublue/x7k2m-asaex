import { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet, Modal, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { musteriSirala } from '../lib/musteriSirala';
import { Colors } from '../constants/theme';

type M = { id: string; ad: string | null; soyad: string | null; telefon: string | null; etiketler: string | null; durum: string | null };
type Oturum = { paket_token: string | null; ilan_id: string | null; device_id: string | null; baslama_at: string; son_aktif_at: string };
type Bakan = { musteri_id: string; ad: string | null; soyad: string | null; etiketler: string | null; toplam_sn: number; acilis: number; son_bakis: string | null; kart_sn: number };
type Paylasim = { paylasildigi_tarih: string; paket_token: string | null };
type Kart = { paket_token: string; ilan_id: string; device_id: string | null; toplam_sure_sn: number };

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

export default function IlanIstatistik({ ilanId, visible, onClose }: { ilanId: string; visible: boolean; onClose: () => void }) {
  const acik = visible;
  const [musteriler, setMusteriler] = useState<M[]>([]);
  const [ara, setAra] = useState('');
  const [secili, setSecili] = useState<M | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [oturumlar, setOturumlar] = useState<Oturum[]>([]);
  const [kartlar, setKartlar] = useState<Kart[]>([]);
  const [tumOturum, setTumOturum] = useState<Oturum[]>([]);
  const [tumKart, setTumKart] = useState<Kart[]>([]);
  const [paylasimlar, setPaylasimlar] = useState<Paylasim[]>([]);
  const [bakanlar, setBakanlar] = useState<Bakan[] | null>(null);
  const [siralama, setSiralama] = useState<'cok' | 'az' | 'son'>('cok');
  const [hata, setHata] = useState('');

  useEffect(() => {
    if (!acik || musteriler.length) return;
    supabase.from('musteriler').select('id, ad, soyad, telefon, etiketler, durum').order('ad')
      .then(({ data }) => { if (data) setMusteriler(musteriSirala(data as M[])); });
  }, [acik, musteriler.length]);

  useEffect(() => {
    if (!acik) return;
    supabase.rpc('get_ilan_bakanlar', { p_ilan_id: ilanId }).then(({ data }) => setBakanlar((data ?? []) as Bakan[]));
  }, [acik, ilanId]);

  const bakanSirali = useMemo(() => {
    const l = [...(bakanlar ?? [])];
    const t = (b: Bakan) => b.toplam_sn + b.kart_sn;
    if (siralama === 'cok') l.sort((a, b) => t(b) - t(a));
    else if (siralama === 'az') l.sort((a, b) => t(a) - t(b));
    else l.sort((a, b) => (b.son_bakis ?? '').localeCompare(a.son_bakis ?? ''));
    return l;
  }, [bakanlar, siralama]);

  async function sec(m: M) {
    setSecili(m); setAra(''); setYukleniyor(true); setHata('');
    const [o, k, g] = await Promise.all([
      supabase.rpc('get_musteri_oturumlari', { p_musteri_id: m.id }),
      supabase.rpc('get_musteri_kart_gorunumleri', { p_musteri_id: m.id }),
      supabase.from('musteri_paylasim_gecmisi').select('paylasildigi_tarih, paket_token').eq('musteri_id', m.id).eq('ilan_id', ilanId).order('paylasildigi_tarih', { ascending: false }),
    ]);
    if (o.error || k.error) setHata((o.error ?? k.error)!.message);
    const to = (o.data ?? []) as Oturum[], tk = (k.data ?? []) as Kart[];
    setTumOturum(to); setTumKart(tk);
    setOturumlar(to.filter(x => x.ilan_id === ilanId));
    setKartlar(tk.filter(x => x.ilan_id === ilanId));
    setPaylasimlar((g.data ?? []) as Paylasim[]);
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
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
          <View style={{ backgroundColor: Colors.surfaceContainerLow, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '85%' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <Text style={s.title}>📊 İstatistikler</Text>
              <Text style={{ fontSize: 12, color: Colors.onSurfaceVariant, marginLeft: 6, flex: 1 }}>müşteri bu ilana baktı mı?</Text>
              <TouchableOpacity onPress={onClose} hitSlop={10}><Text style={{ fontSize: 20, color: Colors.onSurfaceVariant }}>✕</Text></TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
      {acik && (
        <View style={{ marginTop: 12 }}>
          {secili ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Text style={{ fontWeight: '700', fontSize: 15, color: Colors.onSurface, flexShrink: 1 }}>{mAd(secili)}</Text>
              <TouchableOpacity onPress={() => { setSecili(null); setOturumlar([]); setKartlar([]); setPaylasimlar([]); setTumOturum([]); setTumKart([]); }} style={s.degistir}>
                <Text style={{ fontSize: 12, color: Colors.onSurface }}>Değiştir</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View>
              <TextInput value={ara} onChangeText={setAra} placeholder="Başka müşteri ara (ad, #etiket, telefon)…" placeholderTextColor={Colors.outline} style={s.input} />
              {sonuclar.map(m => (
                <TouchableOpacity key={m.id} onPress={() => sec(m)} style={s.satir}>
                  <Text style={{ fontSize: 14, color: Colors.onSurface }}>
                    <Text style={{ fontWeight: '700' }}>{mAd(m)}</Text>{m.telefon ? ` · ${m.telefon}` : ''}
                  </Text>
                </TouchableOpacity>
              ))}
              {ara.trim() !== '' && sonuclar.length === 0 && <Text style={s.soluk}>Müşteri bulunamadı</Text>}
              {ara.trim() === '' && (bakanlar === null ? (
                <Text style={s.soluk}>Yükleniyor…</Text>
              ) : bakanlar.length === 0 ? (
                <Text style={s.soluk}>Bu ilana henüz kimse bakmamış.</Text>
              ) : (
                <View style={{ marginTop: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                    <Text style={{ fontWeight: '700', fontSize: 14, color: Colors.onSurface }}>👁 Bakanlar ({bakanlar.length})</Text>
                    {([['cok', 'En çok'], ['az', 'En az'], ['son', 'Son bakan']] as const).map(([k, l]) => (
                      <TouchableOpacity key={k} onPress={() => setSiralama(k)} style={{ borderRadius: 9999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: siralama === k ? Colors.primary : Colors.surfaceContainerHigh }}>
                        <Text style={{ fontSize: 12, color: Colors.onSurface }}>{l}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {bakanSirali.map(b => (
                    <TouchableOpacity key={b.musteri_id} onPress={() => sec({ id: b.musteri_id, ad: b.ad, soyad: b.soyad, etiketler: b.etiketler, telefon: null, durum: null })} style={s.satir}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.onSurface }}>{b.etiketler ? `#${b.etiketler.trim()} ` : ''}{[b.ad, b.soyad].filter(Boolean).join(' ')}</Text>
                      <Text style={s.soluk}>
                        {b.acilis > 0 ? `👁 ${sureYaz(b.toplam_sn)} · ${b.acilis} kez` : '👀 sadece listede gördü'}
                        {b.kart_sn > 0 && b.acilis > 0 ? ` · listede ${sureYaz(b.kart_sn)}` : b.kart_sn > 0 ? ` (${sureYaz(b.kart_sn)})` : ''}
                        {b.son_bakis ? ` · ${tarihSaat(b.son_bakis)}` : ''}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </View>
          )}
          {secili && yukleniyor && <Text style={s.soluk}>Yükleniyor…</Text>}
          {secili && !yukleniyor && !!hata && <Text style={{ fontSize: 13, color: Colors.error }}>Hata: {hata}</Text>}
          {secili && !yukleniyor && !hata && paylasimlar.map((p, i) => {
            const pt = p.paket_token;
            const ilanActi = oturumlar.filter(o => (pt ? o.paket_token === pt : !o.paket_token));
            const listeActi = pt ? tumOturum.some(o => o.paket_token === pt && !o.ilan_id) : false;
            const kSn = pt ? tumKart.filter(k => k.paket_token === pt && k.ilan_id === ilanId).reduce((t, k) => t + k.toplam_sure_sn, 0) : 0;
            const sn = ilanActi.reduce((t, o) => t + oturumSn(o), 0);
            let durum = '⛔ Linki hiç açmadı', renk = Colors.error;
            if (ilanActi.length) { durum = `✅ İlanı açtı · ${sureYaz(sn)}`; renk = '#4ade80'; }
            else if (pt && kSn > 0) { durum = `👀 Listede kartı gördü (${sureYaz(kSn)}), ilana tıklamadı`; renk = '#fbbf24'; }
            else if (pt && listeActi) { durum = '📭 Listeyi açtı ama bu ilanı görmedi'; renk = '#fbbf24'; }
            return (
              <View key={i} style={{ backgroundColor: Colors.surfaceContainer, borderRadius: 8, padding: 10, marginBottom: 8 }}>
                <Text style={s.soluk}>{pt ? '📋 Liste olarak' : '🔗 Tek ilan olarak'} gönderildi · {tarihSaat(p.paylasildigi_tarih)}</Text>
                <Text style={{ color: renk, fontWeight: '600', fontSize: 13, marginTop: 2 }}>{durum}</Text>
              </View>
            );
          })}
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
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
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
