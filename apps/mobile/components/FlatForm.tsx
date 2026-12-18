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
  type FlatData,
  type FlatInput,
  FURNISHING,
  FURNISHING_LABEL,
  type MyFlat,
  ROOM_FOR,
  ROOM_FOR_LABEL,
  ROOM_TYPE_LABEL,
  ROOM_TYPES,
} from '@hostels/shared';
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Choice } from '@/components/owner/parts';
import { Button, Chip, ErrorText, Field, Row } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { pickAndUploadPhoto } from '@/lib/ownerUpload';
import { theme } from '@/lib/theme';

const options = <T extends string>(values: readonly T[], labels: Record<T, string>) => values.map((value) => ({ value, label: labels[value] }));
const label = { fontSize: 14, fontWeight: '600' as const, color: theme.colors.text };

export type FlatSubmit = FlatInput & { removePhotos: string[] };

/** A flat or room listing, new or being edited (PRP-17). Photos upload as they are picked. */
export function FlatForm({ flat, busy, onSave }: { flat: MyFlat | null; busy: boolean; onSave: (input: FlatSubmit) => void }) {
  const [kind, setKind] = useState<FlatInput['kind']>(flat?.kind ?? 'flat');
  const [layout, setLayout] = useState<FlatData['layout']>(flat?.layout ?? null);
  const [roomType, setRoomType] = useState<FlatData['roomType']>(flat?.roomType ?? null);
  const [roomFor, setRoomFor] = useState<FlatData['roomFor']>(flat?.roomFor ?? null);
  const [title, setTitle] = useState(flat?.title ?? '');
  const [area, setArea] = useState(flat?.area ?? '');
  const [address, setAddress] = useState(flat?.address ?? '');
  const [rent, setRent] = useState(flat ? String(flat.rent) : '');
  const [deposit, setDeposit] = useState(flat ? String(flat.deposit) : '');
  const [maintenance, setMaintenance] = useState(flat ? String(flat.maintenance) : '');
  const [availableFrom, setAvailableFrom] = useState(flat?.availableFrom ?? '');
  const [furnishing, setFurnishing] = useState<FlatInput['furnishing']>(flat?.furnishing ?? 'semi');
  const [suits, setSuits] = useState<NonNullable<FlatInput['suits']>>(flat?.suits ?? 'anyone');
  const [amenities, setAmenities] = useState<string[]>(flat?.amenities ?? []);
  const [description, setDescription] = useState(flat?.description ?? '');
  const [rules, setRules] = useState(flat?.rules ?? '');
  const [kept, setKept] = useState<string[]>(flat?.photos ?? []);
  const [added, setAdded] = useState<{ upload: string; url: string }[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const toggle = (a: string) => setAmenities((xs) => (xs.includes(a) ? xs.filter((x) => x !== a) : [...xs, a]));
  const full = kept.length + added.length >= FLAT_MAX_PHOTOS;

  async function addPhoto() {
    setPhotoErr(null);
    setPhotoBusy(true);
    try {
      const p = await pickAndUploadPhoto('listing');
      if (p) setAdded((xs) => [...xs, p]);
    } catch (e) {
      setPhotoErr(errorMessage(e));
    } finally {
      setPhotoBusy(false);
    }
  }

  const save = () =>
    onSave({
      kind,
      layout: kind === 'flat' ? layout : null,
      roomType: kind === 'room' ? roomType : null,
      roomFor: kind === 'room' ? roomFor : null,
      title: title.trim(),
      area: area.trim(),
      address: address.trim(),
      lat: flat?.lat ?? null,
      lng: flat?.lng ?? null,
      rent: Number(rent) || 0,
      deposit: Number(deposit) || 0,
      maintenance: Number(maintenance) || 0,
      availableFrom: availableFrom.trim(),
      furnishing,
      suits,
      amenities: amenities as FlatInput['amenities'],
      description: description.trim(),
      rules: rules.trim(),
      photos: added.map((p) => p.upload),
      removePhotos: (flat?.photos ?? []).filter((p) => !kept.includes(p)),
    });

  return (
    <View style={{ gap: theme.spacing.md }}>
      <Choice label="What are you listing?" value={kind} options={options(FLAT_KINDS, FLAT_KIND_LABEL)} onChange={setKind} />
      <Text style={{ color: theme.colors.muted, fontSize: 12 }}>Renting the flat yourself? List a room only if your landlord allows it.</Text>
      {kind === 'flat' ? (
        <Choice label="Layout" value={layout} options={options(FLAT_LAYOUTS, FLAT_LAYOUT_LABEL)} onChange={setLayout} />
      ) : (
        <>
          <Choice label="Room type" value={roomType} options={options(ROOM_TYPES, ROOM_TYPE_LABEL)} onChange={setRoomType} />
          <Choice label="Room is for" value={roomFor} options={options(ROOM_FOR, ROOM_FOR_LABEL)} onChange={setRoomFor} />
        </>
      )}
      <Field label="Title" hint="For example: 2 BHK near Inorbit Mall" maxLength={100} value={title} onChangeText={setTitle} />
      <Field label="Area" maxLength={60} value={area} onChangeText={setArea} />
      <Row>{AREAS.map((a) => <Chip key={a} label={a} active={area === a} onPress={() => setArea(a)} />)}</Row>
      <Field label="Address" hint="Only our reviewers see it. Search shows the area only." maxLength={300} value={address} onChangeText={setAddress} />
      <Field label="Rent (₹ a month)" keyboardType="number-pad" value={rent} onChangeText={setRent} />
      <Field label="Deposit (₹)" keyboardType="number-pad" value={deposit} onChangeText={setDeposit} />
      <Field label="Maintenance (₹ a month)" keyboardType="number-pad" value={maintenance} onChangeText={setMaintenance} />
      <Field label="Available from (YYYY-MM-DD)" placeholder="2026-12-15" value={availableFrom} onChangeText={setAvailableFrom} />
      <Choice label="Furnishing" value={furnishing} options={options(FURNISHING, FURNISHING_LABEL)} onChange={setFurnishing} />
      <Choice label="Best for" value={suits} options={options(FLAT_SUITS, FLAT_SUITS_LABEL)} onChange={setSuits} />
      <View style={{ gap: theme.spacing.xs }}>
        <Text style={label}>What it has</Text>
        <Row>{FLAT_AMENITIES.map((a) => <Chip key={a} label={FLAT_AMENITY_LABEL[a]} active={amenities.includes(a)} onPress={() => toggle(a)} />)}</Row>
      </View>
      <Field label="Description" multiline maxLength={2000} value={description} onChangeText={setDescription} />
      <Field label="House rules" hint="A listing that shuts people out by religion, caste or community is refused." multiline maxLength={1000} value={rules} onChangeText={setRules} />
      <View style={{ gap: theme.spacing.xs }}>
        <Text style={label}>Photos</Text>
        <Row>
          {[...kept.map((url) => ({ url, remove: () => setKept((xs) => xs.filter((x) => x !== url)) })), ...added.map((p) => ({ url: p.url, remove: () => setAdded((xs) => xs.filter((x) => x !== p)) }))].map((p, i) => (
            <View key={p.url} style={{ gap: 4 }}>
              <Image source={{ uri: p.url }} style={{ width: 72, height: 72, borderRadius: theme.radius.sm, backgroundColor: theme.colors.brandSoft }} accessibilityLabel={`Listing photo ${i + 1}`} />
              <Button small variant="ghost" title="Remove" label={`Remove photo ${i + 1}`} onPress={p.remove} />
            </View>
          ))}
        </Row>
        {!full && <Button small variant="secondary" title="Add a photo" busy={photoBusy} onPress={addPhoto} />}
        <Text style={{ color: theme.colors.muted, fontSize: 12 }}>JPEG, PNG or WebP, up to {FLAT_MAX_PHOTOS}.</Text>
        <ErrorText>{photoErr}</ErrorText>
      </View>
      <Button title={flat ? 'Save and send for review' : 'Send for review'} busy={busy || photoBusy} onPress={save} />
    </View>
  );
}
