import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Loader2, CheckCircle2 } from 'lucide-react';
import { requestPasswordReset, confirmPasswordReset, getApiErrorMessage } from '../services/api';
import { useSiteContent } from '../context/SiteContentContext';
import gal from '../assets/reference/gal-vihara.jpg';
import sellipiLogo from '../assets/sellipi-logo.png';

export default function ForgotPasswordPage() {
  const { t } = useSiteContent();
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [devCode, setDevCode] = useState('');

  async function handleRequest(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');
    setDevCode('');
    try {
      const res = await requestPasswordReset(email.trim());
      setInfo(res.message);
      if (res.devResetCode) setDevCode(res.devResetCode);
      setStep('reset');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to send reset code.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(event: FormEvent) {
    event.preventDefault();
    if (newPassword !== confirm) {
      setError('Your passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await confirmPasswordReset(email.trim(), code.trim(), newPassword);
      setInfo(res.message);
      setDevCode('');
      setStep('done');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to reset password.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page" style={{ backgroundImage: `linear-gradient(#0005, #0005), url(${gal})` }}>
      <Link to="/" className="auth-back">
        <ArrowLeft />
        {t('Back to Home')}
      </Link>
      <div className="auth-composition">
        <section className="auth-card">
          <Link to="/" className="auth-logo-link" aria-label="Sellipi.lk home">
            <img src={sellipiLogo} alt="Sellipi.lk" className="auth-logo" />
          </Link>
          <h1>{t('Forgot Password')}</h1>
          <p className="auth-welcome">{t('Reset your account password')}</p>

          {step === 'request' && (
            <form onSubmit={handleRequest}>
              <label>
                {t('Email Address')}
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your registered email address"
                />
              </label>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button type="submit" className="primary-button" disabled={loading}>
                {loading && <Loader2 className="animate-spin" />}
                {loading ? t('Please wait…') : t('Send Reset Code')}
              </button>
            </form>
          )}

          {step === 'reset' && (
            <form onSubmit={handleReset}>
              {info && <p className="auth-info" role="status">{info}</p>}
              {devCode && (
                <p className="auth-dev-code" role="status">
                  Development reset code: <strong>{devCode}</strong>
                </p>
              )}
              <label>
                {t('6-Digit Reset Code')}
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                />
              </label>
              <label>
                {t('New Password')}
                <div className="password-input">
                  <input
                    type={visible ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password (min 6 chars)"
                  />
                  <button
                    type="button"
                    onClick={() => setVisible(!visible)}
                    aria-label={visible ? 'Hide password' : 'Show password'}
                  >
                    {visible ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </label>
              <label>
                {t('Confirm New Password')}
                <input
                  type={visible ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Confirm new password"
                />
              </label>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button type="submit" className="primary-button" disabled={loading}>
                {loading && <Loader2 className="animate-spin" />}
                {loading ? t('Please wait…') : t('Reset Password')}
              </button>
              <p className="auth-switch">
                <button
                  type="button"
                  className="auth-text-btn"
                  onClick={() => { setStep('request'); setError(''); setCode(''); }}
                >
                  {t('Request a new code')}
                </button>
              </p>
            </form>
          )}

          {step === 'done' && (
            <div className="auth-success-box">
              <CheckCircle2 />
              <p>{info}</p>
              <Link to="/admin/login" className="primary-button">
                {t('Sign In Now')}
              </Link>
            </div>
          )}

          <p className="auth-switch">
            {t('Remembered your password?')} <Link to="/admin/login">{t('Sign In')}</Link>
          </p>
        </section>
        <div className="auth-photo" style={{ backgroundImage: `url(${gal})` }} />
      </div>
    </main>
  );
}
