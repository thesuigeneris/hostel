import {
  AREAS,
  FOOD_HABITS,
  FOOD_LABEL,
  type MyRoommateProfile,
  OCCUPATION_LABEL,
  OCCUPATIONS,
  PERSON_GENDER_LABEL,
  PERSON_GENDERS,
  SLEEP_HABITS,
  SLEEP_LABEL,
  SMOKING_HABITS,
  SMOKING_LABEL,
} from '@hostels/shared';
import { SubmitButton } from '@/components/SubmitButton';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui';
import { saveProfileAction } from './actions';

/** The roommate profile, new or being edited. */
export function ProfileForm({ profile }: { profile: MyRoommateProfile }) {
  const areas = [...new Set([...AREAS, ...(profile?.areas ?? [])])];
  return (
    <form action={saveProfileAction} className="grid gap-4 sm:grid-cols-2">
      <Field label="Your gender">
        <Select name="gender" defaultValue={profile?.gender ?? 'unsaid'} required>
          {PERSON_GENDERS.map((g) => <option key={g} value={g}>{PERSON_GENDER_LABEL[g]}</option>)}
        </Select>
      </Field>
      <div className="flex items-end">
        <Checkbox name="sameGenderOnly" defaultChecked={profile?.sameGenderOnly ?? false} label="Only live with someone of the same gender" />
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm font-medium text-ink">Areas you’d live in (up to 3)</legend>
        <div className="flex flex-wrap gap-x-4">
          {areas.map((a) => <Checkbox key={a} name="areas" value={a} defaultChecked={profile?.areas.includes(a) ?? false} label={a} />)}
        </div>
      </fieldset>
      <Field label="Your share of the rent (₹ a month)">
        <Input name="budget" type="number" inputMode="numeric" min={1000} max={200000} step={500} required defaultValue={profile?.budget} />
      </Field>
      <Field label="Moving in" hint="The month you want to move">
        <Input name="moveIn" type="month" required defaultValue={profile?.moveIn} />
      </Field>
      <Field label="Food">
        <Select name="food" defaultValue={profile?.food ?? 'any'}>
          {FOOD_HABITS.map((f) => <option key={f} value={f}>{FOOD_LABEL[f]}</option>)}
        </Select>
      </Field>
      <Field label="Smoking">
        <Select name="smoking" defaultValue={profile?.smoking ?? 'no'}>
          {SMOKING_HABITS.map((s) => <option key={s} value={s}>{SMOKING_LABEL[s]}</option>)}
        </Select>
      </Field>
      <Field label="Sleep">
        <Select name="sleep" defaultValue={profile?.sleep ?? 'flexible'}>
          {SLEEP_HABITS.map((s) => <option key={s} value={s}>{SLEEP_LABEL[s]}</option>)}
        </Select>
      </Field>
      <Field label="Work">
        <Select name="occupation" defaultValue={profile?.occupation ?? 'working'}>
          {OCCUPATIONS.map((o) => <option key={o} value={o}>{OCCUPATION_LABEL[o]}</option>)}
        </Select>
      </Field>
      <Field label="Languages" hint="Up to 3, separated by commas" optional>
        <Input name="languages" maxLength={100} defaultValue={profile?.languages.join(', ')} placeholder="Telugu, Hindi" />
      </Field>
      <Field label="About you" hint="Shown with your first name. Don’t put your number here." optional>
        <Textarea name="note" maxLength={280} defaultValue={profile?.note} />
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>Save profile</SubmitButton>
      </div>
    </form>
  );
}
