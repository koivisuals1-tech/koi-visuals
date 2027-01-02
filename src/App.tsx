import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Footer } from './components/Footer';
import { GlobalFx } from './components/GlobalFx';
import { Header } from './components/Header';
import { supabase } from './lib/supabase';
import { Account } from './pages/Account';
import { Home } from './pages/Home';
import { ThemeProvider } from './theme';

function RouteEffects() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname !== '/') window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Announcement() {
  const [text, setText] = useState('');
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    void supabase
      .from('site_settings')
      .select('announcement,announcement_active')
      .eq('id', 1)
      .maybeSingle()
      .then(({ data }) => {
        if (alive && data?.announcement_active && data?.announcement) setText(String(data.announcement));
      });
    return () => {
      alive = false;
    };
  }, []);
  if (!text || hidden) return null;
  return (
    <div className="site-announce" role="status">
      <span>{text}</span>
      <button type="button" aria-label="Скрыть объявление" onClick={() => setHidden(true)}>×</button>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  return (
    <ThemeProvider>
      <GlobalFx />
      <div className="app">
        <a className="skip" href="#main">К содержимому</a>
        <RouteEffects />
        <Header />
        <div id="main">
          <div className="route" key={location.pathname}>
            <Routes location={location}>
              <Route path="/" element={<Home />} />
              <Route path="/account" element={<Account />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </div>
        <Footer />
        <Announcement />
      </div>
    </ThemeProvider>
  );
}
