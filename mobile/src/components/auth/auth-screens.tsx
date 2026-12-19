import { IconifyIcon } from '@/components/iconify-icon';
import { SignInHero } from '@/components/auth/sign-in-hero';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { ComponentRef, Fragment, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  BackHandler,
  Easing,
  type LayoutChangeEvent,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TurboModuleRegistry,
  useWindowDimensions,
  View,
  type TurboModule,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast';
import { Fonts } from '@/constants/theme';
import { authApi } from '@/auth/auth-api';
import { useIdTokenAuthRequest } from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import type * as NativeGoogleAuth from 'react-native-nitro-google-signin';

WebBrowser.maybeCompleteAuthSession();

const INK = '#111111';
const ACCENT = INK;
const SURFACE = '#F5F5F5';
const MUTED = '#8A8A8A';

type AuthFrameProps = {
  children?: ReactNode;
  footer?: ReactNode;
  subtitle?: string;
  title: string;
  /** Handles the phone's back gesture/button for in-screen steps. */
  onBack?: () => void;
};

function AuthFrame({ children, footer, onBack, subtitle, title }: AuthFrameProps) {
  const insets = useSafeAreaInsets();

  // No on-screen back button: system back (Android button/gesture, iOS swipe,
  // browser back) navigates. In-screen steps intercept the Android back press.
  useAuthBack(onBack);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }]}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <DismissArea>
        <View style={styles.frame}>
          <View style={styles.topBar}>
            <Image contentFit="contain" source={require('@/assets/taskvyn.icon/black.svg')} style={styles.frameLogo} />
            <Text style={styles.frameBrand}>Taskvyn</Text>
          </View>

          <View>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            {subtitle ? <FitLine text={subtitle}>{subtitle}</FitLine> : null}
            {children ? <View style={styles.content}>{children}</View> : null}
          </View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
        </DismissArea>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Go back one screen, or to the welcome page when there is no history left. */
function goBackOrWelcome() {
  if (router.canGoBack()) router.back();
  else router.replace('/sign-in');
}

/** Android back: never exit the app from an inner auth page. */
function useAuthBack(onBack?: () => void) {
  // Register only while this screen is focused, so a screen underneath in the
  // stack (e.g. Log in) can't swallow the back press of the screen on top.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) { onBack(); return true; }
      if (router.canGoBack()) return false;
      router.replace('/sign-in');
      return true;
    });
    return () => sub.remove();
  }, [onBack]));
}

/** Tapping empty space dismisses the keyboard and deselects any input. */
function DismissArea({ children }: { children: ReactNode }) {
  return (
    <Pressable accessible={false} onPress={Keyboard.dismiss} style={styles.dismissArea} {...(Platform.OS === 'web' ? { tabIndex: -1 } : {})}>
      {children}
    </Pressable>
  );
}

type FieldProps = TextInputProps & {
  icon: `${string}:${string}`;
  label: string;
  password?: boolean;
};

function Field({ icon, label, password, onBlur, onFocus, ...props }: FieldProps) {
  const [hidden, setHidden] = useState(password);
  const [focused, setFocused] = useState(false);
  const focus = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(focus, { duration: 220, easing: Easing.out(Easing.cubic), toValue: focused ? 1 : 0, useNativeDriver: false }).start();
  }, [focus, focused]);

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Animated.View
        style={[styles.field, {
          backgroundColor: focus.interpolate({ inputRange: [0, 1], outputRange: [SURFACE, '#FFFFFF'] }),
          borderColor: focus.interpolate({ inputRange: [0, 1], outputRange: ['rgba(226,226,230,0)', '#E2E2E6'] }),
        }]}>
        <IconifyIcon color={focused ? INK : '#9A9A9A'} name={icon} size={16} />
        <TextInput
          autoCapitalize="none"
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          placeholderTextColor="#9A9A9A"
          secureTextEntry={Boolean(password && hidden)}
          selectionColor={ACCENT}
          style={styles.input}
          {...props}
        />
        {password ? (
          <Pressable
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            hitSlop={10}
            onPress={() => setHidden((v) => !v)}
            style={({ pressed }) => [styles.eyeButton, pressed && { opacity: 0.5 }]}>
            <IconifyIcon color="#9A9A9A" name={hidden ? 'lucide:eye' : 'lucide:eye-off'} size={16} />
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

function PrimaryButton({ label, loading = false, onPress }: { label: string; loading?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: loading }}
      disabled={loading}
      onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, styles.formButton, loading && styles.buttonBusy, pressed && styles.pressed]}>
      {loading ? (
        <ActivityIndicator accessibilityLabel={label} color="#FFFFFF" size="small" />
      ) : (
        <>
          <Text style={styles.primaryButtonText}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

/** Sends auth errors/notices to the floating toast; `inline` keeps static hints on the page. */
function FormFeedback({ message, error, inline }: { message: string; error?: boolean; inline?: boolean }) {
  const toast = useToast();
  useEffect(() => {
    if (message && !inline) toast.show({ message, type: error ? 'error' : 'success' });
  }, [error, inline, message, toast]);
  if (!inline || !message) return null;
  return <Text style={{ color: error ? '#D93D42' : '#1F8A5B', fontSize: 13, lineHeight: 18, marginTop: 10 }}>{message}</Text>;
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const setNotice = (notice: string) => { setError(false); setMessage(notice); };
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setMessage(''); setError(false);
    try { await action(); } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : 'Something went wrong. Please try again.');
    }
    finally { setBusy(false); }
  };
  return { busy, message, error, run, setNotice };
}

function OutlineButton({ icon, label, onPress, disabled = false, iconOnly = false, loading = false, accessibilityLabel }: { icon: ReactNode; label: string; onPress?: () => void; disabled?: boolean; iconOnly?: boolean; loading?: boolean; accessibilityLabel?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.outlineButton, iconOnly && styles.outlineIconOnly, disabled && !loading && styles.outlineDisabled, pressed && styles.outlinePressed]}>
      <View style={iconOnly ? styles.outlineIconCentered : styles.outlineIcon}>{loading ? <ActivityIndicator color={INK} size="small" /> : icon}</View>
      {!iconOnly && <Text style={styles.outlineLabel}>{label}</Text>}
    </Pressable>
  );
}

function GoogleSignInButton({ showLabel = false }: { showLabel?: boolean }) {
  const googleClientId = Platform.select({
    android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
    ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    default: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  });
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const nativeClientId = Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
    : process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
  if (!googleClientId || (Platform.OS !== 'web' && (!webClientId || !nativeClientId))) {
    return <GoogleSignInUnavailableButton message="Google sign-in needs OAuth client IDs. Add them to mobile/.env and backend/.env, then restart the app." />;
  }
  if (Platform.OS === 'web') return <WebGoogleSignInButton showLabel={showLabel} />;
  if (!hasNativeNitroModules()) {
    return <GoogleSignInUnavailableButton message="This app build does not include the Google sign-in native module. Rebuild the Expo development app, then restart it." />;
  }
  return <NativeGoogleSignInButton showLabel={showLabel} />;
}

function hasNativeNitroModules() {
  try {
    return TurboModuleRegistry.get<TurboModule>('NitroModules') != null;
  } catch {
    return false;
  }
}

let nativeGoogleAuthPromise: Promise<typeof NativeGoogleAuth> | null = null;

function loadNativeGoogleAuth() {
  if (!nativeGoogleAuthPromise) {
    nativeGoogleAuthPromise = import('react-native-nitro-google-signin')
      .then((nativeGoogle) => {
        nativeGoogle.GoogleOneTapSignIn.configure({
          webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID!,
          iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
        });
        return nativeGoogle;
      })
      .catch((error: unknown) => {
        nativeGoogleAuthPromise = null;
        throw error;
      });
  }
  return nativeGoogleAuthPromise;
}

function GoogleSignInUnavailableButton({ message: explanation }: { message: string }) {
  return <View style={styles.googleControl}>
    <OutlineButton disabled icon={<IconifyIcon name="logos:google-icon" size={16} />} label="Google" accessibilityLabel="Google sign-in unavailable" />
    <FormFeedback error inline message={explanation} />
  </View>;
}

function NativeGoogleSignInButton({ showLabel }: { showLabel: boolean }) {
  const [busy, setBusy] = useState(false);
  const [nativeReady, setNativeReady] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const busyRef = useRef(false);
  const nativeGoogleRef = useRef<typeof NativeGoogleAuth | null>(null);
  const { acceptTokens } = useAuth();

  useEffect(() => {
    let alive = true;
    loadNativeGoogleAuth().then((nativeGoogle) => {
      if (alive) {
        nativeGoogleRef.current = nativeGoogle;
        setNativeReady(true);
      }
    }).catch(() => {
      if (alive) {
        setError(true);
        setMessage('Google sign-in needs an Expo development build.');
      }
    });
    return () => { alive = false; };
  }, []);

  const signInWithGoogle = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(false);
    setMessage('');
    try {
      const nativeGoogle = nativeGoogleRef.current;
      if (!nativeGoogle) throw new Error('Google sign-in needs an Expo development build.');
      if (Platform.OS === 'android') await nativeGoogle.GoogleOneTapSignIn.checkPlayServices();
      // `signIn()` restores an authorized account on Android. Use the package's
      // interactive flow so users can choose any device account on every attempt.
      let result = await nativeGoogle.GoogleOneTapSignIn.createAccount();
      if (nativeGoogle.isNoSavedCredentialFoundResponse(result)) result = await nativeGoogle.GoogleOneTapSignIn.presentExplicitSignIn();
      if (nativeGoogle.isCancelledResponse(result)) {
        setMessage('Google sign-in was cancelled.');
        return;
      }
      if (!nativeGoogle.isSuccessResponse(result) || !result.data.idToken) {
        throw new Error('Google did not return a valid sign-in token. Please try again.');
      }
      await acceptTokens(await authApi.google({ idToken: result.data.idToken }));
      router.replace('/dashboard');
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : 'Google sign-in failed. Please try again.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return <View style={styles.googleControl}>
    <OutlineButton disabled={busy || !nativeReady} loading={busy} icon={<IconifyIcon name="logos:google-icon" size={16} />} label={showLabel ? 'Google' : ''} accessibilityLabel={busy ? 'Connecting to Google' : nativeReady ? 'Continue with Google' : 'Preparing Google sign-in'} iconOnly={!showLabel} onPress={signInWithGoogle} />
    <FormFeedback error={error} message={message} />
  </View>;
}

function WebGoogleSignInButton({ showLabel }: { showLabel: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const busyRef = useRef(false);
  const handledResponse = useRef(false);
  const { acceptTokens } = useAuth();
  const [request, response, promptAsync] = useIdTokenAuthRequest({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    selectAccount: true,
    scopes: ['openid', 'email', 'profile'],
  });

  useEffect(() => {
    if (response?.type === 'error' && busyRef.current) {
      busyRef.current = false;
      setBusy(false);
      setError(true);
      setMessage(response.error?.message || 'Google sign-in failed. Please try again.');
      return;
    }
    if (response?.type !== 'success' || !response.params.id_token || handledResponse.current) return;
    handledResponse.current = true;
    void (async () => {
      try {
        await acceptTokens(await authApi.google({ idToken: response.params.id_token }));
        router.replace('/dashboard');
      } catch (caught) {
        setError(true);
        setMessage(caught instanceof Error ? caught.message : 'Google sign-in failed. Please try again.');
        busyRef.current = false;
        setBusy(false);
      }
    })();
  }, [acceptTokens, response]);

  const signInWithGoogle = async () => {
    if (busyRef.current) return;
    if (!request) {
      setError(true);
      setMessage('Google sign-in is still initializing. Please try again.');
      return;
    }
    busyRef.current = true;
    handledResponse.current = false;
    setBusy(true);
    setError(false);
    setMessage('');
    try {
      const result = await promptAsync();
      if (result.type === 'cancel' || result.type === 'dismiss') {
        busyRef.current = false;
        setBusy(false);
        setMessage('Google sign-in was cancelled.');
      } else if (result.type === 'error') {
        busyRef.current = false;
        setBusy(false);
        setError(true);
        setMessage(result.error?.message || 'Google sign-in failed. Please try again.');
      }
      // On native, Expo exchanges Google's authorization code for an ID token;
      // the response effect completes the app login once that exchange finishes.
    } catch (caught) {
      busyRef.current = false;
      setBusy(false);
      setError(true);
      setMessage(caught instanceof Error ? caught.message : 'Google sign-in failed. Please try again.');
    }
  };

  return <View style={styles.googleControl}>
    <OutlineButton disabled={busy} loading={busy} icon={<IconifyIcon name="logos:google-icon" size={16} />} label={showLabel ? 'Google' : ''} accessibilityLabel={busy ? 'Connecting to Google' : 'Continue with Google'} iconOnly={!showLabel} onPress={signInWithGoogle} />
    <FormFeedback error={error} message={message} />
  </View>;
}

function Divider({ label }: { label: string }) {
  return (
    <View style={styles.divider}>
      <View style={styles.dividerLine} />
      <Text style={styles.dividerText}>{label}</Text>
      <View style={styles.dividerLine} />
    </View>
  );
}

function AuthSwitch({ label, link, onPress }: { label: string; link: string; onPress: () => void }) {
  return (
    <View style={styles.switchRow}>
      <Text style={styles.switchMuted}>{label} </Text>
      <Pressable accessibilityRole="link" hitSlop={8} onPress={onPress}>
        <Text style={styles.switchLink}>{link}</Text>
      </Pressable>
    </View>
  );
}

function SocialRow() {
  return (
    <View style={styles.socialRow}>
      <View style={{ flex: 1 }}><GoogleSignInButton /></View>
      <Pressable accessibilityLabel="Continue with Apple" accessibilityRole="button" style={styles.socialButton}>
        <IconifyIcon color={INK} name="simple-icons:apple" size={18} />
      </Pressable>
    </View>
  );
}

export function SignInScreen() {
  const [emailMode, setEmailMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { acceptTokens } = useAuth();
  const action = useAction();
  const signIn = () => action.run(async () => { const tokens = await authApi.signin({ email: email.trim(), password }); await acceptTokens(tokens); router.replace('/dashboard'); });

  const closeEmail = useCallback(() => setEmailMode(false), []);

  if (emailMode) {
    return (
      <Reanimated.View entering={FadeIn.duration(300)} key="email" style={styles.screen}>
      <AuthFrame
        footer={
          <>
            <PrimaryButton label={'Log In'} loading={action.busy} onPress={signIn} />
            <AuthSwitch label="New to Taskvyn?" link="Sign Up" onPress={() => router.push('/sign-up')} />
            <FormFeedback error={action.error} message={action.message} />
          </>
        }
        onBack={closeEmail}
        subtitle="Enter your email and password."
        title="Log in">
        <View style={styles.form}>
          <Field autoComplete="email" icon="lucide:mail" keyboardType="email-address" label="Email" onChangeText={setEmail} placeholder="you@example.com" value={email} />
          <Field autoComplete="current-password" icon="lucide:lock-keyhole" label="Password" onChangeText={setPassword} password placeholder="Enter your password" value={password} />
          <Pressable accessibilityRole="link" onPress={() => router.push('/forgot-password')} style={styles.forgotLink}>
            <Text style={styles.forgotText}>Forgot password?</Text>
          </Pressable>
        </View>
      </AuthFrame>
      </Reanimated.View>
    );
  }

  return <Reanimated.View entering={FadeIn.duration(300)} key="methods" style={styles.screen}><SignInMethods onEmail={() => setEmailMode(true)} /></Reanimated.View>;
}

/** Welcome / sign-in: brand, splash video, and sign-in options. */
function SignInMethods({ onEmail }: { onEmail: () => void }) {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      contentContainerStyle={[styles.scroll, { paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
      style={styles.screen}>
      <View style={wide ? styles.desktopLayout : styles.mobileLayout}>
        <View style={wide ? styles.showcase : styles.mobileShowcase}>
          <View style={styles.methodsBrandRow}>
            <Image contentFit="contain" source={require('@/assets/taskvyn.icon/black.svg')} style={styles.frameLogo} />
            <Text style={styles.frameBrand}>Taskvyn</Text>
          </View>
          <View style={styles.heroSlot}><SignInHero /></View>
          {wide && <Text style={styles.showcaseTitle}>All your apps,{'\n'}working together.</Text>}
        </View>
        <View style={wide ? styles.loginPanel : undefined}>
          <Text accessibilityRole="header" style={[styles.methodsTitle, width < 370 && styles.compactTitle]}>
            Welcome back
          </Text>
          <Text style={styles.methodsSubtitle}>Sign in to your Taskvyn workspace.</Text>
          <Pressable accessibilityRole="button" onPress={onEmail} style={({ pressed }) => [styles.primaryButton, styles.emailButton, pressed && styles.pressed]}>
            <IconifyIcon color="#FFFFFF" name="lucide:mail" size={17} />
            <Text style={styles.primaryButtonText}>Continue with email</Text>
          </Pressable>
          <Divider label="or" />
          <View style={styles.socialRow}>
            <View style={{ flex: 1 }}><GoogleSignInButton showLabel /></View>
            <View style={{ flex: 1 }}>
              <OutlineButton icon={<IconifyIcon color={INK} name="simple-icons:apple" size={17} />} label="Apple" accessibilityLabel="Continue with Apple" />
            </View>
          </View>
          <AuthSwitch label="New to Taskvyn?" link="Sign up" onPress={() => router.push('/sign-up')} />
        </View>
      </View>
    </ScrollView>
  );
}

export function SignUpScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();
  const createAccount = () => action.run(async () => {
    const result = await authApi.signup({ name: name.trim(), email: email.trim(), password });
    router.push({ pathname: '/verify-email', params: { email: result.email, flow: 'signup', notice: result.message } });
  });
  return (
    <AuthFrame
      footer={
        <>
          <PrimaryButton label={'Create Account'} loading={action.busy} onPress={createAccount} />
          <AuthSwitch label="Already have an account?" link="Log In" onPress={goBackOrWelcome} />
          <FormFeedback error={action.error} message={action.message} />
        </>
      }
      subtitle="Start automating in minutes." title="Create your account">
      <View style={styles.form}>
        <Field autoCapitalize="words" autoComplete="name" icon="lucide:user" label="Full name" onChangeText={setName} placeholder="Jane Cooper" value={name} />
        <Field autoComplete="email" icon="lucide:mail" keyboardType="email-address" label="Email" onChangeText={setEmail} placeholder="you@example.com" value={email} />
        <Field autoComplete="new-password" icon="lucide:lock-keyhole" label="Password" onChangeText={setPassword} password placeholder="Create a password" value={password} />
        <Text style={styles.helper}>At least 8 characters, including a number and a symbol.</Text>
      </View>
      <Divider label="or sign up with" />
      <SocialRow />
    </AuthFrame>
  );
}

export function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const action = useAction();
  const requestCode = () => action.run(async () => {
    await authApi.forgotPassword(email.trim());
    router.push({ pathname: '/verify-email', params: { email: email.trim(), flow: 'reset' } });
  });
  return (
    <AuthFrame
      footer={
        <>
          <PrimaryButton label={'Send Code'} loading={action.busy} onPress={requestCode} />
          <Pressable accessibilityRole="link" onPress={goBackOrWelcome} style={styles.centerLink}>

            <Text style={styles.centerLinkText}>Back to Log In</Text>
          </Pressable>
          <FormFeedback error={action.error} message={action.message} />
        </>
      }
      subtitle="We'll email you a 6-digit code." title="Forgot password?">
      <Field autoComplete="email" icon="lucide:mail" keyboardType="email-address" label="Email" onChangeText={setEmail} placeholder="you@example.com" value={email} />
    </AuthFrame>
  );
}
type OtpStatus = 'idle' | 'loading' | 'error' | 'success';
const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

export function VerifyEmailScreen() {
  const params = useLocalSearchParams<{ email?: string; flow?: string; notice?: string }>();
  const email = Array.isArray(params.email) ? params.email[0] : params.email ?? '';
  const flow = Array.isArray(params.flow) ? params.flow[0] : params.flow ?? 'signup';
  const { acceptTokens } = useAuth();
  const insets = useSafeAreaInsets();
  useAuthBack();
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(false);
  const [status, setStatus] = useState<OtpStatus>('idle');
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(RESEND_SECONDS);
  const toast = useToast();

  const shake = useRef(new Animated.Value(0)).current;
  // Success sequence: tint (light green) -> dark (deep green, digits out)
  // -> merge (boxes slide together into one capsule) -> pill ("Verified").
  const tint = useRef(new Animated.Value(0)).current;
  const dark = useRef(new Animated.Value(0)).current;
  const merge = useRef(new Animated.Value(0)).current;
  const pill = useRef(new Animated.Value(0)).current;
  const [verified, setVerified] = useState(false);
  const boxLayouts = useRef<{ x: number; y: number; width: number; height: number }[]>([]);
  const [, setLayoutTick] = useState(0);

  const refocus = useRef(false);
  useEffect(() => {
    if (status !== 'idle' || !refocus.current) return;
    refocus.current = false;
    // Wait a frame so the input is editable again before focusing it.
    const id = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(id);
  }, [status]);
  const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((v) => v - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const swapHeader = (apply: () => void) => apply();

  const fail = (message: string) => {
    setStatus('error');
    swapHeader(() => setError(message));
    Animated.sequence([10, -9, 7, -5, 3, 0].map((toValue) => Animated.timing(shake, { duration: 55, toValue, useNativeDriver: true }))).start();
    // Clear the boxes one by one, right to left, then refocus the first box.
    later(() => {
      for (let i = OTP_LENGTH; i >= 0; i -= 1) later(() => setCode((c) => c.slice(0, i)), (OTP_LENGTH - i) * 45);
      later(() => { refocus.current = true; setStatus('idle'); }, OTP_LENGTH * 45 + 60);
    }, 650);
  };

  const succeed = (finish: () => void) => {
    setStatus('success');
    swapHeader(() => setVerified(true));
    const ease = Easing.inOut(Easing.cubic);
    Animated.sequence([
      Animated.timing(tint, { duration: 260, easing: ease, toValue: 1, useNativeDriver: true }),
      Animated.timing(dark, { duration: 200, easing: ease, toValue: 1, useNativeDriver: true }),
      Animated.timing(merge, { duration: 360, easing: ease, toValue: 1, useNativeDriver: true }),
      Animated.timing(pill, { duration: 260, easing: Easing.out(Easing.cubic), toValue: 1, useNativeDriver: true }),
    ]).start();
    later(finish, 1900);
  };

  const submit = async (value: string) => {
    setStatus('loading');
    inputRef.current?.blur();
    const started = Date.now();
    const settle = (fn: () => void) => later(fn, Math.max(0, 700 - (Date.now() - started)));
    if (flow === 'reset') {
      settle(() => succeed(() => router.push({ pathname: '/reset-password', params: { email, code: value } })));
      return;
    }
    try {
      const tokens = await authApi.verifyEmail({ email, code: value });
      settle(() => succeed(() => { void acceptTokens(tokens).then(() => router.replace('/dashboard')); }));
    } catch (caught) {
      const message = caught instanceof Error && caught.message && !/request failed/i.test(caught.message) ? caught.message : '';
      settle(() => fail(message ? `That code didn't work · ${message}` : "That code didn't work"));
    }
  };

  const onChange = (raw: string) => {
    if (status !== 'idle') return;
    const next = raw.replace(/\D/g, '').slice(0, OTP_LENGTH);
    setCode(next);
    if (error) swapHeader(() => setError(''));
    if (next.length === OTP_LENGTH) void submit(next);
  };

  const resend = async () => {
    if (resendIn > 0) return;
    setResendIn(RESEND_SECONDS);
    try {
      const result = await authApi.resendOtp({ email, purpose: flow === 'reset' ? 'password-reset' : 'verification' });
      toast.success(result.message);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not resend the code.');
    }
  };

  const title = verified ? (flow === 'reset' ? 'Code verified' : 'Welcome to Taskvyn') : 'Check your email';
  const activeIndex = Math.min(code.length, OTP_LENGTH - 1);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <DismissArea>
        <View style={styles.frame}>
          <View style={styles.topBar}>
            <Image contentFit="contain" source={require('@/assets/taskvyn.icon/black.svg')} style={styles.frameLogo} />
            <Text style={styles.frameBrand}>Taskvyn</Text>
          </View>

          <FadeSwap swapKey={title}>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{title}</Text>
          </FadeSwap>
          <FadeSwap swapKey={verified ? 'verified' : error ? `error:${error}` : 'idle'}>
            {verified ? (
              <FitLine text="Signed in. Opening your workspace…">{flow === 'reset' ? 'Opening password reset…' : 'Signed in. Opening your workspace…'}</FitLine>
            ) : error ? (
              <FitLine style={styles.otpErrorText} text={error}>{error}</FitLine>
            ) : (
              <FitLine text={`Enter the code we sent to ${email || 'your email'}`}>Enter the code we sent to <Text style={styles.otpEmail}>{email || 'your email'}</Text></FitLine>
            )}
          </FadeSwap>

          <View style={styles.otpStage}>
            <Animated.View
              pointerEvents={verified ? 'none' : 'auto'}
              style={[styles.otpRow, { opacity: pill.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 0, 0] }), transform: [{ translateX: shake }] }]}>
              {Array.from({ length: OTP_LENGTH }, (_, index) => (
                <Fragment key={index}>
                  {index === 3 ? <Animated.View style={[styles.otpDash, { opacity: merge.interpolate({ inputRange: [0, 0.3], outputRange: [1, 0], extrapolate: 'clamp' }) }]} /> : null}
                  <OtpBox
                    active={focused && status === 'idle' && index === activeIndex}
                    digit={code[index] ?? ''}
                    dark={dark}
                    index={index}
                    layout={boxLayouts.current[index]}
                    merge={merge}
                    tint={tint}
                    onLayout={(e) => { boxLayouts.current[index] = e.nativeEvent.layout; setLayoutTick((v) => v + 1); }}
                    status={status}
                  />
                </Fragment>
              ))}
              <FocusRing layout={boxLayouts.current[activeIndex]} visible={focused && status === 'idle'} />
              <TextInput
                ref={inputRef}
                accessibilityLabel="Verification code"
                autoComplete="one-time-code"
                autoFocus
                caretHidden
                editable={status === 'idle'}
                keyboardType="number-pad"
                maxLength={OTP_LENGTH}
                onBlur={() => setFocused(false)}
                onChangeText={onChange}
                onFocus={() => setFocused(true)}
                style={styles.otpHiddenInput}
                textContentType="oneTimeCode"
                value={code}
              />
            </Animated.View>
            {verified ? (
              <Animated.View style={[styles.verifiedPill, { opacity: pill.interpolate({ inputRange: [0, 0.3], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
                <Animated.View style={[styles.verifiedContent, { opacity: pill.interpolate({ inputRange: [0.2, 1], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ translateY: pill.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }, { scale: pill.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }]}>
                  <IconifyIcon color="#FFFFFF" name="lucide:check" size={16} />
                  <Text style={styles.verifiedText}>Verified</Text>
                </Animated.View>
              </Animated.View>
            ) : null}
          </View>

          {verified ? (
            <View style={styles.otpFooter}>
              <Text style={styles.otpFooterMuted}>Not you? </Text>
              <Pressable accessibilityRole="link" hitSlop={8} onPress={() => { timers.current.forEach(clearTimeout); router.replace('/sign-in'); }}>
                <Text style={styles.otpFooterStrong}>Switch account</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.otpFooter}>
              <Text style={styles.otpFooterStrongMuted}>Didn&apos;t get a code? </Text>
              {resendIn > 0 ? (
                <Text style={styles.otpFooterMuted}>Resend in {resendIn}s</Text>
              ) : (
                <Pressable accessibilityRole="link" hitSlop={8} onPress={resend}>
                  <Text style={styles.otpFooterStrong}>Resend</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        </DismissArea>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** One ring that glides between boxes as the active index changes. */
function FocusRing({ layout, visible }: { layout?: { x: number; y: number; width: number; height: number }; visible: boolean }) {
  const x = useRef(new Animated.Value(layout?.x ?? 0)).current;
  const show = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);

  useEffect(() => {
    if (!layout) return;
    if (!placed.current) { x.setValue(layout.x); placed.current = true; return; }
    Animated.spring(x, { damping: 22, mass: 0.7, stiffness: 300, toValue: layout.x, useNativeDriver: true }).start();
  }, [layout, x]);

  useEffect(() => {
    Animated.timing(show, { duration: 180, toValue: visible ? 1 : 0, useNativeDriver: true }).start();
  }, [show, visible]);

  if (!layout) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.focusHalo, {
        height: layout.height + 8, left: -4, top: layout.y - 4, width: layout.width + 8,
        opacity: show, transform: [{ translateX: x }, { scale: show.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }],
      }]}>
      <View style={styles.focusRing} />
    </Animated.View>
  );
}

/** Cross-fades content (with a slight rise) whenever swapKey changes. */
function FadeSwap({ children, swapKey }: { children: ReactNode; swapKey: string }) {
  // Keep showing the previous content while it fades out, then reveal the new one.
  const [shownKey, setShownKey] = useState(swapKey);
  const previous = useRef(children);
  const anim = useRef(new Animated.Value(1)).current;
  if (swapKey === shownKey) previous.current = children;
  useEffect(() => {
    if (swapKey === shownKey) return;
    Animated.timing(anim, { duration: 140, easing: Easing.in(Easing.quad), toValue: 0, useNativeDriver: true }).start(() => {
      setShownKey(swapKey);
      Animated.timing(anim, { duration: 260, easing: Easing.out(Easing.cubic), toValue: 1, useNativeDriver: true }).start();
    });
  }, [anim, shownKey, swapKey]);
  const node = swapKey === shownKey ? children : previous.current;
  return (
    <Animated.View style={{ opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) }, { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) }] }}>
      {node}
    </Animated.View>
  );
}

/** Single-line subtitle that scales its font down to stay fully visible. */
function FitLine({ children, style, text }: { children: ReactNode; style?: object; text: string }) {
  const { width } = useWindowDimensions();
  const available = Math.min(width, 480) - 48;
  // Rough average glyph width of 0.5em; native also uses adjustsFontSizeToFit.
  const fontSize = Math.max(11, Math.min(15.5, available / (text.length * 0.5)));
  return (
    <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={1} style={[styles.subtitle, style, { fontSize }]}>
      {children}
    </Text>
  );
}

const OTP_COLORS = {
  idle: { bg: '#F2F1EF', fg: INK },
  loading: { bg: '#F2F1EF', fg: INK },
  error: { bg: '#FCE9E7', fg: '#D93D42' },
  success: { bg: '#E2F1E7', fg: '#1E7A4C' },
} as const;

const PILL_WIDTH = 136;
const PILL_HEIGHT = 50;
const BOX_HEIGHT = 58;
const MERGED_BOX_WIDTH = 32;

type BoxLayout = { x: number; y: number; width: number; height: number };
type OtpBoxProps = {
  active: boolean; dark: Animated.Value; digit: string; index: number; layout?: BoxLayout;
  merge: Animated.Value; onLayout: (e: LayoutChangeEvent) => void; status: OtpStatus; tint: Animated.Value;
};

function OtpBox({ active, dark, digit, index, layout, merge, onLayout, status, tint }: OtpBoxProps) {
  const pop = useRef(new Animated.Value(digit ? 1 : 0)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const caret = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!digit) { pop.setValue(0); return; }
    pop.setValue(0);
    Animated.timing(pop, { duration: 220, easing: Easing.out(Easing.cubic), toValue: 1, useNativeDriver: true }).start();
  }, [digit, pop]);

  useEffect(() => {
    if (status !== 'loading') { pulse.stopAnimation(); pulse.setValue(1); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(index * 90),
      Animated.timing(pulse, { duration: 320, toValue: 0.35, useNativeDriver: true }),
      Animated.timing(pulse, { duration: 320, toValue: 1, useNativeDriver: true }),
      Animated.delay((OTP_LENGTH - index) * 90),
    ]));
    loop.start();
    return () => loop.stop();
  }, [index, pulse, status]);

  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(caret, { duration: 0, toValue: 1, useNativeDriver: true }),
      Animated.delay(520),
      Animated.timing(caret, { duration: 0, toValue: 0, useNativeDriver: true }),
      Animated.delay(420),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, caret]);

  const colors = OTP_COLORS[status];
  // Where this box lands inside the capsule: evenly spread, overlapping.
  const width = layout?.width ?? 56;
  const center = (layout?.x ?? 0) + width / 2;
  const target = MERGED_BOX_WIDTH / 2 + index * ((PILL_WIDTH - MERGED_BOX_WIDTH) / (OTP_LENGTH - 1));
  const merging = status === 'success';
  return (
    <Animated.View
      onLayout={onLayout}
      style={[styles.otpBox, { backgroundColor: merging ? OTP_COLORS.idle.bg : colors.bg }, merging && {
        transform: [
          { translateX: merge.interpolate({ inputRange: [0, 1], outputRange: [0, target - center] }) },
          { scaleX: merge.interpolate({ inputRange: [0, 1], outputRange: [1, MERGED_BOX_WIDTH / width] }) },
          { scaleY: merge.interpolate({ inputRange: [0, 1], outputRange: [1, PILL_HEIGHT / BOX_HEIGHT] }) },
        ],
      }]}>
      {merging ? (
        <>
          <Animated.View pointerEvents="none" style={[styles.otpLayer, { backgroundColor: OTP_COLORS.success.bg, opacity: tint }]} />
          <Animated.View pointerEvents="none" style={[styles.otpLayer, { backgroundColor: '#1E8055', opacity: dark }]} />
        </>
      ) : null}
      {digit ? (
        <Animated.Text style={[styles.otpDigit, {
          color: merging ? OTP_COLORS.success.fg : colors.fg,
          opacity: merging ? dark.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) : Animated.multiply(pulse, pop),
          transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
        }]}>{digit}</Animated.Text>
      ) : active ? (
        <Animated.View style={[styles.otpCaret, { opacity: caret }]} />
      ) : null}
    </Animated.View>
  );
}

export function ResetPasswordScreen() {
  const params = useLocalSearchParams<{ email?: string; code?: string }>();
  const email = Array.isArray(params.email) ? params.email[0] : params.email ?? '';
  const code = Array.isArray(params.code) ? params.code[0] : params.code ?? '';
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const action = useAction();
  const reset = () => action.run(async () => {
    if (password !== confirmation) throw new Error('Passwords do not match.');
    await authApi.resetPassword({ email, code, password });
    router.replace('/sign-in');
  });
  return (
    <AuthFrame
      footer={<><PrimaryButton label={'Reset Password'} loading={action.busy} onPress={reset} /><FormFeedback error={action.error} message={action.message} /></>}
      subtitle="Choose a password you haven't used before." title="Set a new password">
      <View style={styles.form}>
        <Field autoComplete="new-password" icon="lucide:lock-keyhole" label="New password" onChangeText={setPassword} password placeholder="Enter new password" value={password} />
        <Field autoComplete="new-password" icon="lucide:shield-check" label="Confirm password" onChangeText={setConfirmation} password placeholder="Re-enter new password" value={confirmation} />
        <Text style={styles.helper}>At least 8 characters, including a number and a symbol.</Text>
      </View>
    </AuthFrame>
  );
}

const t = { color: INK, fontFamily: Fonts.sans } as const;
const styles = StyleSheet.create({
  screen: { backgroundColor: '#FFFFFF', flex: 1 },
  scroll: { flexGrow: 1 },
  desktopLayout: { alignItems: 'center', alignSelf: 'center', flexGrow: 1, flexDirection: 'row', justifyContent: 'space-between', maxWidth: 1240, paddingHorizontal: '6%', width: '100%' },
  mobileLayout: { alignSelf: 'center', flexGrow: 1, maxWidth: 480, paddingHorizontal: 24, width: '100%' },
  mobileShowcase: { flexGrow: 1, paddingBottom: 12 },
  showcase: { alignItems: 'center', width: '51%', paddingVertical: 36 },
  heroSlot: { width: '100%', flexGrow: 1, justifyContent: 'center', marginVertical: 10 },
  showcaseTitle: { ...t, fontSize: 42, fontWeight: '700', letterSpacing: -1.8, lineHeight: 47, textAlign: 'center' },
  loginPanel: { width: '42%', maxWidth: 396 },
  methodsBrandRow: { alignItems: 'center', alignSelf: 'center', flexDirection: 'row', gap: 9, height: 44 },
  methodsLogo: { height: 29, width: 29 },
  methodsBrand: { ...t, fontSize: 25, fontWeight: '800', letterSpacing: -1 },
  methodsTitle: { ...t, fontSize: 32, fontWeight: '700', letterSpacing: -1.1, lineHeight: 38, textAlign: 'center' },
  compactTitle: { fontSize: 29, lineHeight: 34 },
  methodsSubtitle: { ...t, color: '#63666E', fontSize: 15, lineHeight: 22, marginBottom: 26, marginTop: 6, textAlign: 'center' },
  buttonBusy: { opacity: 0.9 },
  formButton: { backgroundColor: '#17181C', height: 54 },
  emailButton: { backgroundColor: '#17181C', gap: 10, height: 54, marginTop: 0 },
  footer: { marginTop: 'auto', paddingTop: 28 },
  frame: { alignSelf: 'center', flex: 1, maxWidth: 480, paddingHorizontal: 24, width: '100%' },
  topBar: { alignItems: 'center', flexDirection: 'row', gap: 8, height: 56, marginBottom: 40 },
  frameLogo: { height: 22, width: 22 },
  frameBrand: { ...t, fontSize: 18, fontWeight: '800', letterSpacing: -0.7 },
  title: { ...t, fontSize: 25, fontWeight: '600', letterSpacing: -0.6, lineHeight: 31 },
  subtitle: { ...t, color: MUTED, fontSize: 15.5, letterSpacing: -0.1, lineHeight: 22, marginTop: 6 },
  content: { marginTop: 32 },
  form: { gap: 18 },
  fieldWrap: { gap: 8 },
  fieldLabel: { ...t, color: '#3A3A3C', fontSize: 13.5, fontWeight: '500', letterSpacing: -0.1, marginLeft: 2 },
  field: { alignItems: 'center', borderCurve: 'continuous', borderRadius: 14, borderWidth: 1.5, flexDirection: 'row', gap: 10, height: 52, paddingHorizontal: 16 } as object,
  eyeButton: { alignItems: 'center', height: 32, justifyContent: 'center', marginRight: -6, width: 32 },
  dismissArea: { cursor: 'auto', flexGrow: 1 } as object,
  input: { ...t, flex: 1, fontSize: 15.5, height: '100%', letterSpacing: -0.1, outlineStyle: 'none' } as object,
  forgotLink: { alignSelf: 'flex-end', marginTop: -4 },
  forgotText: { ...t, fontSize: 13, fontWeight: '600' },
  primaryButton: { alignItems: 'center', backgroundColor: '#25262B', borderRadius: 999, flexDirection: 'row', gap: 6, height: 52, justifyContent: 'center', marginTop: 6 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  primaryButtonText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.2 },
  outlineButton: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 999, flexDirection: 'row', gap: 8, height: 50, justifyContent: 'center' },
  outlinePressed: { backgroundColor: '#ECECEE', transform: [{ scale: 0.985 }] },
  outlineDisabled: { opacity: 0.55 },
  outlineIconOnly: { alignItems: 'center', justifyContent: 'center' },
  googleControl: { gap: 2 },
  outlineIcon: { position: 'relative' },
  outlineIconCentered: { position: 'relative' },
  outlineLabel: { ...t, fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  divider: { alignItems: 'center', flexDirection: 'row', gap: 12, marginVertical: 16 },
  dividerLine: { backgroundColor: '#EDEDEF', flex: 1, height: 1 },
  dividerText: { ...t, color: '#A0A0A0', fontSize: 12.5 },
  socialRow: { flexDirection: 'row', gap: 10 },
  socialButton: { alignItems: 'center', backgroundColor: SURFACE, borderRadius: 999, flex: 1, height: 50, justifyContent: 'center' },
  switchRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 20 },
  switchMuted: { ...t, color: MUTED, fontSize: 13.5 },
  switchLink: { ...t, fontSize: 13.5, fontWeight: '700' },
  helper: { ...t, color: MUTED, fontSize: 12, lineHeight: 16, marginLeft: 4, marginTop: -6 },
  centerLink: { alignItems: 'center', alignSelf: 'center', flexDirection: 'row', gap: 6, marginTop: 20 },
  centerLinkText: { ...t, fontSize: 13.5, fontWeight: '600' },
  otpStage: { justifyContent: 'center', marginTop: 32, minHeight: 58 },
  otpRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  otpBox: { alignItems: 'center', borderCurve: 'continuous', borderRadius: 14, flex: 1, height: BOX_HEIGHT, justifyContent: 'center', maxWidth: 56 } as object,
  focusHalo: { backgroundColor: 'rgba(17,17,17,0.06)', borderCurve: 'continuous', borderRadius: 18, padding: 4, position: 'absolute' } as object,
  focusRing: { borderColor: INK, borderCurve: 'continuous', borderRadius: 14, borderWidth: 2, flex: 1 } as object,
  otpDigit: { color: INK, fontFamily: Fonts.sans, fontSize: 24, fontWeight: '500', letterSpacing: -0.4 },
  otpCaret: { backgroundColor: INK, borderRadius: 1, height: 24, width: 2 },
  otpDash: { backgroundColor: '#C9C9CF', borderRadius: 1, height: 2, marginHorizontal: 2, width: 8 },
  otpHiddenInput: { ...StyleSheet.absoluteFill, color: 'transparent', opacity: 0.01, outlineStyle: 'none' } as object,
  otpErrorText: { color: '#D93D42' },
  otpEmail: { color: INK, fontWeight: '500' },
  verifiedPill: { alignItems: 'center', backgroundColor: '#1E8055', borderRadius: 999, height: PILL_HEIGHT, justifyContent: 'center', left: 0, position: 'absolute', top: (BOX_HEIGHT - PILL_HEIGHT) / 2, width: PILL_WIDTH },
  verifiedContent: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  otpLayer: { ...StyleSheet.absoluteFill, borderCurve: 'continuous', borderRadius: 14 } as object,
  verifiedText: { color: '#FFFFFF', fontFamily: Fonts.sans, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.2 },
  otpFooter: { flexDirection: 'row', marginTop: 28 },
  otpFooterMuted: { ...t, color: '#A0A0A0', fontSize: 14 },
  otpFooterStrongMuted: { ...t, color: '#63666E', fontSize: 14 },
  otpFooterStrong: { ...t, fontSize: 14, fontWeight: '600' },
  otpNotice: { ...t, color: '#1F8A5B', fontSize: 13, lineHeight: 18, marginTop: 10 },
});
