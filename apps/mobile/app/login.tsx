import { type AuthMethods, type AuthSession, failureTitle, PASSWORD_MIN_LENGTH } from '@hostels/shared';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LegalLinks } from '@/components/LegalLinks';
import { Button, ErrorState, ErrorText, Field, H1, Loading, Notice, P, Screen } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { theme } from '@/lib/theme';

type View_ = 'otp' | 'otp-code' | 'password' | 'signup';

export default function Login() {
  const { next, role } = useLocalSearchParams<{ next?: string; role?: string }>();
  const { signIn } = useAuth();
  const [methods, setMethods] = useState<AuthMethods | null>(null);
  const [view, setView] = useState<View_>('password');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  // Only applies when this phone signs up for the first time; existing accounts keep their role.
  const [owner, setOwner] = useState(role === 'owner');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTitle, setErrorTitle] = useState("Can't reach Hostels");

  const loadMethods = () => {
    setError(null);
    api.auth
      .methods()
      .then((m) => {
        setMethods(m);
        // Text-message code first when this server offers it, otherwise password.
        setView(m.otp !== 'off' ? 'otp' : 'password');
      })
      .catch((e) => {
        // A server fault and a lost connection need different words.
        setErrorTitle(failureTitle(e));
        setError(errorMessage(e));
      });
  };
  // Load once on open; Try again calls it again.
  useEffect(loadMethods, []);

  async function finish(session: AuthSession) {
    await signIn(session.token, session.user);
    const to = next?.startsWith('/') && !next.startsWith('//') ? next : null;
    // Returns to the target if it is already open beneath the login, so it is never stacked twice.
    if (to) return router.dismissTo(to as never);
    if (router.canGoBack()) router.back();
    if (session.user.role !== 'tenant') router.navigate('/profile');
  }

  // Each view starts clean, and going back to the number step drops the code sent to the old number.
  const changeView = (to: View_) => {
    setView(to);
    setError(null);
    if (to === 'otp') {
      setOtp('');
      setDevOtp(null);
    }
  };

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    act(async () => {
      const res = await api.auth.requestOtp({ phone });
      setDevOtp(res.devOtp ?? null);
      if (res.devOtp) setOtp(res.devOtp);
      setView('otp-code');
    });
  const ownerRole = owner ? ('owner' as const) : undefined;
  const verify = () => act(async () => finish(await api.auth.verifyOtp({ phone, otp, name: name.trim() || undefined, role: ownerRole })));
  const logIn = () => act(async () => finish(await api.auth.login({ phone, password })));
  const signUp = () => act(async () => finish(await api.auth.register({ phone, password, name: name.trim(), role: ownerRole })));
  const demo = (p: string) => act(async () => finish(await api.auth.demo(p)));

  if (!methods) {
    return (
      <Screen>
        <H1>Log in</H1>
        {error ? <ErrorState title={errorTitle} message={error} onRetry={loadMethods} /> : <Loading />}
      </Screen>
    );
  }

  const phoneOk = phone.replace(/\D/g, '').length >= 10;
  const otpOn = methods.otp !== 'off';

  return (
    <Screen>
      {methods.mode === 'demo' ? (
        <>
          <H1>Try the demo</H1>
          <P>Pick an account to look around. Data resets and no real payments happen.</P>
        </>
      ) : view === 'otp' ? (
        <>
          <H1>Log in with your phone</H1>
          <P>We'll text you a 6-digit code. New here? This creates your account.</P>
          <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" placeholder="98765 43210" value={phone} onChangeText={setPhone} autoFocus maxLength={14} />
          <ErrorText>{error}</ErrorText>
          <OwnerToggle checked={owner} onToggle={() => setOwner(!owner)} />
          <Button title="Send code" onPress={send} busy={busy} disabled={!phoneOk} />
          {methods.password && <Button title="Log in with a password" variant="ghost" onPress={() => changeView('password')} />}
        </>
      ) : view === 'otp-code' ? (
        <>
          <H1>Enter the code</H1>
          <P>Sent to +91 {phone}.</P>
          {devOtp && <Notice>Dev mode: the code is {devOtp}.</Notice>}
          <Field label="Code" keyboardType="number-pad" autoComplete="one-time-code" value={otp} onChangeText={setOtp} maxLength={6} autoFocus />
          <Field label="Your name" hint="Only needed the first time." value={name} onChangeText={setName} maxLength={80} autoComplete="name" />
          <ErrorText>{error}</ErrorText>
          <Button title="Log in" onPress={verify} busy={busy} disabled={otp.length !== 6} />
          <Button title="Use a different number" variant="ghost" onPress={() => changeView('otp')} />
        </>
      ) : view === 'password' ? (
        <>
          <H1>Log in</H1>
          <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" placeholder="98765 43210" value={phone} onChangeText={setPhone} maxLength={14} />
          <Field label="Password" secureTextEntry autoComplete="current-password" textContentType="password" value={password} onChangeText={setPassword} maxLength={128} />
          <ErrorText>{error}</ErrorText>
          <Button title="Log in" onPress={logIn} busy={busy} disabled={!phoneOk || !password} />
          {methods.signup && <Button title="Create an account" variant="ghost" onPress={() => changeView('signup')} />}
          {otpOn && <Button title="Text me a code instead" variant="ghost" onPress={() => changeView('otp')} />}
        </>
      ) : (
        <>
          <H1>Create your account</H1>
          <Field label="Your name" value={name} onChangeText={setName} maxLength={80} autoComplete="name" />
          <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" placeholder="98765 43210" value={phone} onChangeText={setPhone} maxLength={14} />
          <Field
            label="Password"
            hint={`At least ${PASSWORD_MIN_LENGTH} characters. A few words with spaces works well.`}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
            value={password}
            onChangeText={setPassword}
            maxLength={128}
          />
          <ErrorText>{error}</ErrorText>
          <OwnerToggle checked={owner} onToggle={() => setOwner(!owner)} />
          <Button title="Create account" onPress={signUp} busy={busy} disabled={!phoneOk || !name.trim() || password.length < PASSWORD_MIN_LENGTH} />
          <Button title="I already have an account" variant="ghost" onPress={() => changeView('password')} />
        </>
      )}

      {methods.demo.enabled && methods.demo.accounts.length > 0 && (
        <View style={{ gap: 8, marginTop: 16 }}>
          <P muted>Demo accounts (sample data only):</P>
          {methods.demo.accounts.map((a) => (
            <Button key={a.phone} title={`Demo ${a.role}`} variant="secondary" onPress={() => demo(a.phone)} busy={busy} />
          ))}
          {methods.mode === 'demo' && <ErrorText>{error}</ErrorText>}
        </View>
      )}
      <LegalLinks />
    </Screen>
  );
}

/** "I own or run a hostel": new accounts made with it start as owners. */
function OwnerToggle({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onToggle}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: 44 }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: 2,
          borderColor: checked ? theme.colors.brand : theme.colors.border,
          backgroundColor: checked ? theme.colors.brand : theme.colors.surface,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked && <Text style={{ color: theme.colors.white, fontWeight: '700', fontSize: 13 }}>✓</Text>}
      </View>
      <Text style={{ color: theme.colors.soft, fontSize: 15 }}>I own or run a hostel</Text>
    </Pressable>
  );
}
