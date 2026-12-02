import { Stack, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { FlatForm, type FlatSubmit } from '@/components/FlatForm';
import { whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, Loading, P, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

/** List a flat or room, or edit one (`?edit=<id>`). Either way it goes to our team for review. */
export default function NewFlatScreen() {
  const { user, ready } = useAuth();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: edit ? 'Edit your listing' : 'List a flat or room' }} />
      {!ready ? (
        <Loading />
      ) : !user ? (
        <Screen>
          <Empty title="Log in first">Log in to list a flat or a room.</Empty>
          <Button title="Log in" onPress={() => router.push('/login')} />
        </Screen>
      ) : !user.phoneVerified ? (
        <Screen>
          <Empty title="Prove your phone first">Log in once with a texted code. Then you can list a place.</Empty>
        </Screen>
      ) : (
        <Form edit={edit} />
      )}
    </>
  );
}

function Form({ edit }: { edit?: string }) {
  const s = useLoad(async () => (edit ? ((await api.flats.mine()).listings.find((l) => l.id === edit) ?? null) : null), [edit]);
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const flat = s.data ?? null;
  // The API ignores removePhotos on a new listing.
  const save = (input: FlatSubmit) =>
    a.run('save', async () => {
      await (flat ? api.flats.update(flat.id, input) : api.flats.create(input));
      router.replace('/flats/mine');
    });
  return (
    <Screen>
      <P muted>{flat ? 'Saving sends it back to our team, so it leaves search until they approve it again.' : 'Free. Our team checks it, then it shows in search for 30 days.'}</P>
      <ErrorText>{a.error}</ErrorText>
      <Card>
        <FlatForm flat={flat} busy={a.busy === 'save'} onSave={save} />
      </Card>
    </Screen>
  );
}
