import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { signIn, confirmSignIn, signUp, confirmSignUp, resendSignUpCode, fetchAuthSession, signOut, resetPassword, confirmResetPassword } from 'aws-amplify/auth';
import '../publicAuth';
import { normalizeBuyerPhone } from './buyerPhone';

export interface BuyerIdentity { id: string; name: string; email: string }
export async function currentBuyer(): Promise<BuyerIdentity | null> {
  try {
    const session = await fetchAuthSession();
    const claims = session.tokens?.idToken?.payload;
    if (!claims?.sub || !claims.email || !(claims.email_verified === true || String(claims.email_verified) === 'true')) return null;
    return { id: String(claims.sub), name: String(claims.name || ''), email: String(claims.email) };
  } catch { return null; }
}
export function BuyerAccount({ buyer, onChange }: { buyer: BuyerIdentity | null; onChange: (buyer: BuyerIdentity | null) => void }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'verify' | 'challenge' | 'new-password' | 'reset' | 'reset-confirm'>('login');
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [name, setName] = useState(''), [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const phoneHintId = useId();
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { void currentBuyer().then(onChange); }, [onChange]);
  const complete = async () => {
    const identity = await currentBuyer();
    if (!identity) throw new Error('Verifique seu e-mail para continuar com a compra.');
    onChange(identity); setPassword(''); setCode(''); setPhone('');
  };
  const afterLogin = async (result: Awaited<ReturnType<typeof signIn>>) => {
    if (result.isSignedIn) return complete();
    const step = result.nextStep.signInStep;
    if (step === 'CONFIRM_SIGN_UP') { setMode('verify'); setNotice('Confirme o código enviado ao seu e-mail.'); return; }
    if (step === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') { setMode('new-password'); setPassword(''); return; }
    if (['CONFIRM_SIGN_IN_WITH_EMAIL_CODE', 'CONFIRM_SIGN_IN_WITH_SMS_CODE', 'CONFIRM_SIGN_IN_WITH_TOTP_CODE'].includes(step)) { setMode('challenge'); setCode(''); return; }
    if (step === 'RESET_PASSWORD') { setMode('reset'); return; }
    throw new Error('Sua conta exige uma etapa adicional. Conclua o acesso pelo canal de suporte da organização.');
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      if (mode === 'signup') {
        const phoneNumber = normalizeBuyerPhone(phone);
        const result = await signUp({ username: email.trim(), password, options: { userAttributes: { email: email.trim(), name: name.trim(), phone_number: phoneNumber } } });
        if (result.isSignUpComplete) await afterLogin(await signIn({ username: email.trim(), password }));
        else { setMode('verify'); setNotice('Enviamos um código para confirmar seu e-mail.'); }
      } else if (mode === 'verify') {
        await confirmSignUp({ username: email.trim(), confirmationCode: code.trim() });
        if (password) await afterLogin(await signIn({ username: email.trim(), password }));
        else { setMode('login'); setNotice('E-mail confirmado. Entre com sua senha.'); }
      } else if (mode === 'challenge' || mode === 'new-password') {
        const result = await confirmSignIn({ challengeResponse: mode === 'new-password' ? password : code.trim() });
        if (result.isSignedIn) await complete(); else throw new Error('Ainda há uma etapa de autenticação pendente. Tente entrar novamente.');
      } else if (mode === 'reset') {
        await resetPassword({ username: email.trim() }); setMode('reset-confirm'); setNotice('Se a conta permitir recuperação, o código será enviado ao e-mail cadastrado.');
      } else if (mode === 'reset-confirm') {
        await confirmResetPassword({ username: email.trim(), confirmationCode: code.trim(), newPassword: password }); setMode('login'); setPassword(''); setNotice('Senha redefinida. Entre para continuar.');
      } else {
        await afterLogin(await signIn({ username: email.trim(), password }));
      }
    } catch (error) { setError(error instanceof Error ? error.message : 'Não foi possível entrar. Tente novamente.'); } finally { setBusy(false); }
  };
  if (buyer) return <div className="ec-row ec-checkout"><p>Comprando como <strong>{buyer.name || buyer.email}</strong></p><button type="button" className="ec-secondary" onClick={() => { setBusy(true); void signOut().then(() => onChange(null)).finally(() => setBusy(false)); }} disabled={busy}>Sair da conta</button></div>;
  const verification = ['verify', 'challenge', 'reset-confirm'].includes(mode), passwordNeeded = ['login', 'signup', 'new-password', 'reset-confirm'].includes(mode);
  return <form className="ec-checkout ec-card" onSubmit={submit} aria-label="Conta do comprador">
    <h3>{mode === 'signup' ? 'Crie sua conta para comprar' : verification ? 'Confirme seu acesso' : mode === 'reset' ? 'Recuperar senha' : 'Entre para continuar'}</h3>
    <p>Use sua conta do Faith Hubs ou crie um acesso. Comprar um ingresso não cadastra você automaticamente como membro da igreja.</p>
    {error && <p role="alert" className="ec-error">{error}</p>}{notice && <p role="status" className="ec-notice">{notice}</p>}
    <fieldset disabled={busy}>
      {mode === 'signup' && <label>Seu nome completo<input autoComplete="name" value={name} onChange={e => setName(e.target.value)} maxLength={200} required /></label>}
      {!['challenge', 'new-password'].includes(mode) && <label>Seu e-mail<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} required /></label>}
      {mode === 'signup' && <label>Seu celular<input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} maxLength={40} aria-describedby={phoneHintId} placeholder="(11) 99999-0000 ou +351 912 345 678" required /><small id={phoneHintId}>Brasil: inclua o DDD. Internacional: comece com + e o código do país.</small></label>}
      {passwordNeeded && <label>{mode === 'login' || mode === 'signup' ? 'Senha' : 'Nova senha'}<input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} minLength={8} required /></label>}
      {passwordNeeded && mode !== 'login' && <small>Use pelo menos 8 caracteres, com letras maiúsculas e minúsculas, número e símbolo.</small>}
      {verification && <label>Código de confirmação<input autoComplete="one-time-code" inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} maxLength={12} required /></label>}
      <button type="submit">{busy ? 'Aguarde…' : mode === 'signup' ? 'Criar conta' : mode === 'login' ? 'Entrar' : mode === 'reset' ? 'Enviar código' : 'Confirmar'}</button>
    </fieldset>
    {mode === 'verify' && <button type="button" className="ec-text-button" disabled={busy} onClick={() => { setBusy(true); void resendSignUpCode({ username: email.trim() }).then(() => setNotice('Novo código solicitado. Verifique seu e-mail.')).catch(() => setError('Não foi possível reenviar. Aguarde e tente novamente.')).finally(() => setBusy(false)); }}>Reenviar código</button>}
    <div className="ec-row"><button type="button" className="ec-text-button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); setCode(''); }}>{mode === 'login' ? 'Criar uma conta' : 'Já tenho conta'}</button>{mode === 'login' && <button type="button" className="ec-text-button" onClick={() => { setMode('reset'); setPassword(''); setError(''); }}>Esqueci minha senha</button>}</div>
  </form>;
}
