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
type Not = { id: string; metin: string; durum: string; created_at: string };
type Sohbet = { id: string; baslik: string; son_at: string; adet: number; suruyor: boolean };
type Istek = { id: string; metin: string; durum: string; sonuc: string | null; yeni_konu: boolean; basla_at: string | null; bitti_at: string | null; olaylar: Olay[] };

const yazi = { fontFamily: MONO, fontSize: 13, lineHeight: 19, color: R.yazi } as const;
const suruyor = (i: Istek) => i.durum === 'bekliyor' || i.durum === 'calisiyor';
const zamanYaz = (t: string) => {
  const d = new Date(t);
  const saat = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const gun = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  return gun === 0 ? saat : gun === 1 ? `Dün ${saat}` : d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit' });
};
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
  const [sohbetler, setSohbetler] = useState<Sohbet[]>([]);
  const [sohbet, setSohbet] = useState<string | null>(null); // null = yeni sohbet
  const [toplam, setToplam] = useState(0);
  const [panel, setPanel] = useState(false);
  const [notlar, setNotlar] = useState<Not[]>([]); // 📱 app notları (IPA linki, PC'ye alınacaklar)
  const [notAcik, setNotAcik] = useState(false);
  const [kod, setKod] = useState(''); // telefon kayıt kodu
  const [aciliyor, setAciliyor] = useState(false);
  const secili = useRef<string | null>(null); // geç gelen cevap başka sohbete yazılmasın
  const adet = useRef(15);
  const [gonderiyor, setGonderiyor] = useState(false);
  const [duruyor, setDuruyor] = useState<string | null>(null);
  const anahtar = useRef('');
  const altta = useRef(true); // kullanıcı yukarı kaydırdıysa ekranı aşağı çekme
  const kaydir = useRef<ScrollViewRef>(null);

  const liste = useCallback(async () => {
    const s = secili.current;
    if (!s) return;
    const { data, error } = await supabase.rpc('kod_liste', { p_anahtar: anahtar.current, p_mod: 'claude', p_sohbet: s, p_adet: adet.current });
    if (secili.current !== s) return;
    setKoptu(!!error);
    setAciliyor(false);
    if (!error && data) { setIsler(data.istekler ?? []); setToplam(data.toplam ?? 0); setNotlar(data.notlar ?? []); }
  }, []);
  const sohbetleriOku = useCallback(async (): Promise<Sohbet[]> => {
    const { data, error } = await supabase.rpc('kod_sohbetler', { p_anahtar: anahtar.current });
    setKoptu(!!error);
    if (error || !data) return [];
    setSohbetler(data);
    if (!secili.current) { // yeni sohbet ekranında da notlar güncel kalsın
      const { data: n } = await supabase.rpc('kod_liste', { p_anahtar: anahtar.current, p_mod: 'claude', p_adet: 1 });
      if (n) setNotlar(n.notlar ?? []);
    }
    return data;
  }, []);
  const sohbetAc = useCallback((id: string | null) => {
    setPanel(false); setNotAcik(false);
    if (id === secili.current) return;
    secili.current = id; adet.current = 15; altta.current = true;
    setSohbet(id); setIsler([]); setToplam(0); setAciliyor(!!id);
    liste();
  }, [liste]);
  const kontrol = useCallback(async () => {
    try {
      anahtar.current = await kodAnahtari();
      const { data, error } = await supabase.rpc('kod_cihaz_durum', { p_anahtar: anahtar.current });
      if (error) { setDurum('hata'); return; }
      setDurum(data?.durum ?? 'yok'); setKod(data?.kod ?? '');
      if (data?.durum !== 'aktif') return;
      const s = await sohbetleriOku();
      if (secili.current) liste();
      else if (s.length) sohbetAc(s[0].id); // ilk açılışta son sohbet
    } catch { setDurum('hata'); }
  }, [liste, sohbetleriOku, sohbetAc]);
  useEffect(() => {
    if (!acik) return;
    altta.current = true;
    setPanel(false); setNotAcik(false);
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

  useEffect(() => { // panel açıkken süren iş işareti güncel kalsın
    if (!acik || !panel || durum !== 'aktif') return;
    sohbetleriOku();
    const t = setInterval(sohbetleriOku, 5000);
    return () => clearInterval(t);
  }, [acik, panel, durum, sohbetleriOku]);

  const yaz = (t: string) => { setMetin(t); AsyncStorage.setItem(TASLAK, t).catch(() => {}); };
  const gonder = async () => {
    const t = metin.trim();
    if (!t || gonderiyor) return;
    setGonderiyor(true);
    const s = secili.current;
    const { data, error } = await supabase.rpc('kod_istek_ekle', { p_anahtar: anahtar.current, p_metin: t, p_yeni_konu: !s, p_mod: 'claude', p_sohbet: s });
    setGonderiyor(false);
    if (error) { Alert.alert('Gönderilemedi', error.message); return; }
    yaz(''); Keyboard.dismiss();
    altta.current = true;
    if (s) liste();
    else if (!secili.current) sohbetAc(data as string); // yeni sohbetin kimliği = ilk isteğin id'si
    sohbetleriOku();
  };
  const kaydet = async () => {
    const { data, error } = await supabase.rpc('kod_cihaz_kaydet', { p_anahtar: anahtar.current, p_ad: `${Platform.OS} telefon` });
    if (error) { Alert.alert('Kaydedilemedi', error.message); return; }
    setDurum(data?.durum ?? 'bekliyor'); setKod(data?.kod ?? '');
  };
  const notKapat = async (id: string) => {
    const { error } = await supabase.rpc('kod_not_durum', { p_anahtar: anahtar.current, p_id: id, p_durum: 'yapildi' });
    if (error) { Alert.alert('Kapatılamadı', error.message); return; }
    setNotlar(l => l.map(n => (n.id === id ? { ...n, durum: 'yapildi' } : n)));
  };
  const acikNot = notlar.filter(n => n.durum === 'acik').length;
  const durdur = async () => {
    if (!calisan) return;
    setDuruyor(calisan.id);
    const { error } = await supabase.rpc('kod_durdur', { p_anahtar: anahtar.current, p_id: calisan.id });
    if (error) { setDuruyor(null); Alert.alert('Durdurulamadı', error.message); return; }
    liste();
  };

  return (
    <Modal visible={acik} animationType="slide" onRequestClose={() => (panel ? setPanel(false) : kapat())} presentationStyle="fullScreen">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: R.zemin, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderColor: R.cizgi }}>
          {durum === 'aktif' && <Pressable onPress={() => { Keyboard.dismiss(); setPanel(true); }} hitSlop={12} style={{ marginRight: 14 }}><Text style={{ fontSize: 18, color: R.yazi }}>☰</Text></Pressable>}
          <Text style={[yazi, { flex: 1, fontWeight: '700', fontSize: 14 }]}><Text style={{ color: R.vurgu }}>✳ </Text>Claude Code <Text style={{ color: R.soluk, fontWeight: '400', fontSize: 11 }}>Opus</Text></Text>
          {koptu && <Text style={[yazi, { color: '#fbbf24', fontSize: 11, marginRight: 12 }]}>bağlantı yok</Text>}
          <Pressable onPress={kapat} hitSlop={12}><Text style={{ fontSize: 18, color: R.yazi }}>✕</Text></Pressable>
        </View>
        {durum === 'yukleniyor' && <ActivityIndicator color={R.vurgu} style={{ marginTop: 40 }} />}
        {durum === 'hata' && <Text style={[yazi, { padding: 20 }]} onPress={kontrol}>Bağlanamadı. Tekrar denemek için dokun.</Text>}
        {durum === 'yok' && (
          <View style={{ padding: 20, gap: 14 }}>
            <Text style={yazi}>Claude Code sadece kayıtlı telefondan çalışır. Bu telefonu kaydet; bilgisayardan bir kez onaylanınca açılır.</Text>
            <Pressable onPress={kaydet} style={{ borderWidth: 1, borderColor: R.vurgu, borderRadius: 6, paddingVertical: 11, alignItems: 'center' }}><Text style={[yazi, { color: R.vurgu, fontWeight: '700' }]}>Bu telefonu kaydet</Text></Pressable>
          </View>
        )}
        {durum === 'bekliyor' && (
          <View style={{ padding: 20, gap: 14 }}>
            <Text style={yazi}>Telefon kaydedildi, onay bekliyor.</Text>
            <Text selectable style={[yazi, { fontSize: 28, lineHeight: 36, fontWeight: '800', color: R.vurgu, letterSpacing: 6 }]}>{kod}</Text>
            <Text style={[yazi, { color: R.soluk }]}>Bilgisayarda Claude'a: "Jarvis kod telefonunu onayla {kod}" de.</Text>
            <Pressable onPress={kontrol} style={{ borderWidth: 1, borderColor: R.vurgu, borderRadius: 6, paddingVertical: 11, alignItems: 'center' }}><Text style={[yazi, { color: R.vurgu, fontWeight: '700' }]}>↻ Yenile</Text></Pressable>
          </View>
        )}
        {durum === 'aktif' && notAcik && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: insets.bottom + 14 }}>
            <Text style={[yazi, { color: R.vurgu }]} onPress={() => setNotAcik(false)}>‹ Sohbete dön</Text>
            {!notlar.length && <Text style={[yazi, { color: R.soluk }]}>Not yok. IPA linki ve bilgisayara alınacak değişiklikler buraya düşer.</Text>}
            {notlar.map(n => (
              <View key={n.id} style={[{ backgroundColor: R.kutu, borderRadius: 8, padding: 10, gap: 8 }, n.durum !== 'acik' && { opacity: 0.5 }]}>
                <Bicimli metin={n.metin} />
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={[yazi, { fontSize: 11, color: R.soluk, flex: 1 }]}>{zamanYaz(n.created_at)}</Text>
                  {n.durum === 'acik' ? <Pressable onPress={() => notKapat(n.id)} hitSlop={8}><Text style={[yazi, { color: R.vurgu }]}>✓ Yapıldı</Text></Pressable>
                    : <Text style={[yazi, { fontSize: 11, color: R.soluk }]}>yapıldı</Text>}
                </View>
              </View>
            ))}
          </ScrollView>
        )}
        {durum === 'aktif' && !notAcik && (
          <>
            <ScrollView ref={kaydir} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 18 }} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled"
              scrollEventThrottle={100}
              onScroll={e => { const n = e.nativeEvent; altta.current = n.contentOffset.y + n.layoutMeasurement.height > n.contentSize.height - 80; }}
              onContentSizeChange={() => { if (altta.current) kaydir.current?.scrollToEnd({ animated: false }); }}>
              {aciliyor && <ActivityIndicator color={R.vurgu} />}
              {!isler.length && !aciliyor && <Text style={[yazi, { color: R.soluk }]}>{sohbet ? '' : 'Yeni sohbet. '}Bilgisayardaki Claude Code gibi yaz.</Text>}
              {toplam > isler.length && isler.length > 0 && (
                <Pressable onPress={() => { adet.current += 15; altta.current = false; liste(); }} hitSlop={8}>
                  <Text style={[yazi, { fontSize: 11.5, color: R.vurgu, textAlign: 'center' }]}>↑ Daha eskileri göster ({toplam - isler.length})</Text>
                </Pressable>
              )}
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
            </View>
          </>
        )}
        {panel && (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
            <View style={{ width: '80%', maxWidth: 340, backgroundColor: R.kutu, borderRightWidth: 1, borderColor: R.cizgi, paddingTop: insets.top }}>
              <Pressable onPress={() => sohbetAc(null)} style={{ padding: 14, borderBottomWidth: 1, borderColor: R.cizgi }}>
                <Text style={[yazi, { color: R.vurgu, fontWeight: '700' }]}>+ Yeni sohbet</Text>
              </Pressable>
              <Pressable onPress={() => { setPanel(false); setNotAcik(true); }} style={{ padding: 14, borderBottomWidth: 1, borderColor: R.cizgi }}>
                <Text style={yazi}>📱 App notları{acikNot ? ` (${acikNot})` : ''}</Text>
              </Pressable>
              <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}>
                {!sohbetler.length && <Text style={[yazi, { color: R.soluk, padding: 14 }]}>Henüz sohbet yok.</Text>}
                {sohbetler.map(s => (
                  <Pressable key={s.id} onPress={() => sohbetAc(s.id)} style={{ paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderColor: R.cizgi, borderLeftWidth: 3, borderLeftColor: s.id === sohbet ? R.vurgu : 'transparent', backgroundColor: s.id === sohbet ? R.zemin : undefined }}>
                    <Text numberOfLines={2} style={[yazi, s.id === sohbet && { color: '#fff' }]}>{s.baslik.replace(/\s+/g, ' ')}</Text>
                    <Text style={[yazi, { fontSize: 11, color: s.suruyor ? R.vurgu : R.soluk }]}>{s.suruyor ? '✳ çalışıyor · ' : ''}{zamanYaz(s.son_at)} · {s.adet} mesaj</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
            <Pressable onPress={() => setPanel(false)} accessibilityLabel="Sohbet listesini kapat" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} />
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}
