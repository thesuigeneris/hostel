import {
  AREAS,
  FOOD_HABITS,
  FOOD_LABEL,
  type MyRoommateProfile,
  OCCUPATION_LABEL,
  OCCUPATIONS,
  PERSON_GENDER_LABEL,
  PERSON_GENDERS,
  type RoommateProfileInput,
  SLEEP_HABITS,
  SLEEP_LABEL,
  SMOKING_HABITS,
  SMOKING_LABEL,
} from '@hostels/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Choice, Toggle } from '@/components/owner/parts';
import { Button, Chip, Field, Row } from '@/components/ui';
import { theme } from '@/lib/theme';

const options = <T extends string>(values: readonly T[], labels: Record<T, string>) => values.map((value) => ({ value, label: labels[value] }));

/** The roommate profile, new or being edited (PRP-16). */
export function RoommateProfileForm({ profile, busy, onSave }: { profile: MyRoommateProfile; busy: boolean; onSave: (input: RoommateProfileInput) => void }) {
  const [gender, setGender] = useState<RoommateProfileInput['gender']>(profile?.gender ?? 'unsaid');
  const [sameGenderOnly, setSameGenderOnly] = useState(profile?.sameGenderOnly ?? false);
  const [areas, setAreas] = useState<string[]>(profile?.areas ?? []);
  const [budget, setBudget] = useState(profile ? String(profile.budget) : '');
  const [moveIn, setMoveIn] = useState(profile?.moveIn ?? '');
  const [food, setFood] = useState<RoommateProfileInput['food']>(profile?.food ?? 'any');
  const [smoking, setSmoking] = useState<RoommateProfileInput['smoking']>(profile?.smoking ?? 'no');
  const [sleep, setSleep] = useState<RoommateProfileInput['sleep']>(profile?.sleep ?? 'flexible');
  const [occupation, setOccupation] = useState<RoommateProfileInput['occupation']>(profile?.occupation ?? 'working');
  const [languages, setLanguages] = useState(profile?.languages.join(', ') ?? '');
  const [note, setNote] = useState(profile?.note ?? '');
  const allAreas = [...new Set([...AREAS, ...(profile?.areas ?? [])])];
  const toggleArea = (a: string) => setAreas((xs) => (xs.includes(a) ? xs.filter((x) => x !== a) : [...xs, a]));

  const save = () =>
    onSave({
      gender,
      sameGenderOnly,
      areas,
      budget: Number(budget) || 0,
      moveIn: moveIn.trim(),
      food,
      smoking,
      sleep,
      occupation,
      languages: languages.split(',').map((l) => l.trim()).filter(Boolean),
      note: note.trim(),
    });

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Choice label="Your gender" value={gender} options={options(PERSON_GENDERS, PERSON_GENDER_LABEL)} onChange={setGender} />
      <Toggle label="Only live with someone of the same gender" value={sameGenderOnly} onChange={setSameGenderOnly} />
      <View style={{ gap: theme.spacing.xs }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: theme.colors.text }}>Areas you’d live in (up to 3)</Text>
        <Row>{allAreas.map((a) => <Chip key={a} label={a} active={areas.includes(a)} onPress={() => toggleArea(a)} />)}</Row>
      </View>
      <Field label="Your share of the rent (₹ a month)" keyboardType="number-pad" value={budget} onChangeText={setBudget} />
      <Field label="Moving in (YYYY-MM)" placeholder="2026-12" value={moveIn} onChangeText={setMoveIn} />
      <Choice label="Food" value={food} options={options(FOOD_HABITS, FOOD_LABEL)} onChange={setFood} />
      <Choice label="Smoking" value={smoking} options={options(SMOKING_HABITS, SMOKING_LABEL)} onChange={setSmoking} />
      <Choice label="Sleep" value={sleep} options={options(SLEEP_HABITS, SLEEP_LABEL)} onChange={setSleep} />
      <Choice label="Work" value={occupation} options={options(OCCUPATIONS, OCCUPATION_LABEL)} onChange={setOccupation} />
      <Field label="Languages" hint="Up to 3, separated by commas" placeholder="Telugu, Hindi" value={languages} onChangeText={setLanguages} />
      <Field label="About you" hint="Shown with your first name. Don’t put your number here." multiline maxLength={280} value={note} onChangeText={setNote} />
      <Button title="Save profile" busy={busy} onPress={save} />
    </View>
  );
}
