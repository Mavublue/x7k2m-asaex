import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, FlatList, ActivityIndicator, StyleSheet, Alert, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from '../lib/webview';
import { supabase } from '../lib/supabase';
import { Colors, Radius, Spacing } from '../constants/theme';
import R2Image from './R2Image';

// Genel ilan haritası: verilen ilanları pin + liste olarak gösterir (Jarvis cevabı, Eksik Veri).
// visible her true olduğunda yeniden yükler → düzeltip dönünce düzelen ilan listeden düşer.
// eksik='deniz_kara'|'oda': satırda hızlı düzeltme butonları (foto → ilan, fiyat/başlık yok); işaretlenen satır düşer, 5 sn "Geri al".
// Web karşılığı: ilan-web/app/panel/_components/IlanHaritaModal.tsx
export type HaritaIlan = {
  id: string; baslik: string; fiyat: number; tip: string; ilce: string | null; mahalle: string | null;
  fotograflar: string[] | null; portfoy_no: string | null; lat: number | null; lng: number | null; musteri_gizle: boolean | null;
  kategori?: string | null; oda_sayisi?: string | null; ilan_ozellikler?: { ozellikler: { ad: string } | null }[];
};
export type EksikTur = 'deniz_kara' | 'oda';
const ODALAR = ['1+1', '2+1', '3+1', '4+1', '5+1'];
export const HARITA_ALAN = 'id, baslik, fiyat, tip, ilce, mahalle, fotograflar, portfoy_no, lat, lng, musteri_gizle, kategori, oda_sayisi, ilan_ozellikler(ozellikler(ad))';
const TARAF = ['Deniz Tarafı', 'Kara Tarafı'];
const KONUT = /villa|daire|dubleks|tripleks|müstakil/i;
// Bu ilanda hangi veri eksik? (her haritada satıra hızlı düzeltme butonu çıkar)
export function ilanEksik(i: HaritaIlan) {
  return {
    taraf: !(i.ilan_ozellikler ?? []).some(x => TARAF.includes(x.ozellikler?.ad ?? '')),
    oda: i.oda_sayisi == null && KONUT.test(i.kategori ?? ''),
  };
}

// Jarvis rapor "Eksik Veri" ile aynı kural (jarvis_ozet.eksik_veri): aktif + müşteriye görünür ilanlar
export async function eksikIlanlar(tur: EksikTur): Promise<HaritaIlan[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return [];
  let q = supabase.from('ilanlar').select(HARITA_ALAN)
    .eq('user_id', session.user.id).eq('durum', 'Aktif').or('musteri_gizle.is.null,musteri_gizle.eq.false')
    .order('portfoy_no', { ascending: true }).limit(2000);
  if (tur === 'oda') q = q.is('oda_sayisi', null);
  const { data } = await q;
  return ((data ?? []) as unknown as HaritaIlan[]).filter(i => tur === 'oda' ? ilanEksik(i).oda : ilanEksik(i).taraf);
}

function kisaFiyat(f: number) {
  return f >= 1_000_000 ? (f / 1_000_000).toFixed(1) + 'M' : f >= 1_000 ? Math.round(f / 1_000) + 'K' : String(f);
}

function buildMap(markers: { id: string; lat: number; lng: number; fiyat: string; tip: string }[]) {
  return `<!DOCTYPE html><html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script src="https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js"></script>
<style>*{margin:0;padding:0;box-sizing:border-box}body,#map{width:100vw;height:100vh;overflow:hidden;background:#000}
.pm{background:#E53935;color:#fff;border-radius:20px;padding:4px 9px;font-weight:700;font-size:11px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.3);border:2px solid #fff;font-family:sans-serif}
.pm.k{background:#4e5ba6}.leaflet-control-attribution{font-size:8px}
.marker-cluster-small,.marker-cluster-medium,.marker-cluster-large{background-color:rgba(229,57,53,.2)}
.marker-cluster-small div,.marker-cluster-medium div,.marker-cluster-large div{background-color:rgba(229,57,53,.8);color:#fff;font-weight:700}
</style>
</head>
<body><div id="map"></div>
<script>
var map=L.map('map',{zoomControl:false,maxZoom:18}).setView([38.1,27.0],9);
var osm=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© OSM'});var esri=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:18,attribution:'© Esri'});esri.addTo(map);L.control.layers({'Uydu':esri,'Sokak':osm},null,{position:'topright'}).addTo(map);
var cluster=L.markerClusterGroup({maxClusterRadius:40,spiderfyOnMaxZoom:true,showCoverageOnHover:false});
map.addLayer(cluster);
var ms=${JSON.stringify(markers)};var bs=[];var pin={};
ms.forEach(function(m){
  var icon=L.divIcon({html:'<div class="pm'+(m.tip==='Kiralık'?' k':'')+'">'+m.fiyat+'</div>',className:'',iconSize:null,iconAnchor:[28,16]});
  var mk=L.marker([m.lat,m.lng],{icon:icon});
  mk.on('click',function(){window.ReactNativeWebView.postMessage(JSON.stringify({id:m.id}));});
  cluster.addLayer(mk);bs.push([m.lat,m.lng]);pin[m.id]=mk;
});
window.goster=function(ids){var g={};ids.forEach(function(i){g[i]=1;});
  Object.keys(pin).forEach(function(i){var v=cluster.hasLayer(pin[i]);if(g[i]&&!v)cluster.addLayer(pin[i]);if(!g[i]&&v)cluster.removeLayer(pin[i]);});};
if(bs.length>1){map.fitBounds(bs,{padding:[40,40]});}else if(bs.length){map.setView(bs[0],14);}
</script></body></html>`;
}

export default function IlanHaritaModal({ visible, baslik, yukle, canli = false, eksik, onClose, onIlanAc, onDuzelt }: {
  visible: boolean; baslik: string; yukle: () => Promise<HaritaIlan[]>; canli?: boolean; eksik?: EksikTur;
  onClose: () => void; onIlanAc: (id: string) => void; onDuzelt: (id: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [ilanlar, setIlanlar] = useState<HaritaIlan[]>([]);
  const [secili, setSecili] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState<string | null>(null);
  const [diger, setDiger] = useState<{ id: string; deger: string } | null>(null);
  const [geri, setGeri] = useState<{ ilan: HaritaIlan; tur: EksikTur; deger: string; sira: number; dustu: boolean } | null>(null);
  const geriSaat = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapRef = useRef<WebView>(null);
  const tarafId = useRef<Record<string, string>>({});
  const [haritaIds, setHaritaIds] = useState<string>(''); // çizilen pin seti (değişmedikçe harita yeniden yüklenmez)

  useEffect(() => {
    if (!visible) return;
    let iptal = false;
    (async () => {
      const l = await yukle();
      if (!iptal) { setIlanlar(l); setLoading(false); }
    })();
    return () => { iptal = true; };
  }, [visible, yukle]);
  useEffect(() => () => { if (geriSaat.current) clearTimeout(geriSaat.current); }, []);

  const markers = useMemo(() => ilanlar
    .map(i => ({ id: i.id, lat: parseFloat(String(i.lat)), lng: parseFloat(String(i.lng)), fiyat: '₺' + kisaFiyat(Number(i.fiyat)), tip: i.tip }))
    .filter(m => isFinite(m.lat) && isFinite(m.lng)), [ilanlar]);
  useEffect(() => {
    const ids = markers.map(m => m.id);
    const cizili = new Set(haritaIds ? haritaIds.split(',') : []);
    if (ids.length && ids.every(id => cizili.has(id))) { // sadece eksildi/geri geldi → pin gizle/göster
      mapRef.current?.injectJavaScript(`window.goster&&window.goster(${JSON.stringify(ids)});true;`);
      return;
    }
    setHaritaIds(ids.join(','));
  }, [markers]); // eslint-disable-line react-hooks/exhaustive-deps
  const mapHtml = useMemo(() => {
    const ids = new Set(haritaIds.split(','));
    const m = markers.filter(x => ids.has(x.id));
    return m.length ? buildMap(m) : '';
  }, [haritaIds]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ozellikId(ad: string) {
    if (tarafId.current[ad]) return tarafId.current[ad];
    const { data: { session } } = await supabase.auth.getSession();
    const { data } = await supabase.from('ozellikler').select('id').eq('ad', ad).eq('user_id', session?.user.id ?? '').maybeSingle();
    if (data?.id) tarafId.current[ad] = data.id;
    return data?.id as string | undefined;
  }
  // tur 'deniz_kara' → deger 'Deniz Tarafı'|'Kara Tarafı' (ilan_ozellikler); tur 'oda' → deger '3+1' (ilanlar.oda_sayisi)
  async function kaydet(i: HaritaIlan, tur: EksikTur, deger: string, geriAl = false): Promise<boolean> {
    if (tur === 'oda') {
      const { error } = await supabase.from('ilanlar').update({ oda_sayisi: geriAl ? null : deger }).eq('id', i.id);
      if (error) { Alert.alert('Kaydedilemedi', error.message); return false; }
      return true;
    }
    const oid = await ozellikId(deger);
    if (!oid) { Alert.alert('Özellik bulunamadı', deger); return false; }
    const { error } = geriAl
      ? await supabase.from('ilan_ozellikler').delete().eq('ilan_id', i.id).eq('ozellik_id', oid)
      : await supabase.from('ilan_ozellikler').insert({ ilan_id: i.id, ozellik_id: oid });
    if (error) { Alert.alert('Kaydedilemedi', error.message); return false; }
    return true;
  }
  // Eksik Veri modunda ilgili tür işaretlenince satır düşer; diğer haritalarda satır kalır, buton kaybolur
  async function isaretle(i: HaritaIlan, tur: EksikTur, deger: string) {
    const d = deger.trim();
    if (!d || mesgul) return;
    setMesgul(i.id);
    const ok = await kaydet(i, tur, d);
    setMesgul(null);
    if (!ok) return;
    setDiger(null);
    const sira = ilanlar.findIndex(x => x.id === i.id);
    const dustu = eksik === tur;
    if (dustu) setIlanlar(l => l.filter(x => x.id !== i.id));
    else setIlanlar(l => l.map(x => x.id !== i.id ? x : tur === 'oda' ? { ...x, oda_sayisi: d }
      : { ...x, ilan_ozellikler: [...(x.ilan_ozellikler ?? []), { ozellikler: { ad: d } }] }));
    if (geriSaat.current) clearTimeout(geriSaat.current);
    setGeri({ ilan: i, tur, deger: d, sira, dustu });
    geriSaat.current = setTimeout(() => setGeri(null), 5000);
  }
  async function geriAl() {
    if (!geri) return;
    const g = geri;
    setGeri(null);
    if (geriSaat.current) clearTimeout(geriSaat.current);
    if (!(await kaydet(g.ilan, g.tur, g.deger, true))) return;
    if (g.dustu) setIlanlar(l => { const n = [...l]; n.splice(Math.min(g.sira, n.length), 0, g.ilan); return n; });
    else setIlanlar(l => l.map(x => x.id === g.ilan.id ? g.ilan : x));
  }

  const konumsuz = ilanlar.length - markers.length;
  // Seçili ilan listenin en üstüne alınır.
  const liste = secili ? [...ilanlar.filter(i => i.id === secili), ...ilanlar.filter(i => i.id !== secili)] : ilanlar;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.container} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} hitSlop={8}><Text style={s.kapat}>✕</Text></TouchableOpacity>
          <View style={{ flex: 1, marginLeft: Spacing.md }}>
            <Text style={s.baslik}>{baslik}</Text>
            <Text style={s.alt}>
              {loading ? 'Yükleniyor…' : `${ilanlar.length} ilan${konumsuz > 0 ? ` (${konumsuz} konumsuz)` : ''}`}
              {eksik && !loading ? ' · butona bas, ilan listeden düşer · foto = ilan' : !loading ? ' · eksik veri varsa satırda buton çıkar' : ''}
            </Text>
          </View>
        </View>
        {loading ? (
          <View style={s.center}><ActivityIndicator size="large" color={Colors.primary} /></View>
        ) : ilanlar.length === 0 ? (
          <View style={s.center}><Text style={[s.bos, { color: '#34d399' }]}>✓ Hepsi tamam, listede ilan kalmadı.</Text></View>
        ) : (
          <>
            {!!mapHtml && (
              <View style={{ flex: eksik ? 1 : 1.3 }}>
                <WebView
                  ref={mapRef}
                  source={{ html: mapHtml }}
                  style={{ flex: 1 }}
                  onMessage={e => { try { const d = JSON.parse(e.nativeEvent.data); if (d.id) setSecili(d.id); } catch {} }}
                  javaScriptEnabled
                  domStorageEnabled
                  originWhitelist={['*']}
                  mixedContentMode="always"
                />
              </View>
            )}
            <FlatList
              style={{ flex: eksik ? 1.2 : 1 }}
              data={liste}
              keyExtractor={i => i.id}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item: i }) => {
                const foto = i.fotograflar?.[0]
                  ? <R2Image source={i.fotograflar[0]} size="sm" style={s.foto} />
                  : <View style={[s.foto, { alignItems: 'center', justifyContent: 'center' }]}><Text>🏠</Text></View>;
                const ek = ilanEksik(i);
                const taraf = ek.taraf && eksik !== 'oda';
                const oda = ek.oda && eksik !== 'deniz_kara';
                return (
                  <View style={[s.satir, i.id === secili && s.satirSecili, mesgul === i.id && { opacity: 0.5 }]}>
                    <TouchableOpacity onPress={() => onIlanAc(i.id)}>{foto}</TouchableOpacity>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.ilanBaslik} numberOfLines={1} onPress={() => onIlanAc(i.id)}>{i.baslik}</Text>
                      <Text numberOfLines={1}>
                        <Text style={[s.fiyat, i.tip === 'Kiralık' && { color: '#7c8be0' }]}>₺{Number(i.fiyat).toLocaleString('tr-TR')}</Text>
                        <Text style={s.konum}> · #{i.portfoy_no} · {[i.mahalle, i.ilce].filter(Boolean)[0] ?? ''}{(i.lat == null || i.lng == null) ? ' · 📍yok' : ''}</Text>
                      </Text>
                      {taraf && (
                        <View style={s.btnSira}>
                          <TouchableOpacity disabled={!!mesgul} onPress={() => isaretle(i, 'deniz_kara', 'Deniz Tarafı')} style={s.hizliBtn}><Text style={s.hizliYazi}>🌊 Deniz tarafı</Text></TouchableOpacity>
                          <TouchableOpacity disabled={!!mesgul} onPress={() => isaretle(i, 'deniz_kara', 'Kara Tarafı')} style={s.hizliBtn}><Text style={s.hizliYazi}>⛰ Kara tarafı</Text></TouchableOpacity>
                        </View>
                      )}
                      {oda && (
                        <View style={[s.btnSira, { alignItems: 'center' }]}>
                          <Text style={s.konum}>Oda:</Text>
                          {diger?.id === i.id ? <>
                            <TextInput autoFocus value={diger.deger} placeholder="ör. 4+2" placeholderTextColor="#6b7f90" maxLength={10}
                              onChangeText={t => setDiger({ id: i.id, deger: t })} onSubmitEditing={() => isaretle(i, 'oda', diger.deger)}
                              style={s.digerInput} />
                            <TouchableOpacity disabled={!!mesgul || !diger.deger.trim()} onPress={() => isaretle(i, 'oda', diger.deger)} style={s.hizliBtn}><Text style={s.hizliYazi}>Kaydet</Text></TouchableOpacity>
                            <TouchableOpacity onPress={() => setDiger(null)} style={[s.hizliBtn, { backgroundColor: 'transparent' }]}><Text style={s.hizliYazi}>✕</Text></TouchableOpacity>
                          </> : <>
                            {ODALAR.map(o => (
                              <TouchableOpacity key={o} disabled={!!mesgul} onPress={() => isaretle(i, 'oda', o)} style={s.hizliBtn}><Text style={s.hizliYazi}>{o}</Text></TouchableOpacity>
                            ))}
                            <TouchableOpacity disabled={!!mesgul} onPress={() => setDiger({ id: i.id, deger: '' })} style={s.hizliBtn}><Text style={s.hizliYazi}>Diğer…</Text></TouchableOpacity>
                          </>}
                        </View>
                      )}
                    </View>
                    {!eksik && (
                      <TouchableOpacity onPress={() => onDuzelt(i.id)} hitSlop={8} style={s.duzelt}>
                        <Text style={s.duzeltYazi}>Düzenle →</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              }}
            />
          </>
        )}
        {geri && (
          <View style={s.geri}>
            <Text style={{ color: Colors.onSurface, fontSize: 13, flex: 1 }}>✓ #{geri.ilan.portfoy_no} → {geri.deger}</Text>
            <TouchableOpacity onPress={geriAl} hitSlop={8}><Text style={{ color: '#fbbf24', fontWeight: '800', fontSize: 13 }}>Geri al</Text></TouchableOpacity>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerHigh },
  kapat: { fontSize: 20, color: Colors.onSurface },
  baslik: { fontSize: 15, fontWeight: '700', color: Colors.onSurface },
  alt: { fontSize: 11, color: Colors.onSurfaceVariant, marginTop: 2 },
  bos: { fontSize: 14, color: Colors.onSurfaceVariant, textAlign: 'center' },
  satir: { flexDirection: 'row', gap: Spacing.md, alignItems: 'center', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainerHigh },
  satirSecili: { backgroundColor: Colors.primaryFixed },
  foto: { width: 60, height: 60, borderRadius: Radius.sm, backgroundColor: Colors.surfaceContainerHigh },
  ilanBaslik: { fontSize: 13, fontWeight: '700', color: Colors.onSurface },
  fiyat: { fontSize: 13, fontWeight: '700', color: Colors.primary },
  konum: { fontSize: 11, color: Colors.onSurfaceVariant },
  duzelt: { paddingVertical: 6, paddingHorizontal: 8 },
  duzeltYazi: { color: '#38bdf8', fontWeight: '700', fontSize: 12 },
  btnSira: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 },
  hizliBtn: { paddingVertical: 6, paddingHorizontal: 9, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(34,211,238,0.4)', backgroundColor: 'rgba(34,211,238,0.08)' },
  hizliYazi: { color: Colors.onSurface, fontSize: 12, fontWeight: '700' },
  digerInput: { width: 80, paddingVertical: 5, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(34,211,238,0.4)', color: Colors.onSurface, fontSize: 12 },
  geri: { position: 'absolute', left: 16, right: 16, bottom: 28, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#111c2a', borderWidth: 1, borderColor: 'rgba(52,211,153,0.5)' },
});
