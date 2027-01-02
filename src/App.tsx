import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Footer } from './components/Footer';
import { GlobalFx } from './components/GlobalFx';
import { Header } from './components/Header';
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

export default function App() {
  return (
    <ThemeProvider>
      <GlobalFx />
      <div className="app">
        <a className="skip" href="#main">К содержимому</a>
        <RouteEffects />
        <Header />
        <div id="main">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/account" element={<Account />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
        <Footer />
      </div>
    </ThemeProvider>
  );
}
