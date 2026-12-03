import { Capacitor } from '@capacitor/core';

/** Native (Capacitor) hooks; every call is a safe no-op in a browser. */
const isNative = Capacitor.isNativePlatform();

export const native = {
  isNative,

  onBack(handler: () => void) {
    if (!isNative) return;
    import('@capacitor/app').then(({ App }) => App.addListener('backButton', handler)).catch(() => {});
  },

  exit() {
    if (!isNative) return;
    import('@capacitor/app').then(({ App }) => App.exitApp()).catch(() => {});
  },

  hideSplash() {
    if (!isNative) return;
    import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide()).catch(() => {});
    import('@capacitor/status-bar')
      .then(({ StatusBar, Style }) => {
        StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
        if (Capacitor.getPlatform() === 'android') StatusBar.setBackgroundColor({ color: '#352016' }).catch(() => {});
      })
      .catch(() => {});
  },

  haptic(kind: 'light' | 'success', enabled: boolean) {
    if (!enabled) return;
    if (!isNative) {
      try {
        navigator.vibrate?.(kind === 'success' ? [20, 60, 30] : 10);
      } catch {
        /* unsupported */
      }
      return;
    }
    import('@capacitor/haptics')
      .then(({ Haptics, ImpactStyle, NotificationType }) =>
        kind === 'success' ? Haptics.notification({ type: NotificationType.Success }) : Haptics.impact({ style: ImpactStyle.Light }),
      )
      .catch(() => {});
  },
};
