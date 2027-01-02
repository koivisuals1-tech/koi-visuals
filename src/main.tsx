import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { AUTH_BOOT_KEY } from './lib/supabase';
import './fonts.css';
import './styles.css';

// Supabase email links (signup confirmation, password recovery) return tokens in the
// URL fragment. HashRouter would treat that fragment as a route, so collect it first
// and hand it to the account page through sessionStorage.
(() => {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (!hash || hash.startsWith('/')) return;
  const params = new URLSearchParams(hash.replace(/^account\??/, ''));
  if (!params.has('access_token') && !params.has('error_description') && !params.has('error')) return;
  try {
    sessionStorage.setItem(
      AUTH_BOOT_KEY,
      JSON.stringify({
        access_token: params.get('access_token'),
        refresh_token: params.get('refresh_token'),
        type: params.get('type'),
        error_description: params.get('error_description') || params.get('error'),
      }),
    );
  } catch {
    // Storage can be unavailable in private mode; the link will simply ask for a retry.
  }
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/account`);
})();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
