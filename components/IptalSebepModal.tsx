import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { Colors } from '../constants/theme';
import IptalSebepAlani, { useIptalSebep } from './IptalSebepAlani';

// İlan İPTAL'e alınırken sebep sorusu (toplu İptal: ilan ilan sorulur). Düzenleme formu: duzenle/[id].tsx
// Kayıt: ilan_iptal_sebep (müşteri görmez). "Bilmiyorum" = soruyu geçmek. Web: IptalSebepModal.tsx
export type IptalSecim = { sebep: string; zaman: string | null; fiyat: number | null; kim?: string | null; musteri?: string | null; alan?: string | null };
export type IptalIlan = { id: string; etiket: string };

export async function iptalSebepKaydetHepsi(secimler: Record<string, IptalSecim>) {
  const sonuclar = await Promise.all(Object.entries(secimler).map(([id, s]) => supabase.rpc('ilan_iptal_sebep_kaydet', {
    p_ilan: id, p_sebep: s.sebep, p_zaman: s.sebep === 'satildi' ? s.zaman : null, p_fiyat: s.sebep === 'satildi' ? s.fiyat : null, p_kim: s.kim ?? null,
    p_musteri: s.musteri ?? null, p_alan: s.alan ?? null, // null = mevcudu koru
  })));
  sonuclar.forEach(r => { if (r.error) console.error('iptal sebebi kaydedilemedi', r.error.message); });
}

function Form({ ilan, sira, toplam, sonMu, bekliyor, onIleri, onGeri, onVazgec }: {
  ilan: IptalIlan; sira: number; toplam: number; sonMu: boolean; bekliyor?: boolean;
  onIleri: (s: IptalSecim) => void; onGeri: (() => void) | null; onVazgec: () => void;
}) {
  const s = useIptalSebep(undefined);
  return (
    <TouchableOpacity activeOpacity={1} style={{ backgroundColor: Colors.surfaceContainerLow, borderRadius: 16, padding: 24, width: '100%', maxWidth: 400, maxHeight: '90%' }}>
      <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.onSurface }}>{`Neden iptal?${toplam > 1 ? ` (${sira + 1}/${toplam})` : ''}`}</Text>
      <Text numberOfLines={1} style={{ fontSize: 13, color: Colors.onSurfaceVariant, marginTop: 4, marginBottom: 12 }}>{ilan.etiket}</Text>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
      <IptalSebepAlani s={s}
        inputStyle={{ borderWidth: 1, borderColor: Colors.outline, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: Colors.onSurface }} />
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        <TouchableOpacity onPress={onVazgec} disabled={bekliyor} style={{ flex: 1, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: Colors.outline, borderRadius: 8 }}>
          <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>Vazgeç</Text>
        </TouchableOpacity>
        {onGeri && (
          <TouchableOpacity onPress={onGeri} disabled={bekliyor} style={{ paddingHorizontal: 14, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: Colors.outline, borderRadius: 8 }}>
            <Text style={{ fontSize: 13, color: Colors.onSurfaceVariant }}>←</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity disabled={!s.sebep || bekliyor}
          onPress={() => onIleri({ sebep: s.sebep, zaman: s.zaman || null, fiyat: s.fiyat ? parseFloat(s.fiyat.replace(/\./g, '')) : null,
            ...(s.sebep === 'satildi' ? { kim: s.kim, musteri: s.alici.musteri, alan: s.alici.musteri ? '' : s.alici.yazi } : { kim: '' }) })}
          style={{ flex: 2, paddingVertical: 12, alignItems: 'center', borderRadius: 8, backgroundColor: s.sebep ? '#E53935' : Colors.outline }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>{sonMu ? 'İptal Et' : 'İleri →'}</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}

// Seçilen ilanlar sırayla sorulur; hepsi cevaplanınca onTamam(id → seçim). Ortada Vazgeç = hiçbiri iptal olmaz.
export default function IptalSebepModal({ ilanlar, onTamam, onVazgec, bekliyor }: {
  ilanlar: IptalIlan[]; onTamam: (s: Record<string, IptalSecim>) => void; onVazgec: () => void; bekliyor?: boolean;
}) {
  const [sira, setSira] = useState(0);
  const [secimler, setSecimler] = useState<Record<string, IptalSecim>>({});
  const ilan = ilanlar[sira];
  if (!ilan) return null;
  return (
    <Modal visible animationType="fade" transparent onRequestClose={onVazgec}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <TouchableOpacity activeOpacity={1} onPress={() => { if (!bekliyor) onVazgec(); }} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <Form key={ilan.id} ilan={ilan} sira={sira} toplam={ilanlar.length} sonMu={sira === ilanlar.length - 1} bekliyor={bekliyor}
          onGeri={sira > 0 ? () => setSira(sira - 1) : null} onVazgec={onVazgec}
          onIleri={s => {
            const yeni = { ...secimler, [ilan.id]: s };
            setSecimler(yeni);
            if (sira === ilanlar.length - 1) onTamam(yeni); else setSira(sira + 1);
          }} />
      </TouchableOpacity>
      </KeyboardAvoidingView>
    </Modal>
  );
}
