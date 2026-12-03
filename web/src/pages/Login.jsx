// Screen 4 · Log in or sign up, only when needed (asking a worker to come, or My jobs).
//
// First the person picks one of two big doors: "Log in" or "Sign up".
//   Log in:      username -> PIN   (forgot the username? the email works too)
//   Sign up:     email + mobile number -> 4-number code from the email -> name -> username -> PIN (twice)
//   Forgot PIN:  code sent to the account's email -> new PIN (twice)
// If they pick the wrong door (signing up with an email or number that already has an
// account, or logging in with a username nobody has), the app says so and offers the right one.
// The number isn't checked with a code at sign-up (workers call it); changing it later in
// settings sends an SMS or WhatsApp code to the new number (see Me.jsx).
//
// When it's done we go back to `returnTo`, the page the person was trying to reach.
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CaretLeft, LockKey, EnvelopeSimple, UserCircle, Password, Lock, At, CheckCircle, XCircle,
  ArrowRight, ArrowClockwise, Flask, Key, UserPlus, Info, CaretRight, Envelope, ChatCircleDots, WhatsappLogo, ChatText,
} from '@phosphor-icons/react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useLang } from '../i18n.jsx';
import { useArea, safeReturnTo } from '../prefs.js';
import { Ico, Say, Keypad, PinBoxes, ErrorBox } from '../ui/kit.jsx';

const PIN_LENGTH = 4;
const CODE_LENGTH = 4;

// Same rules as the API: 3 to 20 small letters, numbers, . or _, starting with a letter.
const USERNAME = /^[a-z][a-z0-9._]{2,19}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cleanUsername = (s) => s.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9._]/g, '').slice(0, 20);
// A first suggestion from their name: "Sana Qureshi" -> "sana_qureshi"
const suggestFrom = (name) => cleanUsername(name.trim()).replace(/^[^a-z]+/, '');

export default function Login() {
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'), '/jobs');
  const forName = params.get('for');
  const navigate = useNavigate();
  const auth = useAuth();
  const L = useLang();
  const { t, lang } = L;
  const [area] = useArea();

  // start | who (username) | email | pin | code | name | username | newpin | confirmpin
  const [step, setStep] = useState('start');
  const [intent, setIntent] = useState(null); // the door they picked: 'login' | 'signup'
  const [mismatch, setMismatch] = useState(null); // 'hasAccount' | 'hasNumber' | 'noAccount' (picked the wrong door) | 'wrongApp' (a worker's number)
  const [mode, setMode] = useState('signup'); // signup | reset (which code we ask for)
  const [who, setWho] = useState('');         // what they typed to log in: username (or email)
  const [email, setEmail] = useState('');
  const [rest, setRest] = useState('');       // the mobile number after the leading 0, e.g. "3001234567"
  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);     // { challengeId, recipient, demoCode? }
  const [resendAt, setResendAt] = useState(0);
  const [ticket, setTicket] = useState(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const whoOk = who.trim().length >= 3;
  const emailOk = EMAIL.test(email.trim());
  const phoneOk = /^3\d{9}$/.test(rest);
  const phone = `0${rest}`;

  const fail = (err) => {
    setError(err);
    setShake(true);
    setTimeout(() => setShake(false), 450);
  };

  // Run an API step: shows a spinner state and catches errors in one place.
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const finished = (user) => navigate(user.role === 'admin' ? '/admin' : returnTo, { replace: true });

  // ---- step actions ----
  const choose = (door) => { setIntent(door); setMismatch(null); setError(null); setStep(door === 'login' ? 'who' : 'email'); };

  // Log in: is there an account with this username?
  const submitWho = () => run(async () => {
    let registered;
    try {
      ({ registered } = await api('/auth/check', { method: 'POST', body: { username: who.trim(), app: 'customer' } }));
    } catch (err) {
      if (err.code === 'wrong_app') { setMismatch('wrongApp'); return; } // a worker's number: point them to their app
      throw err;
    }
    if (registered) { setPin(''); setStep('pin'); } else setMismatch('noAccount');
  });

  const submitPin = (value) => run(async () => {
    try {
      finished(await auth.loginWithPin(who.trim(), value));
    } catch (err) {
      setPin('');
      throw err;
    }
  });

  // Sign up (email) or forgot PIN (the account's own email): send a code.
  const requestCode = (purpose = mode) => run(async () => {
    try {
      const body = purpose === 'reset'
        ? { username: who.trim(), channel: 'email', purpose, app: 'customer' }
        : { email: email.trim(), phone, channel: 'email', purpose, app: 'customer' };
      const res = await api('/auth/otp/request', { method: 'POST', body });
      setSent(res);
      setResendAt(Date.now() + res.resendSeconds * 1000);
      setCode('');
      setStep('code');
    } catch (err) {
      if (err.code === 'email_taken') { setMismatch('hasAccount'); return; } // wrong door: offer log in
      if (err.code === 'already_registered') { setMismatch('hasNumber'); return; }
      if (err.code === 'wrong_app') { setMismatch('wrongApp'); return; } // a worker's number
      throw err;
    }
  });

  const submitCode = (value) => run(async () => {
    try {
      const res = await api('/auth/otp/verify', { method: 'POST', body: { challengeId: sent.challengeId, purpose: mode, code: value } });
      setTicket(res.ticket);
      setPin('');
      setStep(mode === 'signup' ? 'name' : 'newpin');
    } catch (err) {
      setCode('');
      throw err;
    }
  });

  const submitNewPin = (value) => {
    setFirstPin(value);
    setPin('');
    setStep('confirmpin');
  };

  const submitConfirmPin = (value) => {
    if (value !== firstPin) {
      setPin('');
      setFirstPin('');
      setStep('newpin');
      fail({ message: t('pinMismatch') });
      return;
    }
    run(async () => {
      try {
        const user = mode === 'signup'
          ? await auth.register({ ticket, name: name.trim(), username, pin: value, area, language: lang })
          : await auth.resetPin({ ticket, pin: value });
        finished(user);
      } catch (err) {
        setPin('');
        if (err.code === 'otp_expired' || err.code === 'already_registered') setStep(mode === 'signup' ? 'email' : 'pin'); // took too long: get a fresh code
        else if (err.code === 'username_taken') setStep('username'); // someone just took it
        else setStep('newpin');
        throw err;
      }
    });
  };

  // Keypads submit by themselves once all 4 numbers are in.
  const onPinKeys = (value) => {
    setPin(value);
    setError(null);
    if (value.length !== PIN_LENGTH) return;
    if (step === 'pin') submitPin(value);
    if (step === 'newpin') submitNewPin(value);
    if (step === 'confirmpin') submitConfirmPin(value);
  };
  const onCodeKeys = (value) => {
    setCode(value);
    setError(null);
    if (value.length === CODE_LENGTH) submitCode(value);
  };

  const startReset = () => { setMode('reset'); requestCode('reset'); };
  const goLoginInstead = () => {
    setWho(mismatch === 'hasNumber' ? phone : email.trim()); // the number or email works in place of the username
    setIntent('login'); setMismatch(null); setMode('signup'); setPin(''); setStep('pin');
  };
  const goSignupInstead = () => {
    setIntent('signup'); setMismatch(null); setMode('signup');
    if (EMAIL.test(who.trim())) setEmail(who.trim());
    setStep('email');
  };

  // Where the round back button goes from each step.
  const backFrom = {
    start: () => navigate(-1),
    who: () => { setMismatch(null); setStep('start'); },
    email: () => { setMismatch(null); setStep('start'); },
    pin: () => setStep('who'),
    code: () => setStep(mode === 'reset' ? 'pin' : 'email'),
    name: () => setStep('email'),
    username: () => setStep('name'),
    newpin: () => setStep(mode === 'signup' ? 'username' : 'pin'),
    confirmpin: () => { setPin(''); setStep('newpin'); },
  };
  const goBack = () => { setError(null); setPin(''); setCode(''); backFrom[step](); };

  const errorLine = error && (error.code ? errorText(error, L) : error.message);

  // "Step 1 of 4" on the sign-up screens (email + code = 1, name = 2, username = 3, PIN = 4).
  const signupStep = mode === 'signup' && intent === 'signup'
    ? { email: 1, code: 1, name: 2, username: 3, newpin: 4, confirmpin: 4 }[step]
    : null;

  return (
    <>
      <header className="topbar" style={{ borderBottom: 0 }}>
        <button type="button" className="back-btn" onClick={goBack} aria-label={t('back')}>
          <CaretLeft size={26} weight="bold" />
        </button>
        {signupStep && <span className="tag soft" style={{ marginLeft: 'auto' }}>{t('stepOf', { n: signupStep })}</span>}
      </header>

      <main className="page" style={{ paddingTop: 4 }}>
        {step === 'start' && (
          <>
            <Head icon={UserCircle}
              title={forName ? <Say k="loginFor" vars={{ name: forName }} /> : <Say k="loginJobs" />}
              sub={t('startNote')} />
            <div className="stack">
              <button type="button" className="door moves" onClick={() => choose('login')}>
                <Ico icon={Key} tone="leaf" size={32} box={60} motion="wiggle" />
                <span className="door-text">
                  <Say k="startLogin" className="door-title" />
                  <span className="door-hint">{t('startLoginHint')}</span>
                </span>
                <CaretRight size={26} weight="bold" />
              </button>
              <button type="button" className="door moves" onClick={() => choose('signup')}>
                <Ico icon={UserPlus} tone="saffron" size={32} box={60} motion="wiggle" />
                <span className="door-text">
                  <Say k="startSignup" className="door-title" />
                  <span className="door-hint">{t('startSignupHint')}</span>
                </span>
                <CaretRight size={26} weight="bold" />
              </button>
            </div>
            <div className="box leaf note">
              <Ico icon={Lock} tone="leaf" size={22} />
              <span>{t('privacyNote')}</span>
            </div>
          </>
        )}

        {step === 'who' && (
          <>
            <Head icon={Key} title={<Say k="loginTitle" />} sub={t('loginNote')} />
            <form onSubmit={(e) => { e.preventDefault(); if (whoOk && !busy) submitWho(); }} className="stack">
              <label className="field">
                <span className="field-label"><span>{t('usernameLabel')}</span><span className="ur" dir="rtl">{L.u('usernameLabel')}</span></span>
                <span className="phone-row">
                  <span className="prefix" aria-hidden="true"><At size={26} weight="bold" /></span>
                  <input
                    className="input"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="sana_khan"
                    value={who}
                    maxLength={254}
                    onChange={(e) => { setMismatch(null); setWho(e.target.value.replace(/\s/g, '')); }}
                    autoFocus
                  />
                </span>
                <span className="muted small" style={{ display: 'block', marginTop: 6 }}>{t('forgotUsernameHint')}</span>
              </label>
              <ErrorBox>{errorLine}</ErrorBox>
              {!mismatch && (
                <button className="btn" type="submit" disabled={!whoOk || busy}>
                  <Say k="continue" /> <ArrowRight size={24} weight="bold" />
                </button>
              )}
            </form>
            {mismatch && (
              <Mismatch kind={mismatch} onLogin={goLoginInstead} onSignup={goSignupInstead}
                onOther={() => { setMismatch(null); setWho(''); }} />
            )}
          </>
        )}

        {step === 'email' && (
          <>
            <Head icon={EnvelopeSimple} title={<Say k="signupTitle" />} sub={t('emailNote')} />
            <form onSubmit={(e) => { e.preventDefault(); if (emailOk && phoneOk && !busy) { setMode('signup'); requestCode('signup'); } }} className="stack">
              <label className="field">
                <span className="field-label"><span>{t('emailLabel')}</span><span className="ur" dir="rtl">{L.u('emailLabel')}</span></span>
                <input
                  className="input"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="name@gmail.com"
                  value={email}
                  maxLength={254}
                  onChange={(e) => { setMismatch(null); setEmail(e.target.value.replace(/\s/g, '')); }}
                  autoFocus
                />
              </label>
              <label className="field">
                <span className="field-label"><span>{t('mobileNumber')}</span><span className="ur" dir="rtl">{L.u('mobileNumber')}</span></span>
                <span className="phone-row">
                  <span className="prefix">0</span>
                  <input
                    className="input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="300 1234567"
                    value={rest.replace(/^(\d{3})(\d)/, '$1 $2')}
                    onChange={(e) => { setMismatch(null); setRest(e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10)); }}
                  />
                </span>
                <span className="muted small" style={{ display: 'block', marginTop: 6 }}>{t('numberWhy')}</span>
              </label>
              <ErrorBox>{errorLine}</ErrorBox>
              {!mismatch && (
                <button className="btn" type="submit" disabled={!emailOk || !phoneOk || busy}>
                  <Envelope size={24} weight="duotone" /><Say k="sendEmailCode" />
                </button>
              )}
            </form>
            {mismatch && (
              <Mismatch kind={mismatch} onLogin={goLoginInstead} onSignup={goSignupInstead}
                onOther={() => { setMismatch(null); if (mismatch === 'hasAccount') setEmail(''); else setRest(''); }} />
            )}
          </>
        )}

        {step === 'pin' && (
          <>
            <Head icon={LockKey} title={<Say k="enterPin" />} sub={<>{t('welcomeBack')} <b>{who.trim().toLowerCase()}</b></>} />
            <PinBoxes value={pin} masked shake={shake} />
            <ErrorBox>{errorLine}</ErrorBox>
            <Keypad value={pin} onChange={onPinKeys} disabled={busy} />
            <div className="row spread" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="link-btn" disabled={busy} onClick={startReset}><Say k="forgotPin" /></button>
              <button type="button" className="link-btn" onClick={() => { setPin(''); setError(null); setStep('who'); }}>{t('changeUsername')}</button>
            </div>
          </>
        )}

        {step === 'code' && sent && (
          <>
            <Head icon={EnvelopeSimple}
              title={<Say k="enterCode" />}
              sub={<>{t(mode === 'reset' ? 'codeSentReset' : 'codeSentEmail')} <b>{sent.recipient}</b>. {t('checkSpam')}</>} />
            {sent.demoCode && (
              <div className="demo-ribbon">
                <Ico icon={Flask} tone="saffron" size={24} />
                <span>{t('demoCode')} <b>{sent.demoCode}</b></span>
              </div>
            )}
            <PinBoxes value={code} length={CODE_LENGTH} shake={shake} />
            <ErrorBox>{errorLine}</ErrorBox>
            <Keypad value={code} onChange={onCodeKeys} length={CODE_LENGTH} disabled={busy} />
            <div className="row spread" style={{ flexWrap: 'wrap' }}>
              <ResendButton resendAt={resendAt} onResend={() => requestCode()} />
              {mode === 'signup' && (
                <button type="button" className="link-btn" onClick={() => { setError(null); setStep('email'); }}>{t('changeEmail')}</button>
              )}
            </div>
          </>
        )}

        {step === 'name' && (
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            if (!username) setUsername(suggestFrom(name));
            setStep('username');
          }}>
            <Head icon={UserCircle} title={<Say k="yourName" />} sub={t('nameNote')} />
            <input className="input" value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} autoComplete="name" autoFocus />
            <button className="btn" type="submit" disabled={!name.trim()}>
              <Say k="continue" /> <ArrowRight size={24} weight="bold" />
            </button>
          </form>
        )}

        {step === 'username' && (
          <UsernameStep value={username} onChange={setUsername} error={errorLine}
            onNext={() => { setError(null); setPin(''); setStep('newpin'); }} />
        )}

        {(step === 'newpin' || step === 'confirmpin') && (
          <>
            <Head icon={Password}
              title={<Say k={step === 'confirmpin' ? 'repeatPin' : mode === 'reset' ? 'newPin' : 'makePin'} />}
              sub={t('makePinNote')} />
            <PinBoxes value={pin} masked shake={shake} />
            <ErrorBox>{errorLine}</ErrorBox>
            <Keypad value={pin} onChange={onPinKeys} disabled={busy} />
          </>
        )}
      </main>
    </>
  );
}

export function Head({ icon, title, sub }) {
  return (
    <div className="stack">
      <Ico icon={icon} tone="henna" size={34} box={64} className="pop-in" />
      <h1 className="title">{title}</h1>
      {sub && <p style={{ fontWeight: 600, color: 'var(--ink-2)' }}>{sub}</p>}
    </div>
  );
}

// "This email already has an account" / "No account with this username" / "This is a worker number":
// says what happened and offers the right door.
function Mismatch({ kind, onLogin, onSignup, onOther }) {
  const { t } = useLang();
  const [title, hint] = {
    hasAccount: ['hasAccount', 'hasAccountHint'],
    hasNumber: ['hasNumber', 'hasAccountHint'],
    noAccount: ['noAccount', 'noAccountHint'],
    wrongApp: ['wrongAppTitle', 'wrongAppHint'],
  }[kind];
  return (
    <div className="card stack pop-in" role="alert">
      <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
        <Ico icon={Info} tone={kind === 'wrongApp' ? 'chilli' : 'saffron'} size={24} />
        <div>
          <Say k={title} className="door-title" />
          <div className="muted" style={{ fontWeight: 600 }}>{t(hint)}</div>
        </div>
      </div>
      {(kind === 'hasAccount' || kind === 'hasNumber') && <button type="button" className="btn" onClick={onLogin}><Key size={24} weight="duotone" /><Say k="loginInstead" /></button>}
      {kind === 'noAccount' && <button type="button" className="btn btn--saffron" onClick={onSignup}><UserPlus size={24} weight="duotone" /><Say k="signupInstead" /></button>}
      <button type="button" className="link-btn" style={{ alignSelf: 'center' }} onClick={onOther}>{t('orTryAgain')}</button>
    </div>
  );
}

// Pick a username: shows straight away whether it is free (asks the API after a short pause).
function UsernameStep({ value, onChange, onNext, error }) {
  const L = useLang();
  const { t } = L;
  const [state, setState] = useState(null); // null | 'checking' | 'free' | 'taken' | 'bad'
  const valid = USERNAME.test(value);

  useEffect(() => {
    if (!value) { setState(null); return undefined; }
    if (!valid) { setState('bad'); return undefined; }
    setState('checking');
    let alive = true;
    const timer = setTimeout(() => {
      api('/auth/username/free', { method: 'POST', body: { username: value } })
        .then((r) => alive && setState(r.free ? 'free' : 'taken'))
        .catch(() => alive && setState(null)); // can't check now: the API checks again at the end
    }, 400);
    return () => { alive = false; clearTimeout(timer); };
  }, [value, valid]);

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid && state !== 'taken' && state !== 'checking') onNext(); }}>
      <Head icon={At} title={<Say k="pickUsername" />} sub={t('usernameNote')} />
      <label className="field">
        <span className="field-label"><span>{t('usernameLabel')}</span><span className="ur" dir="rtl">{L.u('usernameLabel')}</span></span>
        <span className="phone-row">
          <span className="prefix" aria-hidden="true"><At size={26} weight="bold" /></span>
          <input
            className="input"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={value}
            onChange={(e) => onChange(cleanUsername(e.target.value))}
            autoFocus
          />
        </span>
      </label>
      <div aria-live="polite" style={{ minHeight: 28 }}>
        {state === 'free' && <span className="row" style={{ gap: 6, color: 'var(--leaf-deep)', fontWeight: 800 }}><CheckCircle size={22} weight="fill" />{t('usernameFree')}</span>}
        {state === 'taken' && <span className="row" style={{ gap: 6, color: 'var(--chilli-deep)', fontWeight: 800 }}><XCircle size={22} weight="fill" />{t('usernameTaken')}</span>}
        {state === 'bad' && <span className="muted" style={{ fontWeight: 700 }}>{t('usernameRules')}</span>}
      </div>
      <ErrorBox>{error}</ErrorBox>
      <button className="btn" type="submit" disabled={!valid || state === 'taken' || state === 'checking'}>
        <Say k="continue" /> <ArrowRight size={24} weight="bold" />
      </button>
    </form>
  );
}

// "Where should we send your code?" asked in English AND Roman Urdu (and Urdu),
// whichever language is chosen, because this is where people get stuck.
// Used when changing the mobile number in settings (the code goes to the new number).
export function ChannelStep({ mode, busy, chosen, onPick, error }) {
  const { all, t } = useLang();
  const [en, roman, ur] = all('channelQ');
  return (
    <>
      <div className="stack">
        <Ico icon={ChatCircleDots} tone="henna" size={34} box={64} className="pop-in" />
        <h1 className="title">
          {en}
          <span style={{ display: 'block', fontSize: 22, color: 'var(--ink-2)', marginTop: 2 }}>{roman}</span>
          <span className="ur" dir="rtl" lang="ur">{ur}</span>
        </h1>
        <p style={{ fontWeight: 600, color: 'var(--ink-2)' }}>{t(mode === 'reset' ? 'resetNote' : 'channelNote')}</p>
      </div>
      <div className="choice-grid">
        <button type="button" className="choice moves" disabled={busy} aria-pressed={busy && chosen === 'whatsapp'} onClick={() => onPick('whatsapp')}>
          <span className="ico mo-ring" style={{ '--s': '64px', background: 'var(--wa)', borderRadius: '50%' }} aria-hidden="true">
            <WhatsappLogo size={38} weight="fill" color="#fff" />
          </span>
          <Say k="viaWhatsapp" className="center" />
          <span className="hint">{t('viaWhatsappHint')}</span>
        </button>
        <button type="button" className="choice moves" disabled={busy} aria-pressed={busy && chosen === 'sms'} onClick={() => onPick('sms')}>
          <Ico icon={ChatText} tone="saffron" size={38} box={64} motion="wiggle" />
          <Say k="viaSms" className="center" />
          <span className="hint">{t('viaSmsHint')}</span>
        </button>
      </div>
      <ErrorBox>{error}</ErrorBox>
    </>
  );
}

// "Send again" waits 30 seconds (the API refuses sooner), showing the countdown.
function ResendButton({ resendAt, onResend }) {
  const { t } = useLang();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.ceil((resendAt - now) / 1000);
  return (
    <button type="button" className="link-btn" disabled={left > 0} onClick={onResend} style={left > 0 ? { color: 'var(--ink-3)', textDecoration: 'none' } : undefined}>
      <ArrowClockwise size={20} weight="bold" />
      {left > 0 ? t('sendAgainIn', { n: `0:${String(left).padStart(2, '0')}` }) : t('sendAgain')}
    </button>
  );
}
