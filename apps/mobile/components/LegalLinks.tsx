import { LEGAL_PAGES } from '@hostels/shared';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { ErrorText, Row } from '@/components/ui';
import { WEB_URL } from '@/lib/config';
import { openLink } from '@/lib/links';
import { theme } from '@/lib/theme';

/** Opens the website's legal pages, which the app links to from sign-in and the profile. */
export function LegalLinks() {
  const [error, setError] = useState('');
  return (
    <>
      <Row style={{ marginTop: theme.spacing.md }}>
        {LEGAL_PAGES.map((p) => (
          <Pressable key={p.path} accessibilityRole="link" onPress={() => openLink(`${WEB_URL}${p.path}`, setError, p.title.toLowerCase())}>
            <Text style={{ color: theme.colors.muted, fontSize: 13, textDecorationLine: 'underline' }}>{p.title}</Text>
          </Pressable>
        ))}
      </Row>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
