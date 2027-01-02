import { useEffect, useState } from 'react';
import { fetchJson } from '../../lib/features/fetchJson';
import { LANGUAGES } from '../../lib/features/translate';
import { currentLanguage, applyLanguage } from './Translate';

// The language of the menus, buttons and emails, on the caller's own activity
// page. What they chose on another device is picked up here.
export default function LanguagePicker() {
  const [language, setLanguage] = useState('en');
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetchJson('/api/language')
      .catch(() => ({}))
      .then(({ language: chosen }) => {
        if (cancelled) return;
        const code = chosen || currentLanguage();
        setLanguage(code);
        if (code !== currentLanguage()) applyLanguage(code);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const choose = (code) => {
    setLanguage(code);
    setError('');
    applyLanguage(code);
    fetchJson('/api/language', { method: 'POST', body: { language: code } }).catch((err) => setError(err.message));
  };
  return (
    <section className="card pt-card">
      <label className="pt-field">
        <strong>Language</strong>
        <select className="input" translate="no" value={language} onChange={(e) => choose(e.target.value)}>
          {Object.entries(LANGUAGES).map(([code, name]) => (
            <option key={code} value={code} lang={code}>
              {name}
            </option>
          ))}
        </select>
        <span className="pt-muted">For menus, buttons and emails. Videos and what people write stay as they are.</span>
      </label>
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}
