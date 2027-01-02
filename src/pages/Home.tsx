import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { KoiHero } from '../components/KoiHero';
import { asset, FAQ_ITEMS, FEATURES, GALLERY, HUD_PANELS, SITE } from '../data/site';

function Ico({ name }: { name: 'down' | 'copy' | 'check' | 'ext' | 'arrow' | 'play' | 'close' }) {
  const paths: Record<string, string> = {
    down: 'M8 2v8m0 0 3-3m-3 3L5 7M2.5 12.5h11',
    copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-1a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h1',
    check: 'm3 8.5 3.2 3L13 4.5',
    ext: 'M5 11 11 5M6 5h5v5',
    arrow: 'M2.5 8h10m0 0L9 4.5M12.5 8 9 11.5',
    play: 'M5 3.5v9l8-4.5z',
    close: 'm3.5 3.5 9 9m0-9-9 9',
  };
  const fill = name === 'play' ? 'currentColor' : 'none';
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill={fill} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

function Copy({ value, label = 'Скопировать SHA-256' }: { value: string; label?: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!ok) return;
    const t = window.setTimeout(() => setOk(false), 1600);
    return () => window.clearTimeout(t);
  }, [ok]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setOk(true);
    } catch {
      const a = document.createElement('textarea');
      a.value = value;
      a.style.position = 'fixed';
      a.style.opacity = '0';
      document.body.appendChild(a);
      a.select();
      try {
        if (document.execCommand('copy')) setOk(true);
      } finally {
        a.remove();
      }
    }
  };
  return (
    <button type="button" className={`copybtn${ok ? ' is-ok' : ''}`} onClick={copy} aria-label={label} title={label}>
      <Ico name={ok ? 'check' : 'copy'} />
      <span>{ok ? 'Скопировано' : 'Копировать'}</span>
    </button>
  );
}

export function Home() {
  const [lightbox, setLightbox] = useState<number | null>(null);

  useEffect(() => {
    if (lightbox === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
      if (e.key === 'ArrowRight') setLightbox((i) => (i === null ? null : (i + 1) % GALLERY.length));
      if (e.key === 'ArrowLeft') setLightbox((i) => (i === null ? null : (i + GALLERY.length - 1) % GALLERY.length));
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [lightbox]);

  return (
    <>
      <KoiHero />

      <main>
        <section className="sec" id="features">
          <div className="sec__head">
            <span className="kicker">Возможности</span>
            <h2>Что умеет KoiVisuals</h2>
            <p>Пять больших блоков. Всё включается и настраивается в меню мода на Right Shift.</p>
          </div>
          <div className="feat-grid">
            {FEATURES.map((f, i) => (
              <article key={f.id} className={`feat${i === 0 ? ' feat--wide' : ''}`}>
                <div className="feat__top">
                  <h3>{f.title}</h3>
                  <p className="feat__lead">{f.lead}</p>
                </div>
                <p className="feat__text">{f.text}</p>
                <ul className="feat__points">
                  {f.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <div className="hud-tags" aria-label="Панели HUD 2.0">
            {HUD_PANELS.map((p) => (
              <span key={p}>{p}</span>
            ))}
          </div>
        </section>

        <section className="sec" id="gallery">
          <div className="sec__head">
            <span className="kicker">Галерея</span>
            <h2>Кадры из игры</h2>
            <p>Настоящие скриншоты мода в Minecraft {SITE.minecraft}. Нажми на кадр, чтобы открыть крупно.</p>
          </div>
          <div className="gal">
            {GALLERY.map((g, i) => (
              <figure key={g.id} className={`gal__item${g.tall ? ' gal__item--tall' : ''}`}>
                <button type="button" className="gal__btn" onClick={() => setLightbox(i)} aria-label={`Открыть кадр: ${g.title}`}>
                  <img src={asset(g.src)} alt={g.alt} loading={i === 0 ? 'eager' : 'lazy'} decoding="async" />
                </button>
                <figcaption>
                  <b>{g.title}</b>
                  <span>{g.note}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="sec" id="video">
          <div className="sec__head">
            <span className="kicker">Видео</span>
            <h2>Кои в движении</h2>
            <p>Живая запись первого экрана: два кои плывут по кругу, реагируют на курсор и меняют окрас по клику.</p>
          </div>
          <div className="video-box">
            <video controls playsInline muted loop preload="metadata" poster={asset('media/pond-poster.jpg')}>
              <source src={asset('media/gameplay.webm')} type="video/webm" />
              <source src={asset('media/gameplay.mp4')} type="video/mp4" />
            </video>
            <div className="video-meta">
              <span><Ico name="play" /> Первый экран · 1280×720</span>
              <span>KoiVisuals {SITE.version}</span>
            </div>
          </div>
        </section>

        <section className="sec" id="install">
          <div className="sec__head">
            <span className="kicker">Установка</span>
            <h2>Три шага</h2>
          </div>
          <ol className="steps">
            <li>
              <span className="steps__n">1</span>
              <div>
                <b>Установи Fabric Loader</b>
                <p>Выбери Minecraft {SITE.minecraft} в установщике с сайта Fabric. Нужна Java {SITE.java}.</p>
                <a href="https://fabricmc.net/use/installer/" target="_blank" rel="noopener noreferrer" className="linkbtn">
                  Скачать установщик <Ico name="ext" />
                </a>
              </div>
            </li>
            <li>
              <span className="steps__n">2</span>
              <div>
                <b>Положи JAR в mods</b>
                <p>Скачай <code>{SITE.jarFile}</code> и положи в <code>.minecraft/mods</code> профиля Fabric {SITE.minecraft}. Fabric API уже внутри.</p>
              </div>
            </li>
            <li>
              <span className="steps__n">3</span>
              <div>
                <b>Запусти игру</b>
                <p>Right Shift открывает меню мода. В разделе «Аккаунт» можно войти или зарегистрироваться — профиль будет тем же, что и на сайте.</p>
              </div>
            </li>
          </ol>
        </section>

        <section className="sec" id="download">
          <div className="dl">
            <div className="dl__main">
              <span className="kicker">Скачать</span>
              <h2>KoiVisuals {SITE.version}</h2>
              <p>Для Minecraft Java {SITE.minecraft}, Fabric Loader {SITE.fabricLoader}, Java {SITE.java}. Файл лежит в GitHub Releases.</p>
              <div className="dl__cta">
                <a className="btn btn--accent" href={SITE.release} target="_blank" rel="noopener noreferrer">
                  <Ico name="down" />
                  Скачать {SITE.jarFile}
                </a>
                <a className="btn btn--ghost" href={SITE.releasePage} target="_blank" rel="noopener noreferrer">
                  Страница релиза
                  <Ico name="ext" />
                </a>
              </div>
              <div className="dl__req">
                <span>Minecraft {SITE.minecraft}</span>
                <span>Fabric Loader {SITE.fabricLoader}</span>
                <span>Java {SITE.java}</span>
                <span>{SITE.jarSize}</span>
              </div>
            </div>
            <div className="dl__hash">
              <span className="dl__label">SHA-256</span>
              <code>{SITE.sha256}</code>
              <Copy value={SITE.sha256} />
            </div>
          </div>
        </section>

        <section className="sec" id="faq">
          <div className="sec__head">
            <span className="kicker">FAQ</span>
            <h2>Частые вопросы</h2>
          </div>
          <div className="faq">
            {FAQ_ITEMS.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="sec" id="account-cta">
          <div className="join">
            <img src={asset('logo-192.png')} alt="" width={76} height={76} />
            <div>
              <h2>Один аккаунт для сайта и мода</h2>
              <p>Профиль, статистика игры, друзья и облачные конфиги синхронизируются между сайтом и модом.</p>
            </div>
            <Link className="btn btn--light" to="/account">
              Открыть аккаунт
              <Ico name="arrow" />
            </Link>
          </div>
        </section>
      </main>

      {lightbox !== null && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={GALLERY[lightbox].title} onClick={() => setLightbox(null)}>
          <div className="lightbox__in" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="lightbox__close" onClick={() => setLightbox(null)} aria-label="Закрыть">
              <Ico name="close" />
            </button>
            <img src={asset(GALLERY[lightbox].src)} alt={GALLERY[lightbox].alt} />
            <div className="lightbox__cap">
              <b>{GALLERY[lightbox].title}</b>
              <span>{GALLERY[lightbox].note}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
