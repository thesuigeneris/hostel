import { type ExpenseMerchant, merchantInitials } from '@hostels/shared';
import { Text, View } from 'react-native';
import { theme } from '@/lib/theme';

// PRP-25: pieces shared by the household's spending, prices and group order screens.

const c = theme.colors;

/** Two letters on the app's own colours; no shop logo or brand colour is shown. */
export function MerchantMark({ merchant }: { merchant: ExpenseMerchant }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 32, height: 32, borderRadius: theme.radius.md, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ color: c.brand, fontSize: 12, fontWeight: '700' }}>{merchantInitials(merchant)}</Text>
    </View>
  );
}

/** A track filled to `fraction` of its width, with an optional marker line at `marker`; both are clamped to 0..1. */
export function ShareBar({ fraction, color, marker }: { fraction: number; color: string; marker?: number }) {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 8, borderRadius: 4, backgroundColor: c.bg, overflow: 'hidden' }}>
      <View style={{ width: `${clamp(fraction) * 100}%`, height: '100%', borderRadius: 4, backgroundColor: color }} />
      {marker === undefined ? null : <View style={{ position: 'absolute', top: 0, bottom: 0, width: 2, left: `${Math.min(clamp(marker) * 100, 99)}%`, backgroundColor: c.text }} />}
    </View>
  );
}
