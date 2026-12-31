import { addDays, ApiError, dateLabel, istDate, type Meal, weekday, weekStart } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, HostelHeader, Muted, PausedPartnerNotice, Stepper, Upsell, whileLoading } from '@/components/owner/parts';
import { Button, Card, ErrorText, Field, Loading, Notice, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { hasPlan, type MenuSlot, menuGrid, menuItems } from '@/lib/owner';
import { confirm, useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

export default function MenuScreen() {
  return (
    <RoleGate need="hostel">
      <Stack.Screen options={{ title: 'Weekly menu' }} />
      <Menu />
    </RoleGate>
  );
}

function Menu() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const thisWeek = weekStart(istDate());
  const [week, setWeek] = useState(thisWeek);
  const s = useLoad(async () => {
    const h = await api.owner.hostel(id);
    // The plan tier, not the effective plan: a paused Partner still feeds its existing subscribers.
    if (!hasPlan(h.plan.plan, 'partner')) return { h, menu: null, partners: [], week };
    const [menu, partners] = await Promise.all([
      api.owner.menu(id, week).catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))),
      api.hostels.foodPartners().catch(() => []),
    ]);
    return { h, menu, partners, week };
  }, [id, week]);
  const a = useAction();
  const [theme_, setTheme] = useState('');
  const [grid, setGrid] = useState<MenuSlot[]>([]);
  const [day, setDay] = useState(0);

  const dirty = useRef(false);
  const seeded = useRef<string | null>(null);

  useEffect(() => {
    if (!s.data || s.data.week !== week) return;
    // A refetch of the same week keeps unsaved edits; a new week or a saved state reseeds the grid.
    if (dirty.current && seeded.current === week) return;
    setGrid(menuGrid(week, s.data.menu));
    setTheme(s.data.menu?.theme ?? '');
    seeded.current = week;
  }, [s.data, week]);

  const gate = whileLoading(s);
  if (gate) return gate;
  // The grid is edited and saved only for the week that was loaded.
  if (s.data!.week !== week || seeded.current !== week) return <Loading />;
  const { h, partners } = s.data!;
  if (!hasPlan(h.plan.plan, 'partner')) {
    return <Screen><HostelHeader h={h} /><ErrorText>{s.error}</ErrorText><Upsell hostelId={id} plan="partner" feature="Weekly menus" /></Screen>;
  }
  const date = addDays(week, day);
  const slots = grid.filter((g) => g.date === date);
  const edit = (meal: Meal, patch: Partial<MenuSlot>) => {
    dirty.current = true;
    setGrid((g) => g.map((x) => (x.date === date && x.meal === meal ? { ...x, ...patch } : x)));
  };
  const toWeek = async (to: string) => {
    if (dirty.current && !(await confirm('Discard the unsaved changes to this week?', 'Discard'))) return;
    dirty.current = false;
    setWeek(to);
  };

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <HostelHeader h={h} />
      {h.plan.suspended && <PausedPartnerNotice hostelId={id} />}
      <Stepper label={`Week of ${dateLabel(week)}${week === thisWeek ? ' (this week)' : ''}`} onPrev={() => toWeek(addDays(week, -7))} onNext={() => toWeek(addDays(week, 7))} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <Button
        small
        variant="secondary"
        title="Copy last week"
        busy={a.busy === 'copy'}
        onPress={async () => {
          if (!(await confirm("Replace this week with last week's menu?", 'Replace'))) return;
          a.run('copy', async () => { await api.owner.copyLastWeek(id, week); dirty.current = false; await s.reload(); }, "Copied last week's menu");
        }}
      />
      <Card>
        <Field label="Theme" value={theme_} onChangeText={(v) => { dirty.current = true; setTheme(v); }} maxLength={80} placeholder="South Indian week" />
        <Choice value={String(day)} options={Array.from({ length: 7 }, (_, i) => ({ value: String(i), label: weekday(addDays(week, i)) }))} onChange={(v) => setDay(Number(v))} />
        <Text style={{ color: theme.colors.text, fontWeight: '700', fontSize: 16 }}>{weekday(date)}, {dateLabel(date)}</Text>
        {slots.map((sl) => (
          <View key={sl.meal} style={{ gap: theme.spacing.xs, borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing.sm }}>
            <Text style={{ color: theme.colors.muted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' }}>{sl.meal}</Text>
            <Field label="Veg dish" value={sl.vegDish} onChangeText={(v) => edit(sl.meal, { vegDish: v })} maxLength={120} />
            <Field label="Non-veg (optional)" value={sl.nonVegDish} onChangeText={(v) => edit(sl.meal, { nonVegDish: v })} maxLength={120} />
            {partners.length > 0 && (
              <Choice
                value={sl.foodPartnerId ?? ''}
                options={[{ value: '', label: 'Own kitchen' }, ...partners.map((p) => ({ value: p.id, label: p.name }))]}
                onChange={(v) => edit(sl.meal, { foodPartnerId: v || null })}
              />
            )}
          </View>
        ))}
        <Muted>Leave a veg dish empty to skip that meal. Subscribers see the menu in their app and can skip meals before the cut-off. Saving saves the whole week.</Muted>
        <Button
          title="Save menu"
          busy={a.busy === 'save'}
          onPress={() => a.run('save', async () => { await api.owner.saveMenu(id, week, { theme: theme_, items: menuItems(grid) }); dirty.current = false; await s.reload(); }, 'Menu saved')}
        />
      </Card>
    </Screen>
  );
}
