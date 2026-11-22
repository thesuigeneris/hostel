import {
  AREAS,
  FLAT_AMENITIES,
  FLAT_AMENITY_LABEL,
  FLAT_KIND_LABEL,
  FLAT_KINDS,
  FLAT_LAYOUT_LABEL,
  FLAT_LAYOUTS,
  FLAT_MAX_PHOTOS,
  FLAT_SUITS,
  FLAT_SUITS_LABEL,
  FURNISHING,
  FURNISHING_LABEL,
  type MyFlat,
  ROOM_FOR,
  ROOM_FOR_LABEL,
  ROOM_TYPE_LABEL,
  ROOM_TYPES,
} from '@hostels/shared';
import { SubmitButton } from '@/components/SubmitButton';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui';
import { createFlatAction, updateFlatAction } from './actions';
import { FlatPin } from './FlatPin';

const legend = 'mb-1 text-sm font-medium text-ink';

/** A flat or room listing, new or being edited. Editing sends it back for review. */
export function FlatForm({ flat }: { flat: MyFlat | null }) {
  return (
    <form action={flat ? updateFlatAction : createFlatAction} className="grid gap-4 sm:grid-cols-2">
      {flat && <input type="hidden" name="flatId" value={flat.id} />}

      <fieldset className="sm:col-span-2">
        <legend className={legend}>What are you listing?</legend>
        <p className="mb-1 text-xs text-ink-muted">Renting the flat yourself? List a room only if your landlord allows it.</p>
        <div className="flex flex-wrap gap-x-6">
          {FLAT_KINDS.map((k) => (
            <label key={k} className="flex min-h-11 items-center gap-2 text-sm text-ink-soft">
              <input type="radio" name="kind" value={k} required defaultChecked={(flat?.kind ?? 'flat') === k} className="h-5 w-5 accent-brand" />
              {FLAT_KIND_LABEL[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Layout" hint="For an apartment">
        <Select name="layout" defaultValue={flat?.layout ?? ''}>
          <option value="">Choose</option>
          {FLAT_LAYOUTS.map((l) => <option key={l} value={l}>{FLAT_LAYOUT_LABEL[l]}</option>)}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Room type" hint="For a room">
          <Select name="roomType" defaultValue={flat?.roomType ?? ''}>
            <option value="">Choose</option>
            {ROOM_TYPES.map((t) => <option key={t} value={t}>{ROOM_TYPE_LABEL[t]}</option>)}
          </Select>
        </Field>
        <Field label="Room is for" hint="For a room">
          <Select name="roomFor" defaultValue={flat?.roomFor ?? ''}>
            <option value="">Choose</option>
            {ROOM_FOR.map((r) => <option key={r} value={r}>{ROOM_FOR_LABEL[r]}</option>)}
          </Select>
        </Field>
      </div>

      <div className="sm:col-span-2">
        <Field label="Title" hint="For example: 2 BHK near Inorbit Mall">
          <Input name="title" required minLength={5} maxLength={100} defaultValue={flat?.title} />
        </Field>
      </div>
      <Field label="Area">
        <Input name="area" required minLength={2} maxLength={60} list="flat-areas" defaultValue={flat?.area} />
        <datalist id="flat-areas">{AREAS.map((a) => <option key={a} value={a} />)}</datalist>
      </Field>
      <Field label="Address" hint="Only our reviewers see it. Search shows the area only.">
        <Input name="address" required minLength={5} maxLength={300} defaultValue={flat?.address} />
      </Field>

      <FlatPin lat={flat?.lat ?? null} lng={flat?.lng ?? null} />

      <Field label="Rent (₹ a month)">
        <Input name="rent" type="number" inputMode="numeric" required min={500} max={500000} defaultValue={flat?.rent} />
      </Field>
      <Field label="Deposit (₹)" optional>
        <Input name="deposit" type="number" inputMode="numeric" min={0} max={5000000} defaultValue={flat?.deposit ?? 0} />
      </Field>
      <Field label="Maintenance (₹ a month)" optional>
        <Input name="maintenance" type="number" inputMode="numeric" min={0} max={100000} defaultValue={flat?.maintenance ?? 0} />
      </Field>
      <Field label="Available from">
        <Input name="availableFrom" type="date" required defaultValue={flat?.availableFrom} />
      </Field>
      <Field label="Furnishing">
        <Select name="furnishing" defaultValue={flat?.furnishing ?? 'semi'}>
          {FURNISHING.map((x) => <option key={x} value={x}>{FURNISHING_LABEL[x]}</option>)}
        </Select>
      </Field>
      <Field label="Best for">
        <Select name="suits" defaultValue={flat?.suits ?? 'anyone'}>
          {FLAT_SUITS.map((x) => <option key={x} value={x}>{FLAT_SUITS_LABEL[x]}</option>)}
        </Select>
      </Field>

      <fieldset className="sm:col-span-2">
        <legend className={legend}>What it has</legend>
        <div className="flex flex-wrap gap-x-4">
          {FLAT_AMENITIES.map((a) => <Checkbox key={a} name="amenities" value={a} defaultChecked={flat?.amenities.includes(a) ?? false} label={FLAT_AMENITY_LABEL[a]} />)}
        </div>
      </fieldset>
      <div className="sm:col-span-2">
        <Field label="Description" optional>
          <Textarea name="description" maxLength={2000} defaultValue={flat?.description} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="House rules" hint="A listing that shuts people out by religion, caste or community is refused." optional>
          <Textarea name="rules" maxLength={1000} defaultValue={flat?.rules} />
        </Field>
      </div>

      {flat && flat.photos.length > 0 && (
        <fieldset className="sm:col-span-2">
          <legend className={legend}>Photos (tick to remove)</legend>
          <div className="flex flex-wrap gap-3">
            {flat.photos.map((p, i) => (
              <label key={p} className="grid gap-1 text-xs text-ink-soft">
                <img src={p} alt="" className="h-20 w-28 rounded-lg object-cover" />
                <span className="flex items-center gap-1">
                  <input type="checkbox" name="removePhotos" value={p} className="h-4 w-4 accent-brand" />
                  Remove photo {i + 1}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="sm:col-span-2">
        <Field label="Add photos" hint={`JPEG, PNG or WebP. Up to ${FLAT_MAX_PHOTOS} in all, 6 MB at a time.`} optional>
          <input type="file" name="photos" multiple accept="image/jpeg,image/png,image/webp" className="text-sm" />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <SubmitButton pendingText="Saving…">{flat ? 'Save and send for review' : 'Send for review'}</SubmitButton>
      </div>
    </form>
  );
}
