import type { ScrollViewRef } from '../lib/refTipleri';
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Modal, Platform, KeyboardAvoidingView, Keyboard, Alert, Linking, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { kodAnahtari } from '../lib/kodAnahtar';

// ⌨️ Claude Code ekranı: terminal görünümü. İş sunucudaki jarvis-kod konteynerinde sürer (mod='claude'),
// ekran kapansa da devam eder; sadece kayıtlı telefondan çalışır.
const R = { zemin: '#0b0b0c', yazi: '#e6e4df', soluk: '#8b8983', vurgu: '#d97757', kutu: '#17171a', cizgi: '#2b2b2f', kod: '#a5c8ff', hata: '#f87171' };
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
const TASLAK = 'claude_terminal_taslak';
type Olay = { tur: string; metin: string; at: string };
type Istek = { id: string; metin: string; durum: string; sonuc: string | null; yeni_konu: boolean; basla_at: string | null; bitti_at: string | null; olaylar: Olay[] };

const yazi = { fontFamily: MONO, fontSize: 13, lineHeight: 19, color: R.yazi } as const;
const suruyor = (i: Istek) => i.durum === 'bekliyor' || i.durum === 'calisiyor';
const sureYaz = (sn: number) => (sn < 60 ? `${sn} sn` : `${Math.floor(sn / 60)} dk ${sn % 60} sn`);

// **kalın**, `kod`, [yazı](adres), çıplak adres
function satirIci(t: string): ReactNode[] {
  return t.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s)<>]+)/g).filter(Boolean).map((p, n) => {
    if (/^\*\*[^*]+\*\*$/.test(p)) return <Text key={n} style={{ fontWeight: '700', color: '#fff' }}>{p.slice(2, -2)}</Text>;
    if (/^`[^`]+`$/.test(p)) return <Text key={n} style={{ color: R.kod }}>{p.slice(1, -1)}</Text>;
    const l = p.match(/^\[([^\]]+)\]\((.+)\)$/);
    const adres = l ? l[2] : /^https?:\/\//.test(p) ? p : null;
    if (adres) return <Text key={n} style={{ color: R.kod, textDecorationLine: 'underline' }} onPress={() => { Linking.openURL(adres).catch(() => {}); }}>{l ? l[1] : p}</Text>;
    return p;
  });
}

const Bicimli = memo(function Bicimli({ metin }: { metin: string }) {
  const cikti: ReactNode[] = [];
  const s = metin.split('\n');
  for (let i = 0; i < s.length; i++) {
    const t = s[i];
    if (/^\s*```/.test(t)) {
      const govde: string[] = [];
      while (++i < s.length && !/^\s*```/.test(s[i])) govde.push(s[i]);
      cikti.push(
        <ScrollView key={i} horizontal style={{ backgroundColor: R.kutu, borderRadius: 6, marginVertical: 4 }} contentContainerStyle={{ padding: 10 }}>
          <Text selectable style={[yazi, { fontSize: 12, color: R.kod }]}>{govde.join('\n')}</Text>
        </ScrollView>);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(t)) {
      const satir: string[][] = [];
      for (; i < s.length && /^\s*\|.*\|\s*$/.test(s[i]); i++) {
        if (!/^[\s|:-]+$/.test(s[i])) satir.push(s[i].trim().slice(1, -1).split('|').map(h => h.trim()));
      }
      i--;
      const sutun = Math.max(0, ...satir.map(r => r.length));
      const en = Array.from({ length: sutun }, (_, k) => Math.min(220, 18 + 8 * Math.max(...satir.map(r => (r[k] ?? '').length))));
      cikti.push(
        <ScrollView key={i} horizontal style={{ marginVertical: 4 }}>
          <View style={{ borderWidth: 1, borderColor: R.cizgi, borderRadius: 6 }}>
            {satir.map((r, n) => (
              <View key={n} style={{ flexDirection: 'row', backgroundColor: n ? undefined : R.kutu, borderTopWidth: n ? 1 : 0, borderColor: R.cizgi }}>
                {en.map((w, k) => <Text key={k} selectable style={[yazi, { width: w, padding: 6, fontSize: 12 }, !n && { fontWeight: '700' }]}>{satirIci(r[k] ?? '')}</Text>)}
              </View>
            ))}
          </View>
        </ScrollView>);
      continue;
    }
    if (!t.trim()) { cikti.push(<View key={i} style={{ height: 7 }} />); continue; }
    const b = t.match(/^#{1,6}\s+(.*)$/);
    if (b) { cikti.push(<Text key={i} selectable style={[yazi, { fontWeight: '700', fontSize: 14, color: '#fff', marginTop: 4 }]}>{satirIci(b[1])}</Text>); continue; }
    const m = t.match(/^(\s*)([-*]|\d+[.)])\s+(.*)$/);
    if (m) {
      cikti.push(
        <View key={i} style={{ flexDirection: 'row', paddingLeft: Math.min(m[1].length, 8) * 5 }}>
          <Text style={[yazi, { color: R.soluk }]}>{/\d/.test(m[2]) ? m[2] : '•'} </Text>
          <Text selectable style={[yazi, { flex: 1 }]}>{satirIci(m[3])}</Text>
        </View>);
      continue;
    }
    cikti.push(<Text key={i} selectable style={yazi}>{satirIci(t)}</Text>);
  }
  return <View>{cikti}</View>;
});

function Madde({ renk = R.yazi, children }: { renk?: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      <Text style={[yazi, { color: renk, width: 18 }]}>●</Text>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  );
}

// İlk satır özet, kalanı komutun/değişikliğin kendisi (dokununca açılır)
function Arac({ metin }: { metin: string }) {
  const [acik, setAcik] = useState(false);
  const n = metin.indexOf('\n');
  const ozet = n < 0 ? metin : metin.slice(0, n);
  return (
    <Pressable onPress={() => setAcik(a => !a)} style={{ paddingLeft: 18 }}>
      <Text numberOfLines={acik ? undefined : 1} style={[yazi, { fontSize: 11.5, color: R.soluk }]}>{ozet}{n >= 0 && !acik ? '  ▸' : ''}</Text>
      {acik && n >= 0 && <Text selectable style={[yazi, { fontSize: 11, lineHeight: 16, color: R.kod, backgroundColor: R.kutu, padding: 8, borderRadius: 6, marginTop: 3 }]}>{metin.slice(n + 1)}</Text>}
    </Pressable>
  );
}

const Is = memo(function Is({ i }: { i: Istek }) {
  const olay = i.olaylar ?? [];
  const sonuc = (i.sonuc ?? '').trim();
  const son = olay.reduce((a, o, n) => (o.tur === 'metin' ? n : a), -1);
  // Sonuç, son yazıyla aynıysa iki kez gösterme (olay metni 4000 harfte kesilir → tam olanı göster)
  const ayni = son >= 0 && !!sonuc && sonuc.startsWith(olay[son].metin.slice(0, 3900));
  return (
    <View style={{ gap: 8 }}>
      {i.yeni_konu && <Text style={[yazi, { fontSize: 11, color: R.soluk, textAlign: 'center' }]}>──── yeni konu ────</Text>}
      <View style={{ flexDirection: 'row', backgroundColor: R.kutu, borderRadius: 6, padding: 8 }}>
        <Text style={[yazi, { color: R.vurgu, width: 18, fontWeight: '700' }]}>{'>'}</Text>
        <Text selectable style={[yazi, { flex: 1, color: '#fff' }]}>{i.metin}</Text>
      </View>
      {olay.map((o, n) => (o.tur === 'arac' ? <Arac key={o.at + n} metin={o.metin} />
        : o.tur === 'hata' ? <Madde key={o.at + n} renk={R.hata}><Text selectable style={[yazi, { color: R.hata }]}>{o.metin}</Text></Madde>
          : <Madde key={o.at + n}><Bicimli metin={ayni && n === son ? sonuc : o.metin} /></Madde>))}
      {!!sonuc && !ayni && !suruyor(i) && i.durum !== 'durduruldu' && !(i.durum === 'hata' && olay.some(o => o.tur === 'hata')) && <Madde renk={i.durum === 'hata' ? R.hata : undefined}><Bicimli metin={sonuc} /></Madde>}
      {i.durum === 'durduruldu' && <Text style={[yazi, { color: '#fbbf24' }]}>■ Durduruldu. Yazarsan kaldığı yerden devam eder.</Text>}
      {i.durum === 'bekliyor' && <Text style={[yazi, { color: R.soluk }]}>… sırada</Text>}
    </View>
  );
}, (a, b) => a.i.durum === b.i.durum && a.i.sonuc === b.i.sonuc && a.i.olaylar?.length === b.i.olaylar?.length
  && a.i.olaylar?.at(-1)?.at === b.i.olaylar?.at(-1)?.at);

function Sayac({ bas }: { bas: string | null }) {
  const [, tik] = useState(0);
  useEffect(() => { const t = setInterval(() => tik(x => x + 1), 1000); return () => clearInterval(t); }, []);
  const sn = bas ? Math.max(0, Math.floor((Date.now() - new Date(bas).getTime()) / 1000)) : 0;
  return <Text style={[yazi, { color: R.vurgu, flex: 1 }]}>{bas ? `✳ çalışıyor… ${sureYaz(sn)}` : '✳ sırada…'}</Text>;
}

export default function ClaudeTerminal({ acik, kapat }: { acik: boolean; kapat: () => void }) {
  const insets = useSafeAreaInsets();
  const [durum, setDurum] = useState<'yukleniyor' | 'yok' | 'bekliyor' | 'aktif' | 'hata'>('yukleniyor');
  const [isler, setIsler] = useState<Istek[]>([]);
  const [koptu, setKoptu] = useState(false);
  const [metin, setMetin] = useState('');
  const [yeniKonu, setYeniKonu] = useState(false);
  const [gonderiyor, setGonderiyor] = useState(false);
  const [duruyor, setDuruyor] = useState<string | null>(null);
  const anahtar = useRef('');
  const altta = useRef(true); // kullanıcı yukarı kaydırdıysa ekranı aşağı çekme
  const kaydir = useRef<ScrollViewRef>(null);

  const liste = useCallback(async () => {
    const { data, error } = await supabase.rpc('kod_liste', { p_anahtar: anahtar.current, p_mod: 'claude' });
    setKoptu(!!error);
    if (!error && data) setIsler(data.istekler ?? []);
  }, []);
  const kontrol = useCallback(async () => {
    try {
      anahtar.current = await kodAnahtari();
      const { data, error } = await supabase.rpc('kod_cihaz_durum', { p_anahtar: anahtar.current });
      if (error) { setDurum('hata'); return; }
      setDurum(data?.durum ?? 'yok');
      if (data?.durum === 'aktif') liste();
    } catch { setDurum('hata'); }
  }, [liste]);
  useEffect(() => {
    if (!acik) return;
    altta.current = true;
    kontrol();
    AsyncStorage.getItem(TASLAK).then(t => { if (t) setMetin(m => m || t); }).catch(() => {});
  }, [acik, kontrol]);

  const calisan = isler.find(i => i.durum === 'calisiyor') ?? isler.find(i => i.durum === 'bekliyor');
  const surer = !!calisan;
  useEffect(() => {
    if (!acik || durum !== 'aktif') return;
    const t = setInterval(liste, surer ? 2000 : 15000);
    return () => clearInterval(t);
  }, [acik, durum, surer, liste]);

  const yaz = (t: string) => { setMetin(t); AsyncStorage.setItem(TASLAK, t).catch(() => {}); };
  const gonder = async () => {
    const t = metin.trim();
    if (!t || gonderiyor) return;
    setGonderiyor(true);
    const { error } = await supabase.rpc('kod_istek_ekle', { p_anahtar: anahtar.current, p_metin: t, p_yeni_konu: yeniKonu, p_mod: 'claude' });
    setGonderiyor(false);
    if (error) { Alert.alert('Gönderilemedi', error.message); return; }
    yaz(''); setYeniKonu(false); Keyboard.dismiss();
    altta.current = true;
    liste();
  };
  const durdur = async () => {
    if (!calisan) return;
    setDuruyor(calisan.id);
    const { error } = await supabase.rpc('kod_durdur', { p_anahtar: anahtar.current, p_id: calisan.id });
    if (error) { setDuruyor(null); Alert.alert('Durdurulamadı', error.message); return; }
    liste();
  };

  return (
    <Modal visible={acik} animationType="slide" onRequestClose={kapat} presentationStyle="fullScreen">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: R.zemin, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderColor: R.cizgi }}>
          <Text style={[yazi, { flex: 1, fontWeight: '700', fontSize: 14 }]}><Text style={{ color: R.vurgu }}>✳ </Text>Claude Code <Text style={{ color: R.soluk, fontWeight: '400', fontSize: 11 }}>Opus</Text></Text>
          {koptu && <Text style={[yazi, { color: '#fbbf24', fontSize: 11, marginRight: 12 }]}>bağlantı yok</Text>}
          <Pressable onPress={kapat} hitSlop={12}><Text style={{ fontSize: 18, color: R.yazi }}>✕</Text></Pressable>
        </View>
        {durum === 'yukleniyor' && <ActivityIndicator color={R.vurgu} style={{ marginTop: 40 }} />}
        {durum === 'hata' && <Text style={[yazi, { padding: 20 }]} onPress={kontrol}>Bağlanamadı. Tekrar denemek için dokun.</Text>}
        {(durum === 'yok' || durum === 'bekliyor') && <Text style={[yazi, { padding: 20 }]}>Bu telefon kayıtlı değil. Önce Jarvis ekranının üstündeki 🛠 Kod Modu'ndan telefonu kaydet.</Text>}
        {durum === 'aktif' && (
          <>
            <ScrollView ref={kaydir} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 18 }} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled"
              scrollEventThrottle={100}
              onScroll={e => { const n = e.nativeEvent; altta.current = n.contentOffset.y + n.layoutMeasurement.height > n.contentSize.height - 80; }}
              onContentSizeChange={() => { if (altta.current) kaydir.current?.scrollToEnd({ animated: false }); }}>
              {!isler.length && <Text style={[yazi, { color: R.soluk }]}>Bilgisayardaki Claude Code gibi yaz.</Text>}
              {isler.map(i => <Is key={i.id} i={i} />)}
            </ScrollView>
            <View style={{ borderTopWidth: 1, borderColor: R.cizgi, padding: 10, paddingBottom: Math.max(insets.bottom, 10), gap: 8 }}>
              {calisan && (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Sayac bas={calisan.durum === 'calisiyor' ? calisan.basla_at : null} />
                  <Pressable onPress={durdur} disabled={duruyor === calisan.id} hitSlop={8} style={{ borderWidth: 1, borderColor: R.hata, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 5 }}>
                    <Text style={[yazi, { color: R.hata, fontWeight: '700' }]}>{duruyor === calisan.id ? 'duruyor…' : '■ Durdur'}</Text>
                  </Pressable>
                </View>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', borderWidth: 1, borderColor: R.cizgi, borderRadius: 8, paddingHorizontal: 10 }}>
                <Text style={[yazi, { color: R.vurgu, fontWeight: '700', paddingBottom: 11, marginRight: 6 }]}>{'>'}</Text>
                <TextInput value={metin} onChangeText={yaz} multiline maxLength={8000} placeholder="Claude'a yaz…" placeholderTextColor={R.soluk}
                  style={{ flex: 1, color: '#fff', fontFamily: MONO, fontSize: 14, maxHeight: 150, paddingVertical: 10 }} />
                <Pressable onPress={gonder} disabled={!metin.trim() || gonderiyor} hitSlop={8} style={{ paddingBottom: 9, paddingLeft: 10, opacity: metin.trim() && !gonderiyor ? 1 : 0.35 }}>
                  <Text style={{ color: R.vurgu, fontSize: 18, fontWeight: '800' }}>⏎</Text>
                </Pressable>
              </View>
              <Pressable onPress={() => setYeniKonu(v => !v)} hitSlop={6}>
                <Text style={[yazi, { fontSize: 11.5, color: yeniKonu ? R.vurgu : R.soluk }]}>{yeniKonu ? '☑' : '☐'} Yeni konu</Text>
              </Pressable>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}
