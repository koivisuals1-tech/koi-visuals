import { Link } from 'react-router-dom';
import { asset, SITE } from '../data/site';
import { NAV_ITEMS, scrollToSection } from './Header';
import { useNavigate } from 'react-router-dom';

export function Footer() {
  const navigate = useNavigate();
  return (
    <footer className="ftr">
      <div className="ftr__in">
        <div className="ftr__brand">
          <img src={asset('logo-192.png')} alt="" width={40} height={40} />
          <div>
            <b>KoiVisuals</b>
            <span>Визуальный мод для Minecraft {SITE.minecraft} · Fabric</span>
          </div>
        </div>
        <div className="ftr__links">
          {NAV_ITEMS.map((i) => (
            <button key={i.id} type="button" onClick={() => scrollToSection(i.id, navigate, '/')}>
              {i.label}
            </button>
          ))}
          <Link to="/account">Аккаунт</Link>
          <a href={SITE.discord} target="_blank" rel="noopener noreferrer">
            Discord
          </a>
        </div>
        <div className="ftr__bottom">
          <span>© 2027 KoiVisuals · v{SITE.version}</span>
          <span>Не связан с Mojang AB или Microsoft</span>
        </div>
      </div>
    </footer>
  );
}
