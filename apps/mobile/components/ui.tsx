import { type ComponentRef, createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Dimensions,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import { theme } from '@/lib/theme';

const c = theme.colors;
const sp = theme.spacing;

/** Scrolls the screen so a point given in window coordinates is in view. */
const RevealContext = createContext<((windowY: number) => void) | null>(null);
const REVEAL_MARGIN = 96;

export function Screen({ children, refreshing, onRefresh, padded = true }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void; padded?: boolean }) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const reveal = useCallback((windowY: number) => {
    const { height } = Dimensions.get('window');
    if (windowY >= REVEAL_MARGIN && windowY <= height - REVEAL_MARGIN) return;
    scroll.current?.scrollTo({ y: Math.max(0, offset.current + windowY - height / 3), animated: true });
  }, []);
  return (
    <RevealContext.Provider value={reveal}>
      <ScrollView
        ref={scroll}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={32}
        style={{ flex: 1, backgroundColor: c.bg }}
        contentContainerStyle={padded ? { padding: sp.lg, paddingBottom: sp.xxl * 2, gap: sp.lg } : undefined}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.brand} /> : undefined}
      >
        {children}
      </ScrollView>
    </RevealContext.Provider>
  );
}

/** A message that appears off-screen, such as an error above a long form, is scrolled into view. */
function useRevealed(message: ReactNode) {
  const reveal = useContext(RevealContext);
  const ref = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (!message) return;
    // VoiceOver ignores live regions, so iOS reads a new message aloud itself.
    if (Platform.OS === 'ios' && typeof message === 'string') AccessibilityInfo.announceForAccessibility(message);
    if (!reveal) return;
    const t = setTimeout(() => ref.current?.measureInWindow((_x: number, y: number) => reveal(y)), 60);
    return () => clearTimeout(t);
  }, [message, reveal]);
  return ref;
}

export function Card({ children, style, tone }: { children: ReactNode; style?: ViewStyle; tone?: 'brand' | 'food' | 'danger' }) {
  const toneStyle = tone === 'brand' ? { backgroundColor: c.brandSoft, borderColor: c.brandSoft } : tone === 'food' ? { backgroundColor: c.foodSoft, borderColor: c.food } : tone === 'danger' ? { backgroundColor: c.dangerSoft, borderColor: c.dangerSoft } : null;
  return <View style={[styles.card, toneStyle, style]}>{children}</View>;
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'food' | 'danger';
/**
 * `label` is the screen-reader name when the visible title needs context ("Skip (save ₹80): lunch on Tue 10 Nov").
 * Small buttons are 34 pt tall and reach out 5 pt each way, so the touch target is 44 pt.
 */
export function Button({ title, onPress, variant = 'primary', disabled, busy: busyProp, small, style, label }: { title: string; onPress: () => unknown; variant?: Variant; disabled?: boolean; busy?: boolean; small?: boolean; style?: ViewStyle; label?: string }) {
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const busy = !!busyProp || pending;
  // A press whose work has not finished is ignored, so one button never sends the same request twice.
  const press = () => {
    if (inFlight.current) return;
    const out = onPress();
    if (!out || typeof (out as PromiseLike<unknown>).then !== 'function') return;
    inFlight.current = true;
    setPending(true);
    Promise.resolve(out).finally(() => {
      inFlight.current = false;
      setPending(false);
    });
  };
  const v = {
    primary: { bg: c.brand, fg: c.white, border: c.brand },
    secondary: { bg: c.surface, fg: c.text, border: c.border },
    ghost: { bg: 'transparent', fg: c.soft, border: 'transparent' },
    // White on amber is 2.7:1, so amber buttons carry dark text (5.9:1), as on the web.
    food: { bg: c.food, fg: c.text, border: c.food },
    danger: { bg: c.danger, fg: c.white, border: c.danger },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: !!(disabled || busy), busy }}
      hitSlop={small ? 5 : undefined}
      onPress={press}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: v.bg, borderColor: v.border, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={v.fg} /> : <Text style={[styles.buttonText, small && { fontSize: 13 }, { color: v.fg }]}>{title}</Text>}
    </Pressable>
  );
}

// Headings are announced as headings, so screen-reader users can jump between sections.
export function H1({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.h1}>{children}</Text>;
}
export function H2({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.h2}>{children}</Text>;
}
export function P({ children, muted, style, numberOfLines }: { children: ReactNode; muted?: boolean; style?: TextStyle; numberOfLines?: number }) {
  return <Text numberOfLines={numberOfLines} style={[styles.p, muted && { color: c.muted, fontSize: 13 }, style]}>{children}</Text>;
}

const BADGE = {
  green: { bg: c.brandSoft, fg: c.brand },
  food: { bg: c.foodSoft, fg: c.foodInk },
  gray: { bg: c.bg, fg: c.soft },
  red: { bg: c.dangerSoft, fg: c.danger },
};
export function Badge({ label, tone = 'gray' }: { label: string; tone?: keyof typeof BADGE }) {
  return (
    <View style={[styles.badge, { backgroundColor: BADGE[tone].bg }]}>
      <Text style={{ color: BADGE[tone].fg, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

const STATUS_TONE: Record<string, keyof typeof BADGE> = {
  live: 'green', active: 'green', paid: 'green', resolved: 'green', contacted: 'green', verified: 'green',
  pending: 'food', due: 'food', invited: 'food', acknowledged: 'food', in_progress: 'food', scheduled: 'food', new: 'food',
  overdue: 'red', open: 'red', rejected: 'red', refund_due: 'red',
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge label={status.replace(/_/g, ' ')} tone={STATUS_TONE[status] ?? 'gray'} />;
}

export function Chip({ label, active, onPress, disabled }: { label: string; active?: boolean; onPress: () => void; disabled?: boolean }) {
  // The chip is 34 px tall; the hit area reaches 46 px, above the 44 px touch target.
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={[styles.chip, active && { backgroundColor: c.brand, borderColor: c.brand }, disabled && { opacity: 0.5 }]}
    >
      <Text style={{ color: active ? c.white : c.soft, fontSize: 13, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: sp.xs }}>
      <Text style={styles.label}>{label}</Text>
      {/* The visible label is also the field's name for screen readers. */}
      <TextInput placeholderTextColor={c.muted} accessibilityLabel={label} {...props} style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: 'top', paddingTop: sp.sm }, props.style]} />
      {hint ? <Text style={{ color: c.muted, fontSize: 12 }}>{hint}</Text> : null}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const ref = useRevealed(children);
  if (!children) return null;
  return <Text ref={ref} accessibilityRole="alert" style={{ color: c.danger, fontSize: 14 }}>{children}</Text>;
}

export function Notice({ children }: { children: ReactNode }) {
  const ref = useRevealed(children);
  if (!children) return null;
  return <Text ref={ref} accessibilityLiveRegion="polite" style={{ color: c.brand, fontSize: 14, backgroundColor: c.brandSoft, padding: sp.md, borderRadius: theme.radius.sm, overflow: 'hidden' }}>{children}</Text>;
}

export function Loading() {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: sp.xxl, backgroundColor: c.bg }}><ActivityIndicator color={c.brand} /></View>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text style={{ fontWeight: '600', color: c.text, textAlign: 'center' }}>{title}</Text>
      {children ? <Text style={{ color: c.soft, textAlign: 'center', marginTop: sp.xs }}>{children}</Text> : null}
    </View>
  );
}

/** A screen that failed to load: the reason and a way to try again. */
export function ErrorState({ message, onRetry, title = "Couldn't load this" }: { message: string | null | undefined; onRetry?: () => void; title?: string }) {
  return (
    <View style={[styles.empty, { borderColor: c.dangerSoft, gap: sp.sm }]}>
      <Text style={{ fontWeight: '600', color: c.text, textAlign: 'center' }}>{title}</Text>
      {message ? <Text accessibilityRole="alert" style={{ color: c.danger, textAlign: 'center' }}>{message}</Text> : null}
      {onRetry && <Button small variant="secondary" title="Try again" onPress={onRetry} />}
    </View>
  );
}

export function Stars({ value }: { value: number | null }) {
  if (value === null) return <Text style={{ color: c.muted, fontSize: 13 }}>No reviews yet</Text>;
  const full = Math.round(value);
  return (
    <Text style={{ fontSize: 13 }} accessibilityLabel={`${value} out of 5`}>
      <Text style={{ color: c.food }}>{'★'.repeat(full)}</Text>
      <Text style={{ color: c.border }}>{'★'.repeat(5 - full)}</Text>
      <Text style={{ color: c.text, fontWeight: '600' }}> {value.toFixed(1)}</Text>
    </Text>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: sp.sm, flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => (
        <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: o.value === value }} onPress={() => onChange(o.value)} style={[styles.segment, o.value === value && { backgroundColor: c.brand }]}>
          <Text style={{ color: o.value === value ? c.white : c.soft, fontWeight: '500', fontSize: 13 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, padding: sp.lg, gap: sp.sm },
  button: { height: 46, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: sp.lg, borderWidth: 1 },
  buttonSmall: { height: 34, paddingHorizontal: sp.md, borderRadius: theme.radius.sm },
  buttonText: { fontSize: 15, fontWeight: '600' },
  h1: { fontSize: 24, fontWeight: '700', color: c.text },
  h2: { fontSize: 18, fontWeight: '700', color: c.text },
  p: { fontSize: 15, color: c.soft, lineHeight: 21 },
  badge: { borderRadius: theme.radius.pill, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' },
  chip: { minHeight: 34, justifyContent: 'center', borderRadius: theme.radius.pill, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: 14, paddingVertical: 7 },
  label: { fontSize: 14, fontWeight: '600', color: c.text },
  input: { borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, borderRadius: theme.radius.sm, paddingHorizontal: sp.md, height: 44, fontSize: 15, color: c.text },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderColor: c.border, borderRadius: theme.radius.md, padding: sp.xl, alignItems: 'center' },
  segmented: { flexDirection: 'row', backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, padding: 3, gap: 3 },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: theme.radius.sm },
});
