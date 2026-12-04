import { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, FlatList, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from '../lib/webview';
import { supabase } from '../lib/supabase';
import { Colors, Radius, Spacing } from '../constants/theme';
import R2Image from './R2Image';

// Genel ilan haritası: verilen ilanları pin + liste olarak gösterir (Jarvis cevabı, Eksik Veri).
// visible her true olduğunda yeniden yükler → düzeltip dönünce düzelen ilan listeden düşer.
// Web karşılığı: ilan-web/app/panel/_components/IlanHaritaModal.tsx
export type HaritaIlan = {
  id: string; baslik: string; fiyat: number; tip: string; ilce: string | null; mahalle: string | null;
  fotograflar: string[] | null; portfoy_no: string | null; lat: number | null; lng: number | null; musteri_gizle: boolean | null;
};
export const HARITA_ALAN = 'id, baslik, fiyat, tip, ilce, mahalle, fotograflar, portfoy_no, lat, lng, musteri_gizle';

// Jarvis rapor "Eksik Veri" ile aynı kural (jarvis_ozet.eksik_veri): aktif + müşteriye görünür ilanlar
export async function eksikIlanlar(tur: 'deniz_kara' | 'oda'): Promise<HaritaIlan[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return [];
  let q = supabase.from('ilanlar').select(HARITA_ALAN + ', kategori, oda_sayisi, ilan_ozellikler(ozellikler(ad))')
    .eq('user_id', session.user.id).eq('durum', 'Aktif').or('musteri_gizle.is.null,musteri_gizle.eq.false')
    .order('portfoy_no', { ascending: true }).limit(2000);
  if (tur === 'oda') q = q.is('oda_sayisi', null);
  const { data } = await q;
  return ((data ?? []) as any[]).filter(i => tur === 'oda'
    ? /villa|daire|dubleks|tripleks|müstakil/i.test(i.kategori ?? '')
    : !(i.ilan_ozellikler ?? []).some((x: any) => ['Deniz Tarafı', 'Kara Tarafı'].includes(x.ozellikler?.ad)));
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
var ms=${JSON.stringify(markers)};var bs=[];
ms.forEach(function(m){
  var icon=L.divIcon({html:'<div class="pm'+(m.tip==='Kiralık'?' k':'')+'">₺'+m.fiyat+'</div>',className:'',iconSize:null,iconAnchor:[28,16]});
  var mk=L.marker([m.lat,m.lng],{icon:icon});
  mk.on('click',function(){window.ReactNativeWebView.postMessage(JSON.stringify({id:m.id}));});
  cluster.addLayer(mk);bs.push([m.lat,m.lng]);
});
if(bs.length>1){map.fitBounds(bs,{padding:[40,40]});}else if(bs.length){map.setView(bs[0],14);}
</script></body></html>`;
}

export default function IlanHaritaModal({ visible, baslik, yukle, canli = false, onClose, onIlanAc, onDuzelt }: {
  visible: boolean; baslik: string; yukle: () => Promise<HaritaIlan[]>; canli?: boolean;
  onClose: () => void; onIlanAc: (id: string) => void; onDuzelt: (id: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [ilanlar, setIlanlar] = useState<HaritaIlan[]>([]);
  const [secili, setSecili] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let iptal = false;
    (async () => {
      const l = await yukle();
      if (!iptal) { setIlanlar(l); setLoading(false); }
    })();
    return () => { iptal = true; };
  }, [visible, yukle]);

  const markers = useMemo(() => ilanlar
    .map(i => ({ id: i.id, lat: parseFloat(String(i.lat)), lng: parseFloat(String(i.lng)), fiyat: kisaFiyat(Number(i.fiyat)), tip: i.tip }))
    .filter(m => isFinite(m.lat) && isFinite(m.lng)), [ilanlar]);
  const imza = markers.map(m => m.id).join(',');
  const mapHtml = useMemo(() => markers.length ? buildMap(markers) : '', [imza]); // eslint-disable-line react-hooks/exhaustive-deps

  const konumsuz = ilanlar.length - markers.length;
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
              {canli && !loading ? ' · düzelttikçe listeden düşer' : ''}
            </Text>
          </View>
        </View>
        {loading ? (
          <View style={s.center}><ActivityIndicator size="large" color={Colors.primary} /></View>
        ) : ilanlar.length === 0 ? (
          <View style={s.center}><Text style={[s.bos, { color: '#34d399' }]}>✓ Hepsi tamam, listede ilan kalmadı.</Text></View>
        ) : (
          <>
            {markers.length > 0 && (
              <View style={{ flex: 1.3 }}>
                <WebView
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
              style={{ flex: 1 }}
              data={liste}
              keyExtractor={i => i.id}
              renderItem={({ item: i }) => (
                <TouchableOpacity onPress={() => onIlanAc(i.id)} style={[s.satir, i.id === secili && s.satirSecili]}>
                  {i.fotograflar?.[0]
                    ? <R2Image source={i.fotograflar[0]} size="sm" style={s.foto} />
                    : <View style={s.foto} />}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.ilanBaslik} numberOfLines={1}>{i.baslik}</Text>
                    <Text style={[s.fiyat, i.tip === 'Kiralık' && { color: '#7c8be0' }]}>₺{Number(i.fiyat).toLocaleString('tr-TR')}</Text>
                    <Text style={s.konum} numberOfLines={1}>
                      {[i.ilce, i.mahalle].filter(Boolean).join(' / ')}{i.portfoy_no ? ` · #${i.portfoy_no}` : ''}{(i.lat == null || i.lng == null) ? ' · 📍yok' : ''}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => onDuzelt(i.id)} hitSlop={8} style={s.duzelt}>
                    <Text style={s.duzeltYazi}>Düzelt →</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              )}
            />
          </>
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
});
