import { Link, useLocation, useNavigate } from 'react-router-dom';
import { asset, SITE } from '../data/site';

export const NAV_ITEMS = [
  { id: 'features', label: 'Функции' },
  { id: 'gallery', label: 'Галерея' },
  { id: 'video', label: 'Видео' },
  { id: 'install', label: 'Установка' },
  { id: 'download', label: 'Скачать' },
  { id: 'faq', label: 'FAQ' },
] as const;

export function scrollToSection(id: string, navigate?: ReturnType<typeof useNavigate>, pathname?: string) {
  const go = () => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  if (pathname && pathname !== '/') {
    navigate?.('/');
    window.setTimeout(go, 80);
  } else {
    go();
  }
}

export function Header() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const isAccount = pathname === '/account';

  return (
    <nav className="pillnav" aria-label="Навигация">
      <Link to="/" className="pillnav__home" aria-label="Koi Visuals — на главную" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
        <img src={asset('logo-192.png')} alt="" width={34} height={34} />
        <span className="pillnav__name">KoiVisuals</span>
      </Link>
      {NAV_ITEMS.map((item) => (
        <button
          key={item.id}
          type="button"
          className="pillnav__link"
          onClick={() => scrollToSection(item.id, navigate, pathname)}
        >
          {item.label}
        </button>
      ))}
      <a
        className="pillnav__link"
        href={SITE.discord}
        target="_blank"
        rel="noopener noreferrer"
      >
        Discord
      </a>
      <Link to="/account" className={`pillnav__acc${isAccount ? ' is-active' : ''}`}>
        Аккаунт
      </Link>
    </nav>
  );
}
