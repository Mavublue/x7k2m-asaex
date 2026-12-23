import 'react-native-get-random-values';
import { useEffect, useState } from 'react';
import { Alert, AppState, View, Text, TouchableOpacity } from 'react-native';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { supabase } from '../lib/supabase';
import { registerPushToken } from '../lib/pushNotifications';
import { yerelBildirimleriYenile } from '../lib/yerelBildirim';
import { Session } from '@supabase/supabase-js';
import { useDownloadProgress, cancelDownload } from '../lib/downloadProgress';
import { cacheClear } from '../lib/cache';

export default function RootLayout() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const downloadProgress = useDownloadProgress();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    // Kayıtlı oturumla hemen aç; sunucu doğrulaması arka planda.
    // Veri güvenliği zaten sunucuda (RLS + JWT). Sadece gerçek yetki hatasında çıkış yap, ağ hatasında değil.
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoading(false);
      if (!session) return;
      supabase.auth.getUser().then(async ({ error }) => {
        const status = (error as any)?.status;
        if (error && (status === 401 || status === 403)) {
          await cacheClear('panel_'); await cacheClear('ilan_'); await cacheClear('app_');
          await supabase.auth.signOut();
        }
      }).catch(() => {});
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        registerPushToken();
      } else {
        router.replace('/(auth)/login');
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!loading) {
      if (session) {
        router.replace('/(tabs)');
      } else {
        router.replace('/(auth)/login');
      }
    }
  }, [session, loading]);

  // Giriş/çıkışta ve app her öne geldiğinde telefondaki bildirimleri yeniden kur
  useEffect(() => {
    if (loading) return;
    yerelBildirimleriYenile();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') yerelBildirimleriYenile(); });
    return () => sub.remove();
  }, [loading, session?.user?.id]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(async (response) => {
      const data = response.notification.request.content.data as any;
      if (data?.tip !== 'gorev_onerisi') return;

      const { musteri_id, musteri_ad, gorev_baslik, gorev_tarih } = data;

      Alert.alert(
        'Görev Önerisi',
        `${musteri_ad} için görev eklensin mi?\n\n"${gorev_baslik}"${gorev_tarih ? `\nTarih: ${new Date(gorev_tarih).toLocaleDateString('tr-TR')}` : ''}`,
        [
          { text: 'Hayır', style: 'cancel' },
          {
            text: 'Evet, Ekle',
            onPress: async () => {
              await supabase.from('musteri_gorevler').insert({
                musteri_id,
                baslik: gorev_baslik,
                hedef_tarih: gorev_tarih ? new Date(gorev_tarih).toISOString() : null,
                aciklama: 'Nottan önerildi',
              });
              yerelBildirimleriYenile();
              router.push(`/musteri/${musteri_id}` as any);
            },
          },
        ]
      );
    });
    return () => sub.remove();
  }, []);

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)/login" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="ilan/[id]" options={{ presentation: 'card' }} />
        <Stack.Screen name="ilan/ekle" options={{ presentation: 'modal' }} />
        <Stack.Screen name="ilan/duzenle/[id]" options={{ presentation: 'modal' }} />
        <Stack.Screen name="profil/duzenle" options={{ presentation: 'card' }} />
        <Stack.Screen name="musteri/ekle" options={{ presentation: 'modal' }} />
        <Stack.Screen name="musteri/[id]" options={{ presentation: 'card' }} />
        <Stack.Screen name="ozellikler/index" options={{ presentation: 'card' }} />
        <Stack.Screen name="canli-ziyaretler" options={{ presentation: 'card' }} />
        <Stack.Screen name="esnaf" options={{ presentation: 'card' }} />
        <Stack.Screen name="reklam-haric" options={{ presentation: 'card' }} />
      </Stack>
      {downloadProgress && (
        <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 0, right: 0, alignItems: 'center', zIndex: 9999 }}>
          <View style={{ backgroundColor: '#111', borderRadius: 30, paddingLeft: 20, paddingRight: 10, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 10, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 12, elevation: 20 }}>
            <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>⬇️  {downloadProgress.current}/{downloadProgress.total} indiriliyor</Text>
            <TouchableOpacity onPress={() => cancelDownload()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>✕</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </>
  );
}
