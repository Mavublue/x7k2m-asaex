import * as SecureStore from 'expo-secure-store';

// Kod Modu + Claude Code: bu telefona özel anahtar (sunucuda sadece özeti durur)
const KOD_ANAHTAR = 'jarvis_kod_anahtar';
export async function kodAnahtari(): Promise<string> {
  let a = await SecureStore.getItemAsync(KOD_ANAHTAR);
  if (!a) {
    const b = crypto.getRandomValues(new Uint8Array(32));
    a = Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(KOD_ANAHTAR, a, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  }
  return a;
}
