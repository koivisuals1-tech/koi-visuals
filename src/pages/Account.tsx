import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { asset, FAVORITE_FEATURES, SITE } from '../data/site';
import { AUTH_BOOT_KEY, authRedirect, ruError, supabase, supabaseReady, USERNAME_RE, type CloudConfig, type Friendship, type Profile } from '../lib/supabase';

type Tab = 'overview' | 'access' | 'friends' | 'configs';
type AuthMode = 'signup' | 'signin' | 'reset';
type Msg = { kind: 'ok' | 'err' | 'info'; text: string } | null;

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
};

const fmtPlay = (sec: number) => {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0 && m === 0) return s > 0 ? '< 1 мин' : '0 мин';
  if (h === 0) return `${m} мин`;
  return `${h} ч ${m} мин`;
};

const cleanUsername = (raw: string) => raw.trim().replace(/^@/, '');

export function Account() {
  const [session, setSession] = useState<Session | null | undefined>(supabaseReady ? undefined : null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [recoveryPw, setRecoveryPw] = useState('');
  const [msg, setMsg] = useState<Msg>(null);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const params = new URLSearchParams(window.location.search);
    const hadAuth = params.get('auth') === 'callback';
    const cleanUrl = () => {
      if (hadAuth) window.history.replaceState(null, '', `${window.location.pathname}#/account`);
    };

    void (async () => {
      let boot: { access_token?: string | null; refresh_token?: string | null; type?: string | null; error_description?: string | null } | null = null;
      try {
        const raw = sessionStorage.getItem(AUTH_BOOT_KEY);
        if (raw) {
          boot = JSON.parse(raw);
          sessionStorage.removeItem(AUTH_BOOT_KEY);
        }
      } catch {
        boot = null;
      }
      if (boot?.error_description) {
        cleanUrl();
        setMsg({ kind: 'err', text: 'Ссылка недействительна или устарела. Попробуй ещё раз.' });
        setSession(null);
        return;
      }
      if (boot?.access_token && boot?.refresh_token) {
        const { data, error: sErr } = await supabase.auth.setSession({
          access_token: boot.access_token,
          refresh_token: boot.refresh_token,
        });
        if (!alive) return;
        cleanUrl();
        if (sErr) {
          setMsg({ kind: 'err', text: 'Ссылка устарела или уже использована. Запроси письмо ещё раз.' });
          setSession(null);
        } else {
          setSession(data.session ?? null);
          if (boot.type === 'recovery') setRecovery(true);
        }
        return;
      }
      if (hadAuth) cleanUrl();
      const { data } = await supabase.auth.getSession();
      if (alive) setSession(data.session ?? null);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (!alive) return;
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') setSession(null);
      else if (event !== 'INITIAL_SESSION') setSession(s);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session?.user || !supabase) {
      setProfile(null);
      return;
    }
    const uid = session.user.id;
    let alive = true;
    setProfileLoading(true);
    (async () => {
      const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
      let p = data as Profile | null;
      if (!p) {
        const metaName = typeof session.user.user_metadata?.username === 'string' ? session.user.user_metadata.username : '';
        const base = cleanUsername(metaName || (session.user.email || 'player').split('@')[0]).replace(/[^A-Za-z0-9_]/g, '').slice(0, 16) || 'player';
        const username = base.length >= 3 ? base : `${base}_koi`;
        const { data: created } = await supabase
          .from('profiles')
          .upsert({ id: uid, username, favorite_feature: FAVORITE_FEATURES[0] }, { onConflict: 'id' })
          .select('*')
          .maybeSingle();
        p = (created as Profile | null) ?? null;
      }
      if (!alive) return;
      setProfile(p);
      setProfileLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [session?.user?.id]);

  if (!supabaseReady) {
    return (
      <section className="account">
        <div className="account__narrow">
          <div className="panel">
            <span className="kicker">Аккаунт</span>
            <h1>Сервер аккаунтов не подключён</h1>
            <p className="muted">
              Форма регистрации готова, но в сборку сайта не переданы <code>VITE_SUPABASE_URL</code> и{' '}
              <code>VITE_SUPABASE_ANON_KEY</code>. Без них регистрация, вход и профиль работать не могут. Схема базы и
              правила доступа лежат в <code>supabase/schema.sql</code>.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (session === undefined) {
    return (
      <section className="account">
        <div className="account__narrow">
          <div className="panel">
            <p className="muted">Проверяем сессию…</p>
          </div>
        </div>
      </section>
    );
  }

  if (recovery) {
    const submitRecovery = async (e: FormEvent) => {
      e.preventDefault();
      if (!supabase) return;
      if (recoveryPw.length < 8) {
        setMsg({ kind: 'err', text: 'Пароль слишком короткий — нужно минимум 8 символов.' });
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: recoveryPw });
      if (error) setMsg({ kind: 'err', text: ruError(error) });
      else {
        setMsg({ kind: 'ok', text: 'Пароль обновлён. Теперь можно войти с новым паролем.' });
        setRecoveryPw('');
        setRecovery(false);
      }
    };
    return (
      <section className="account">
        <div className="account__narrow">
          <form className="panel authcard" onSubmit={submitRecovery}>
            <span className="kicker">Аккаунт</span>
            <h1>Новый пароль</h1>
            <p className="muted">Придумай пароль от 8 символов.</p>
            <input type="password" required minLength={8} autoComplete="new-password" placeholder="Новый пароль" value={recoveryPw} onChange={(e) => setRecoveryPw(e.target.value)} aria-label="Новый пароль" />
            <button className="btn btn--accent" type="submit">Сохранить пароль</button>
            {msg && <p className={`msg msg--${msg.kind}`} role="status">{msg.text}</p>}
          </form>
        </div>
      </section>
    );
  }

  if (!session) {
    return <AuthScreen msg={msg} setMsg={setMsg} />;
  }

  return (
    <ProfileScreen
      session={session}
      profile={profile}
      profileLoading={profileLoading}
      setProfile={setProfile}
      msg={msg}
      setMsg={setMsg}
      onSignedOut={() => {
        setSession(null);
        setProfile(null);
        setMsg(null);
      }}
    />
  );
}

function AuthScreen({ msg, setMsg }: { msg: Msg; setMsg: (m: Msg) => void }) {
  const [mode, setMode] = useState<AuthMode>('signup');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const switchMode = (m: AuthMode) => {
    setMode(m);
    setMsg(null);
    setPassword('');
    setConfirm('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || busy || cooldown > 0) return;
    setMsg(null);
    const mail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      setMsg({ kind: 'err', text: 'Проверь адрес почты.' });
      return;
    }
    if (mode !== 'reset') {
      if (password.length < 8) {
        setMsg({ kind: 'err', text: 'Пароль слишком короткий — нужно минимум 8 символов.' });
        return;
      }
      if (password.length > 128) {
        setMsg({ kind: 'err', text: 'Слишком длинный пароль.' });
        return;
      }
    }
    if (mode === 'signup') {
      const u = cleanUsername(username);
      if (!USERNAME_RE.test(u)) {
        setMsg({ kind: 'err', text: 'Ник: 3–20 символов, латиница, цифры и «_».' });
        return;
      }
      if (password !== confirm) {
        setMsg({ kind: 'err', text: 'Пароли не совпадают.' });
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { data: { username: cleanUsername(username) }, emailRedirectTo: authRedirect() },
        });
        if (error) setMsg({ kind: 'err', text: ruError(error) });
        else if (data.session) setMsg({ kind: 'ok', text: 'Аккаунт создан. Добро пожаловать!' });
        else {
          setMsg({
            kind: 'ok',
            text: 'Аккаунт создан. Мы отправили письмо для подтверждения почты — открой ссылку из него. Если письма нет, проверь «Спам».',
          });
          setPassword('');
          setConfirm('');
        }
      } else if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) setMsg({ kind: 'err', text: ruError(error) });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: authRedirect() });
        if (error) setMsg({ kind: 'err', text: ruError(error) });
        else setMsg({ kind: 'ok', text: 'Если почта зарегистрирована, на неё отправлено письмо со ссылкой для сброса пароля.' });
      }
    } catch {
      setMsg({ kind: 'err', text: 'Нет связи с сервером. Проверь интернет и попробуй снова.' });
    } finally {
      setBusy(false);
      setCooldown(3);
    }
  };

  return (
    <section className="account">
      <div className="account__narrow">
        <form className="panel authcard" onSubmit={submit} noValidate>
          <span className="kicker">Аккаунт KoiVisuals</span>
          <h1>{mode === 'signup' ? 'Регистрация' : mode === 'signin' ? 'Вход' : 'Сброс пароля'}</h1>
          <p className="muted">Один аккаунт для сайта и мода. В игре вход находится в меню на Right Shift.</p>

          <div className="tabs" role="tablist" aria-label="Режим">
            <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'is-on' : ''} onClick={() => switchMode('signup')}>Регистрация</button>
            <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'is-on' : ''} onClick={() => switchMode('signin')}>Вход</button>
          </div>

          {mode === 'signup' && (
            <label className="field">
              <span>Ник в игре</span>
              <input type="text" required minLength={3} maxLength={20} autoComplete="username" placeholder="KoiPlayer" value={username} onChange={(e) => setUsername(e.target.value)} />
            </label>
          )}
          <label className="field">
            <span>Почта</span>
            <input type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {mode !== 'reset' && (
            <label className="field">
              <span>Пароль</span>
              <input type="password" required minLength={8} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder="Минимум 8 символов" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          )}
          {mode === 'signup' && (
            <label className="field">
              <span>Пароль ещё раз</span>
              <input type="password" required minLength={8} autoComplete="new-password" placeholder="Повтори пароль" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
          )}

          <button className="btn btn--accent authcard__go" type="submit" disabled={busy || cooldown > 0}>
            {busy ? 'Отправляем…' : cooldown > 0 ? `Подожди ${cooldown} с` : mode === 'signup' ? 'Создать аккаунт' : mode === 'signin' ? 'Войти' : 'Отправить ссылку'}
          </button>

          <div className="authcard__links">
            {mode !== 'reset' ? (
              <button type="button" className="textlink" onClick={() => switchMode('reset')}>Забыл пароль</button>
            ) : (
              <button type="button" className="textlink" onClick={() => switchMode('signin')}>Назад ко входу</button>
            )}
            {mode === 'signin' && (
              <button type="button" className="textlink" onClick={async () => {
                const mail = email.trim().toLowerCase();
                if (!supabase || !mail) {
                  setMsg({ kind: 'err', text: 'Сначала укажи почту.' });
                  return;
                }
                const { error } = await supabase.auth.resend({ type: 'signup', email: mail, options: { emailRedirectTo: authRedirect() } });
                setMsg(error ? { kind: 'err', text: ruError(error) } : { kind: 'ok', text: 'Письмо с подтверждением отправлено ещё раз.' });
              }}>
                Отправить письмо повторно
              </button>
            )}
          </div>

          {msg && <p className={`msg msg--${msg.kind}`} role="status">{msg.text}</p>}
          <p className="fine">Пароль хранится только в Supabase Auth в виде хеша. Сайт не видит и не пересылает его третьим лицам.</p>
        </form>
      </div>
    </section>
  );
}

type ProfileProps = {
  session: Session;
  profile: Profile | null;
  profileLoading: boolean;
  setProfile: (p: Profile | null) => void;
  msg: Msg;
  setMsg: (m: Msg) => void;
  onSignedOut: () => void;
};

function ProfileScreen({ session, profile, profileLoading, setProfile, msg, setMsg, onSignedOut }: ProfileProps) {
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);

  const stats = useMemo(() => {
    const p = profile;
    return [
      { k: 'Время в игре', v: fmtPlay(p?.play_seconds ?? 0) },
      { k: 'Сессии', v: String(p?.sessions ?? 0) },
      { k: 'Первый запуск', v: fmtDate(p?.first_launch_at) },
      { k: 'Последний запуск', v: fmtDate(p?.last_launch_at) },
      { k: 'Доступ', v: p?.plan === 'premium' ? 'Премиум' : 'Полный' },
      { k: 'Устройство', v: p?.client_version ? 'Привязано' : 'Не привязано' },
      { k: 'Версия клиента', v: p?.client_version || '—' },
      { k: 'Последняя игра', v: p?.last_game || '—' },
    ];
  }, [profile]);

  const uid = session.user.id;
  const badgeId = `KV-${uid.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    onSignedOut();
  };

  return (
    <section className="account">
      <div className="account__wrap">
        <div className="profile">
          <div className="profile__banner" aria-hidden="true">
            <img src={asset('logo.webp')} alt="" />
          </div>
          <div className="profile__main">
            <div className="profile__avatar">
              <img src={asset('logo-192.png')} alt="Аватар KoiVisuals" width={112} height={112} />
            </div>
            <div className="profile__who">
              <div className="profile__name">
                <h1>{profile?.username || '…'}</h1>
                <span className="badge">Пользователь</span>
                <span className="badge badge--mono">{badgeId}</span>
                <span className="badge badge--accent">Аккаунт KoiVisuals</span>
              </div>
              <p className="muted">В KoiVisuals с {fmtDate(profile?.created_at || session.user.created_at)} · {session.user.email}</p>
            </div>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setEditing((v) => !v)}>
              {editing ? 'Закрыть' : 'Изменить профиль'}
            </button>
          </div>
          <div className="profile__status">
            <span className={`dot${profile?.show_status ? ' is-on' : ''}`} />
            <div>
              <b>{profile?.show_status ? 'В сети' : 'Статус скрыт'}</b>
              <span>KoiVisuals {SITE.version} · Fabric {SITE.minecraft}</span>
            </div>
          </div>
        </div>

        {editing && profile && <EditProfile profile={profile} setProfile={setProfile} setMsg={setMsg} onDone={() => setEditing(false)} />}

        <div className="ptabs" role="tablist" aria-label="Разделы профиля">
          {(
            [
              ['overview', 'Обзор'],
              ['access', 'Доступ'],
              ['friends', 'Друзья'],
              ['configs', 'Конфиги'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => { setTab(id); setMsg(null); }}>
              {label}
            </button>
          ))}
          <button type="button" className="ptabs__out" onClick={signOut}>Выйти</button>
        </div>

        {msg && <p className={`msg msg--${msg.kind}`} role="status">{msg.text}</p>}

        {profileLoading && !profile && <div className="panel"><p className="muted">Загружаем профиль…</p></div>}

        {tab === 'overview' && (
          <div className="ov">
            <div className="tiles">
              {stats.map((s) => (
                <div className="tile" key={s.k}>
                  <span>{s.k}</span>
                  <b>{s.v}</b>
                </div>
              ))}
            </div>
            <div className="ov__row">
              <div className="panel">
                <span className="kicker">Надето в игре</span>
                {profile?.equipped && Object.values(profile.equipped).filter(Boolean).length > 0 ? (
                  <div className="equipped">
                    {Object.entries(profile.equipped).filter(([, v]) => v).map(([slot, item]) => (
                      <div key={slot}><img src={asset('logo-192.png')} alt="" width={44} height={44} /><span><b>{item}</b><small>{slot}</small></span></div>
                    ))}
                  </div>
                ) : (
                  <p className="muted">Косметика не надета. Выбери плащ, крылья или аксессуар в разделе «Косметика» меню мода — предмет появится здесь и на сайте.</p>
                )}
              </div>
              <div className="panel">
                <span className="kicker">Профиль</span>
                <dl className="kv">
                  <div><dt>Любимая функция</dt><dd>{profile?.favorite_feature || '—'}</dd></div>
                  <div><dt>О себе</dt><dd>{profile?.bio || 'Пока ничего не написано'}</dd></div>
                  <div><dt>Ник</dt><dd>{profile?.username || '—'}</dd></div>
                </dl>
              </div>
            </div>
          </div>
        )}

        {tab === 'access' && <AccessTab uid={uid} setMsg={setMsg} />}

        {tab === 'friends' && profile && <FriendsTab profile={profile} setProfile={setProfile} setMsg={setMsg} />}

        {tab === 'configs' && <ConfigsTab uid={uid} setMsg={setMsg} />}
      </div>
    </section>
  );
}

function EditProfile({ profile, setProfile, setMsg, onDone }: { profile: Profile; setProfile: (p: Profile) => void; setMsg: (m: Msg) => void; onDone: () => void }) {
  const [username, setUsername] = useState(profile.username);
  const [feature, setFeature] = useState(profile.favorite_feature || FAVORITE_FEATURES[0]);
  const [bio, setBio] = useState(profile.bio || '');
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || busy) return;
    const u = cleanUsername(username);
    if (!USERNAME_RE.test(u)) {
      setMsg({ kind: 'err', text: 'Ник: 3–20 символов, латиница, цифры и «_».' });
      return;
    }
    if (bio.length > 160) {
      setMsg({ kind: 'err', text: 'Описание — не больше 160 символов.' });
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.from('profiles').update({ username: u, favorite_feature: feature, bio: bio.trim() }).eq('id', profile.id).select('*').single();
    setBusy(false);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setProfile(data as Profile);
      setMsg({ kind: 'ok', text: 'Профиль сохранён. Изменения увидит и мод.' });
      onDone();
    }
  };

  return (
    <form className="panel editform" onSubmit={save}>
      <div className="editform__grid">
        <label className="field"><span>Ник</span><input value={username} maxLength={20} onChange={(e) => setUsername(e.target.value)} /></label>
        <label className="field"><span>Любимая функция</span>
          <select value={feature} onChange={(e) => setFeature(e.target.value)}>
            {FAVORITE_FEATURES.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <label className="field editform__bio"><span>О себе · {bio.length}/160</span><input value={bio} maxLength={160} placeholder="Коротко о себе" onChange={(e) => setBio(e.target.value)} /></label>
      </div>
      <button className="btn btn--accent btn--sm" type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
    </form>
  );
}

function AccessTab({ uid, setMsg }: { uid: string; setMsg: (m: Msg) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const makeCode = async () => {
    if (!supabase || busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('create_link_code');
    setBusy(false);
    if (error) {
      setMsg({ kind: 'err', text: ruError(error) });
      return;
    }
    const value = typeof data === 'string' ? data : String((data as { code?: string } | null)?.code || '');
    if (!value) {
      setMsg({ kind: 'err', text: 'Не удалось создать код. Попробуй ещё раз.' });
      return;
    }
    setCode(value);
    setMsg({ kind: 'ok', text: 'Код создан. Введи его в меню мода: Аккаунт → Привязать.' });
  };

  return (
    <div className="ov">
      <div className="panel access">
        <div>
          <span className="kicker">Текущий доступ</span>
          <h2>Полный доступ</h2>
          <p className="muted">Все функции мода KoiVisuals {SITE.version} открыты: HUD 2.0, свечение рук, эффекты боя, атмосфера и косметика. Платных тарифов нет.</p>
        </div>
        <div className="access__id">
          <span>ID аккаунта</span>
          <code>KV-{uid.replace(/-/g, '').slice(0, 8).toUpperCase()}</code>
        </div>
      </div>
      <div className="ov__row">
        <div className="panel">
          <span className="kicker">Связь с модом</span>
          <h3>Код привязки</h3>
          <p className="muted">Одноразовый код на 10 минут. В игре: Right Shift → Аккаунт → «Привязать устройство» → введи код. После этого статистика, косметика и конфиги из мода появятся в профиле.</p>
          {code && <div className="codebox"><code>{code}</code></div>}
          <button type="button" className="btn btn--accent btn--sm" onClick={makeCode} disabled={busy}>{busy ? 'Создаём…' : code ? 'Создать новый код' : 'Создать код для мода'}</button>
        </div>
        <div className="panel">
          <span className="kicker">Как это работает</span>
          <h3>Один аккаунт</h3>
          <p className="muted">Мод и сайт используют одну базу. Вход в моде — по той же почте и паролю, что и на сайте. Ник, любимая функция, статистика и конфиги общие.</p>
        </div>
      </div>
    </div>
  );
}

function FriendsTab({ profile, setProfile, setMsg }: { profile: Profile; setProfile: (p: Profile) => void; setMsg: (m: Msg) => void }) {
  const [list, setList] = useState<Friendship[]>([]);
  const [names, setNames] = useState<Record<string, { username: string; favorite_feature: string }>>({});
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!supabase) return;
    const uid = profile.id;
    const { data, error } = await supabase.from('friendships').select('*').or(`requester_id.eq.${uid},addressee_id.eq.${uid}`).order('created_at', { ascending: false });
    if (error) {
      setMsg({ kind: 'err', text: ruError(error) });
      setLoading(false);
      return;
    }
    const rows = (data as Friendship[]) || [];
    setList(rows);
    const ids = Array.from(new Set(rows.flatMap((r) => [r.requester_id, r.addressee_id]))).filter((id) => id !== uid);
    if (ids.length) {
      const { data: profs } = await supabase.from('profiles').select('id, username, favorite_feature').in('id', ids);
      const map: Record<string, { username: string; favorite_feature: string }> = {};
      (profs || []).forEach((p: { id: string; username: string; favorite_feature: string }) => {
        map[p.id] = { username: p.username, favorite_feature: p.favorite_feature };
      });
      setNames(map);
    } else setNames({});
    setLoading(false);
  }, [profile.id, setMsg]);

  useEffect(() => {
    void load();
  }, [load]);

  const incoming = list.filter((r) => r.status === 'pending' && r.addressee_id === profile.id);
  const outgoing = list.filter((r) => r.status === 'pending' && r.requester_id === profile.id);
  const accepted = list.filter((r) => r.status === 'accepted');

  const sendRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || busy) return;
    const u = cleanUsername(target);
    if (!USERNAME_RE.test(u)) {
      setMsg({ kind: 'err', text: 'Ник: 3–20 символов, латиница, цифры и «_».' });
      return;
    }
    if (u.toLowerCase() === profile.username.toLowerCase()) {
      setMsg({ kind: 'err', text: 'Нельзя добавить самого себя.' });
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc('send_friend_request', { target_username: u });
    setBusy(false);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: `Заявка отправлена: ${u}` });
      setTarget('');
      void load();
    }
  };

  const respond = async (id: string, accept: boolean) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('respond_friend_request', { request_id: id, accept });
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: accept ? 'Заявка принята.' : 'Заявка отклонена.' });
      void load();
    }
  };

  const remove = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.from('friendships').delete().eq('id', id);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: 'Удалено из друзей.' });
      void load();
    }
  };

  const toggleStatus = async () => {
    if (!supabase) return;
    const next = !profile.show_status;
    const { data, error } = await supabase.from('profiles').update({ show_status: next }).eq('id', profile.id).select('*').single();
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setProfile(data as Profile);
      setMsg({ kind: 'ok', text: next ? 'Статус виден друзьям.' : 'Статус скрыт.' });
    }
  };

  const other = (r: Friendship) => (r.requester_id === profile.id ? r.addressee_id : r.requester_id);
  const nameOf = (id: string) => names[id]?.username || 'Игрок';

  return (
    <div className="ov">
      <div className="panel">
        <div className="friends__head">
          <div>
            <span className="kicker">Друзья</span>
            <h2>{accepted.length} в друзьях</h2>
          </div>
          <label className="switch">
            <input type="checkbox" checked={profile.show_status} onChange={toggleStatus} />
            <span className="switch__ui" />
            <span>Показывать мой статус</span>
          </label>
        </div>
        <form className="addfriend" onSubmit={sendRequest}>
          <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Ник игрока" aria-label="Ник игрока" maxLength={21} />
          <button type="submit" className="btn btn--accent btn--sm" disabled={busy}>{busy ? 'Отправляем…' : 'Добавить в друзья'}</button>
        </form>
        <div className="counts">
          <div><b>{accepted.length}</b><span>Друзья</span></div>
          <div><b>{incoming.length}</b><span>Входящие</span></div>
          <div><b>{outgoing.length}</b><span>Исходящие</span></div>
        </div>
      </div>

      {loading ? (
        <div className="panel"><p className="muted">Загружаем список…</p></div>
      ) : (
        <div className="ov__row">
          <div className="panel">
            <span className="kicker">Мои друзья</span>
            {accepted.length === 0 ? <p className="muted">Пока никого. Отправь заявку по нику — человек увидит её и на сайте, и в моде.</p> : (
              <ul className="flist">
                {accepted.map((r) => (
                  <li key={r.id}>
                    <span className="flist__av">{nameOf(other(r)).slice(0, 1).toUpperCase()}</span>
                    <div><b>{nameOf(other(r))}</b><small>{names[other(r)]?.favorite_feature || 'KoiVisuals'}</small></div>
                    <button type="button" className="textlink" onClick={() => remove(r.id)}>Удалить</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="panel">
            <span className="kicker">Заявки</span>
            {incoming.length === 0 && outgoing.length === 0 && <p className="muted">Новых заявок нет.</p>}
            <ul className="flist">
              {incoming.map((r) => (
                <li key={r.id}>
                  <span className="flist__av">{nameOf(r.requester_id).slice(0, 1).toUpperCase()}</span>
                  <div><b>{nameOf(r.requester_id)}</b><small>хочет добавить тебя</small></div>
                  <span className="flist__act">
                    <button type="button" className="mini mini--ok" onClick={() => respond(r.id, true)}>Принять</button>
                    <button type="button" className="mini" onClick={() => respond(r.id, false)}>Отклонить</button>
                  </span>
                </li>
              ))}
              {outgoing.map((r) => (
                <li key={r.id}>
                  <span className="flist__av">{nameOf(r.addressee_id).slice(0, 1).toUpperCase()}</span>
                  <div><b>{nameOf(r.addressee_id)}</b><small>заявка отправлена</small></div>
                  <button type="button" className="textlink" onClick={() => remove(r.id)}>Отменить</button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function ConfigsTab({ uid, setMsg }: { uid: string; setMsg: (m: Msg) => void }) {
  const [items, setItems] = useState<CloudConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('cloud_configs').select('*').eq('user_id', uid).order('updated_at', { ascending: false });
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else setItems((data as CloudConfig[]) || []);
    setLoading(false);
  }, [uid, setMsg]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || busy) return;
    const n = name.trim();
    if (n.length < 1 || n.length > 40) {
      setMsg({ kind: 'err', text: 'Название конфига: от 1 до 40 символов.' });
      return;
    }
    if (items.length >= 40) {
      setMsg({ kind: 'err', text: 'Достигнут лимит: 40 конфигов.' });
      return;
    }
    setBusy(true);
    const { error } = await supabase.from('cloud_configs').insert({ user_id: uid, name: n, payload: { name: n, version: SITE.version, source: 'site' } });
    setBusy(false);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: `Конфиг «${n}» создан.` });
      setName('');
      void load();
    }
  };

  const rename = async (c: CloudConfig) => {
    if (!supabase) return;
    const next = window.prompt('Новое название конфига', c.name)?.trim();
    if (!next) return;
    if (next.length > 40) {
      setMsg({ kind: 'err', text: 'Название — не больше 40 символов.' });
      return;
    }
    const { error } = await supabase.from('cloud_configs').update({ name: next, updated_at: new Date().toISOString() }).eq('id', c.id);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: 'Конфиг переименован.' });
      void load();
    }
  };

  const remove = async (c: CloudConfig) => {
    if (!supabase) return;
    if (!window.confirm(`Удалить конфиг «${c.name}»?`)) return;
    const { error } = await supabase.from('cloud_configs').delete().eq('id', c.id);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: 'Конфиг удалён.' });
      void load();
    }
  };

  const copy = async (c: CloudConfig) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(c.payload ?? {}, null, 2));
      setMsg({ kind: 'ok', text: `JSON конфига «${c.name}» скопирован.` });
    } catch {
      setMsg({ kind: 'err', text: 'Не удалось скопировать. Разреши доступ к буферу обмена.' });
    }
  };

  return (
    <div className="ov">
      <div className="panel">
        <div className="friends__head">
          <div>
            <span className="kicker">Облачные конфиги</span>
            <h2>{items.length} / 40</h2>
          </div>
        </div>
        <form className="addfriend" onSubmit={add}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название конфига" aria-label="Название конфига" maxLength={40} />
          <button type="submit" className="btn btn--accent btn--sm" disabled={busy}>{busy ? 'Создаём…' : 'Создать конфиг'}</button>
        </form>
        <p className="muted note">Конфиг из мода попадает сюда автоматически: Right Shift → Конфиги → кнопка облака на карточке. Здесь его можно переименовать, удалить или скопировать JSON.</p>
      </div>
      <div className="panel">
        {loading ? <p className="muted">Загружаем конфиги…</p> : items.length === 0 ? (
          <p className="muted">Облачных конфигов пока нет. Создай первый на сайте или отправь конфиг из мода.</p>
        ) : (
          <ul className="cfglist">
            {items.map((c) => (
              <li key={c.id}>
                <div>
                  <b>{c.name}</b>
                  <small>обновлён {fmtDate(c.updated_at)}</small>
                </div>
                <span className="flist__act">
                  <button type="button" className="mini" onClick={() => copy(c)}>JSON</button>
                  <button type="button" className="mini" onClick={() => rename(c)}>Переименовать</button>
                  <button type="button" className="mini mini--danger" onClick={() => remove(c)}>Удалить</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
