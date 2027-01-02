import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { asset, FAVORITE_FEATURES, SITE } from '../data/site';
import { AUTH_BOOT_KEY, authRedirect, ruError, supabase, supabaseReady, USERNAME_RE, type CloudConfig, type Friendship, type Profile } from '../lib/supabase';

type Tab = 'overview' | 'access' | 'friends' | 'configs' | 'admin';
type AuthMode = 'signup' | 'signin' | 'reset';
type Msg = { kind: 'ok' | 'err' | 'info'; text: string } | null;

const MEDIA_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

/** Crops/compresses an uploaded image in the browser so uploads stay small. */
async function processMedia(file: File, kind: 'avatar' | 'banner'): Promise<{ blob: Blob; ext: string }> {
  const bitmap = await createImageBitmap(file);
  const tw = kind === 'avatar' ? 512 : 1600;
  const th = kind === 'avatar' ? 512 : 500;
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  const scale = Math.max(tw / bitmap.width, th / bitmap.height);
  const sw = tw / scale;
  const sh = th / scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, tw, th);
  bitmap.close?.();
  const encode = (type: string, q: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));
  let blob = await encode('image/webp', kind === 'avatar' ? 0.9 : 0.84);
  if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg', 0.88);
  for (const q of [0.72, 0.6, 0.5]) {
    if (blob && blob.size <= 1_900_000) break;
    blob = await encode('image/jpeg', q);
  }
  if (!blob) throw new Error('encode');
  if (blob.size > 1_900_000) throw new Error('too_large');
  return { blob, ext: MEDIA_EXT[blob.type] || 'jpg' };
}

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
  const [isOwner, setIsOwner] = useState(false);
  const [uploading, setUploading] = useState<'avatar' | 'banner' | null>(null);
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    void supabase.rpc('is_koi_owner').then(({ data }) => {
      if (alive) setIsOwner(data === true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const uploadMedia = async (kind: 'avatar' | 'banner', file: File | undefined) => {
    if (!supabase || !profile || !file || uploading) return;
    if (!MEDIA_EXT[file.type]) {
      setMsg({ kind: 'err', text: 'Поддерживаются только PNG, JPG и WebP.' });
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setMsg({ kind: 'err', text: 'Исходный файл больше 12 МБ.' });
      return;
    }
    setUploading(kind);
    setMsg({ kind: 'info', text: kind === 'avatar' ? 'Загружаем аватар…' : 'Загружаем баннер…' });
    let path = '';
    try {
      const { blob, ext } = await processMedia(file, kind);
      path = `${profile.id}/${kind}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('koi-media').upload(path, blob, {
        contentType: blob.type,
        cacheControl: '31536000',
        upsert: false,
      });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('koi-media').getPublicUrl(path);
      const { data, error } = await supabase.rpc('set_profile_media', { p_kind: kind, p_url: pub.publicUrl });
      if (error) {
        await supabase.storage.from('koi-media').remove([path]);
        path = '';
        throw error;
      }
      const prevUrl = kind === 'avatar' ? profile.avatar_url : profile.banner_url;
      const saved = data as { avatar_url: string | null; banner_url: string | null } | null;
      setProfile({ ...profile, avatar_url: saved?.avatar_url ?? profile.avatar_url, banner_url: saved?.banner_url ?? profile.banner_url });
      setMsg({
        kind: 'ok',
        text: kind === 'avatar' ? 'Аватар обновлён. Он сохранился в профиле и доступен моду.' : 'Баннер обновлён. Он сохранился в профиле и доступен моду.',
      });
      if (prevUrl && prevUrl !== pub.publicUrl) {
        const oldPath = decodeURIComponent(prevUrl.split('/koi-media/')[1] || '');
        if (oldPath) void supabase.storage.from('koi-media').remove([oldPath]);
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setMsg({
        kind: 'err',
        text: raw === 'too_large' || raw === 'encode' ? 'Не удалось сжать картинку — попробуй файл поменьше.' : ruError(err),
      });
    } finally {
      setUploading(null);
      if (avatarInput.current) avatarInput.current.value = '';
      if (bannerInput.current) bannerInput.current.value = '';
    }
  };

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
          <div className={`profile__banner${profile?.banner_url ? ' has-image' : ''}`}>
            {profile?.banner_url ? (
              <img key={profile.banner_url} className="profile__banner-img" src={profile.banner_url} alt="Баннер профиля" />
            ) : (
              <span className="profile__banner-decor" aria-hidden="true" />
            )}
            <button
              type="button"
              className="profile__banner-btn"
              onClick={() => bannerInput.current?.click()}
              disabled={uploading !== null || !profile}
            >
              {uploading === 'banner' ? 'Загрузка…' : profile?.banner_url ? 'Заменить баннер' : 'Загрузить баннер'}
            </button>
            <input
              ref={bannerInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="visually-hidden"
              onChange={(e) => void uploadMedia('banner', e.target.files?.[0])}
            />
          </div>
          <div className="profile__main">
            <div className="profile__avatar-wrap">
              <div className="profile__avatar">
                <img key={profile?.avatar_url || 'logo'} src={profile?.avatar_url || asset('logo-192.png')} alt={`Аватар ${profile?.username || 'KoiVisuals'}`} width={112} height={112} />
              </div>
              <button
                type="button"
                className="profile__avatar-btn"
                onClick={() => avatarInput.current?.click()}
                disabled={uploading !== null || !profile}
              >
                {uploading === 'avatar' ? '…' : 'Фото'}
              </button>
              <input
                ref={avatarInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="visually-hidden"
                onChange={(e) => void uploadMedia('avatar', e.target.files?.[0])}
              />
            </div>
            <div className="profile__who">
              <div className="profile__name">
                <h1>{profile?.username || '…'}</h1>
                <span className="badge">Пользователь</span>
                <span className="badge badge--mono">{badgeId}</span>
                <span className="badge badge--accent">Аккаунт KoiVisuals</span>
                {isOwner && <span className="badge badge--owner">Владелец</span>}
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
              ...(isOwner ? ([['admin', 'Админка']] as [Tab, string][]) : []),
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => { setTab(id); setMsg(null); }}>
              {label}
            </button>
          ))}
          <button type="button" className="ptabs__out" onClick={signOut}>Выйти</button>
        </div>

        {msg && <p key={msg.text} className={`msg msg--${msg.kind}`} role="status">{msg.text}</p>}

        <div className="tabview" key={tab}>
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

        {tab === 'admin' && isOwner && <AdminTab setMsg={setMsg} ownerId={uid} />}
        </div>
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

type AdminUser = {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  banned: boolean;
  username: string | null;
  plan: 'free' | 'premium' | null;
  favorite_feature: string | null;
  bio: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  show_status: boolean | null;
  play_seconds: number;
  sessions: number;
  client_version: string | null;
  last_game: string | null;
  last_launch_at: string | null;
  configs: number;
};

type AdminData = {
  stats: { users: number; confirmed: number; premium: number; configs: number; friendships: number; banned: number };
  users: AdminUser[];
};

type AdminConfig = { id: string; name: string; updated_at: string; payload: Record<string, unknown> };
type SiteSettings = { announcement: string; announcement_active: boolean };
type AuditEntry = {
  id: number;
  action: string;
  target_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
  actor_email: string | null;
};
type EditUserForm = {
  username: string;
  bio: string;
  favorite: string;
  plan: 'free' | 'premium';
  showStatus: boolean;
  avatarUrl: string;
  bannerUrl: string;
};
type CfgEdit = { id: string | null; name: string; payload: string };

const AUDIT_LABELS: Record<string, string> = {
  update_user: 'Изменён профиль',
  delete_user: 'Удалён аккаунт',
  add_config: 'Добавлен конфиг',
  update_config: 'Изменён конфиг',
  delete_config: 'Удалён конфиг',
  site_settings: 'Объявление на сайте',
  set_plan: 'Изменён тариф',
  set_ban: 'Блокировка',
};

function AdminTab({ setMsg, ownerId }: { setMsg: (m: Msg) => void; ownerId: string }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [openUser, setOpenUser] = useState<AdminUser | null>(null);
  const [configs, setConfigs] = useState<AdminConfig[] | null>(null);
  const [viewCfg, setViewCfg] = useState<AdminConfig | null>(null);
  const [cfgEdit, setCfgEdit] = useState<CfgEdit | null>(null);
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [editForm, setEditForm] = useState<EditUserForm | null>(null);
  const [site, setSite] = useState<SiteSettings | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [siteBusy, setSiteBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [ov, st, au] = await Promise.all([
      supabase.rpc('admin_overview'),
      supabase.from('site_settings').select('announcement,announcement_active').eq('id', 1).maybeSingle(),
      supabase.rpc('admin_audit_log', { p_limit: 60 }),
    ]);
    if (ov.error) {
      setMsg({ kind: 'err', text: ruError(ov.error) });
    } else {
      setData(ov.data as AdminData);
    }
    if (st.data) {
      const s = st.data as SiteSettings;
      setSite({ announcement: s.announcement || '', announcement_active: Boolean(s.announcement_active) });
    }
    if (Array.isArray(au.data)) setAudit(au.data as AuditEntry[]);
    setLoading(false);
  }, [setMsg]);

  useEffect(() => {
    void load();
  }, [load]);

  const reloadConfigs = async (userId: string) => {
    if (!supabase) return;
    const { data: d, error } = await supabase.rpc('admin_user_configs', { p_user: userId });
    if (error) {
      setMsg({ kind: 'err', text: ruError(error) });
      setConfigs([]);
    } else {
      setConfigs((d as AdminConfig[]) || []);
    }
  };

  const toggleBan = async (u: AdminUser) => {
    if (!supabase || busy) return;
    if (!u.banned && !window.confirm(`Заблокировать ${u.username || u.email}? Пользователь не сможет входить, пока ты не снимешь блокировку.`)) return;
    setBusy(u.id);
    const { error } = await supabase.rpc('admin_set_ban', { p_user: u.id, p_banned: !u.banned });
    setBusy(null);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: u.banned ? 'Пользователь разблокирован.' : 'Пользователь заблокирован.' });
      void load();
    }
  };

  const togglePlan = async (u: AdminUser) => {
    if (!supabase || busy) return;
    const next = u.plan === 'premium' ? 'free' : 'premium';
    setBusy(u.id);
    const { error } = await supabase.rpc('admin_set_plan', { p_user: u.id, p_plan: next });
    setBusy(null);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: next === 'premium' ? 'Выдан Премиум.' : 'Премиум снят.' });
      void load();
    }
  };

  const openConfigs = async (u: AdminUser) => {
    if (!supabase) return;
    setOpenUser(u);
    setConfigs(null);
    setViewCfg(null);
    setCfgEdit(null);
    await reloadConfigs(u.id);
  };

  const startEditUser = (u: AdminUser) => {
    setEditUser(u);
    setEditForm({
      username: u.username || '',
      bio: u.bio || '',
      favorite: u.favorite_feature || '',
      plan: u.plan === 'premium' ? 'premium' : 'free',
      showStatus: u.show_status !== false,
      avatarUrl: u.avatar_url || '',
      bannerUrl: u.banner_url || '',
    });
  };

  const saveUser = async () => {
    if (!supabase || !editUser || !editForm || busy) return;
    if (!USERNAME_RE.test(editForm.username.trim())) {
      setMsg({ kind: 'err', text: 'Ник: 3–20 латинских букв, цифр или _.' });
      return;
    }
    setBusy(editUser.id);
    const { error } = await supabase.rpc('admin_update_user', {
      p_user: editUser.id,
      p_username: editForm.username.trim(),
      p_bio: editForm.bio,
      p_favorite: editForm.favorite,
      p_plan: editForm.plan,
      p_show_status: editForm.showStatus,
      p_avatar_url: editForm.avatarUrl.trim() || null,
      p_banner_url: editForm.bannerUrl.trim() || null,
    });
    setBusy(null);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: 'Профиль обновлён.' });
      setEditUser(null);
      setEditForm(null);
      void load();
    }
  };

  const deleteUser = async (u: AdminUser) => {
    if (!supabase || busy) return;
    if (!window.confirm(`Удалить аккаунт ${u.username || u.email}? Профиль, конфиги и вход будут удалены безвозвратно.`)) return;
    setBusy(u.id);
    const { error } = await supabase.rpc('admin_delete_user', { p_user: u.id });
    setBusy(null);
    if (error) {
      setMsg({ kind: 'err', text: ruError(error) });
      return;
    }
    setMsg({ kind: 'ok', text: 'Аккаунт удалён.' });
    if (editUser?.id === u.id) {
      setEditUser(null);
      setEditForm(null);
    }
    if (openUser?.id === u.id) {
      setOpenUser(null);
      setConfigs(null);
      setViewCfg(null);
      setCfgEdit(null);
    }
    void load();
  };

  const startAddCfg = () => {
    if (!openUser) return;
    setViewCfg(null);
    setCfgEdit({ id: null, name: '', payload: '{\n  \n}' });
  };

  const startEditCfg = (c: AdminConfig) => {
    setViewCfg(null);
    setCfgEdit({ id: c.id, name: c.name, payload: JSON.stringify(c.payload, null, 2) });
  };

  const saveCfg = async () => {
    if (!supabase || !openUser || !cfgEdit || busy) return;
    const name = cfgEdit.name.trim();
    if (name.length < 1 || name.length > 60) {
      setMsg({ kind: 'err', text: 'Название конфига: от 1 до 60 символов.' });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(cfgEdit.payload || '{}');
    } catch {
      setMsg({ kind: 'err', text: 'JSON некорректен — проверь скобки, кавычки и запятые.' });
      return;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      setMsg({ kind: 'err', text: 'JSON конфига должен быть объектом { ... }.' });
      return;
    }
    setBusy('cfg');
    const { error } = cfgEdit.id
      ? await supabase.rpc('admin_update_config', { p_id: cfgEdit.id, p_name: name, p_payload: parsed })
      : await supabase.rpc('admin_add_config', { p_user: openUser.id, p_name: name, p_payload: parsed });
    setBusy(null);
    if (error) {
      setMsg({ kind: 'err', text: ruError(error) });
      return;
    }
    setMsg({ kind: 'ok', text: cfgEdit.id ? 'Конфиг обновлён.' : 'Конфиг добавлен.' });
    setCfgEdit(null);
    await reloadConfigs(openUser.id);
    void load();
  };

  const deleteCfg = async (c: AdminConfig) => {
    if (!supabase || !openUser || busy) return;
    if (!window.confirm(`Удалить конфиг «${c.name}»?`)) return;
    setBusy('cfg');
    const { error } = await supabase.rpc('admin_delete_config', { p_id: c.id });
    setBusy(null);
    if (error) {
      setMsg({ kind: 'err', text: ruError(error) });
      return;
    }
    setMsg({ kind: 'ok', text: 'Конфиг удалён.' });
    if (viewCfg?.id === c.id) setViewCfg(null);
    if (cfgEdit?.id === c.id) setCfgEdit(null);
    await reloadConfigs(openUser.id);
    void load();
  };

  const saveSite = async () => {
    if (!supabase || !site || siteBusy) return;
    if (site.announcement.length > 500) {
      setMsg({ kind: 'err', text: 'Объявление длиннее 500 символов.' });
      return;
    }
    setSiteBusy(true);
    const { error } = await supabase.rpc('admin_set_site_settings', {
      p_announcement: site.announcement,
      p_active: site.announcement_active,
    });
    setSiteBusy(false);
    if (error) setMsg({ kind: 'err', text: ruError(error) });
    else {
      setMsg({ kind: 'ok', text: site.announcement_active && site.announcement.trim() ? 'Объявление опубликовано на сайте.' : 'Настройки сайта сохранены.' });
      void load();
    }
  };

  const q = query.trim().toLowerCase();
  const users = (data?.users || []).filter(
    (u) => !q || (u.username || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q) || u.id.toLowerCase().includes(q),
  );
  const statsList = data
    ? [
        { k: 'Всего аккаунтов', v: String(data.stats.users) },
        { k: 'Почта подтверждена', v: String(data.stats.confirmed) },
        { k: 'Премиум', v: String(data.stats.premium) },
        { k: 'Облачных конфигов', v: String(data.stats.configs) },
        { k: 'Дружб', v: String(data.stats.friendships) },
        { k: 'Заблокировано', v: String(data.stats.banned) },
      ]
    : [];

  return (
    <div className="ov admin">
      <div className="panel admin__head">
        <div>
          <span className="kicker">Только владелец</span>
          <h2>Админка KoiVisuals</h2>
          <p className="muted">Полный доступ к сайту. Права проверяются на сервере по ID владельца: у других аккаунтов этой вкладки нет, а вызовы админки база отклоняет.</p>
        </div>
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => { setLoading(true); void load(); }}>Обновить</button>
      </div>

      {loading && !data ? (
        <div className="panel"><p className="muted">Загружаем данные…</p></div>
      ) : data ? (
        <>
          <div className="panel">
            <div className="friends__head">
              <div>
                <span className="kicker">Сайт</span>
                <h2>Объявление на всех страницах</h2>
              </div>
            </div>
            {site ? (
              <div className="adminform">
                <label className="field">
                  Текст объявления (до 500 символов)
                  <textarea
                    value={site.announcement}
                    maxLength={500}
                    placeholder="Например: Сегодня вышло обновление 2.0.5 — подробности в Discord."
                    onChange={(e) => setSite({ ...site, announcement: e.target.value })}
                  />
                </label>
                <label className="adminform__check">
                  <input type="checkbox" checked={site.announcement_active} onChange={(e) => setSite({ ...site, announcement_active: e.target.checked })} />
                  Показывать объявление внизу сайта
                </label>
                <div className="admin__actions">
                  <button type="button" className="btn btn--sm btn--accent" disabled={siteBusy} onClick={() => void saveSite()}>
                    {siteBusy ? 'Сохраняем…' : 'Опубликовать'}
                  </button>
                  <span className="muted admin__hint">{site.announcement.length}/500 · видят все посетители, пока не закроют</span>
                </div>
              </div>
            ) : (
              <p className="muted">Загружаем настройки…</p>
            )}
          </div>

          <div className="tiles admin__tiles">
            {statsList.map((s) => (
              <div className="tile" key={s.k}>
                <span>{s.k}</span>
                <b>{s.v}</b>
              </div>
            ))}
          </div>

          <div className="panel">
            <div className="friends__head">
              <div>
                <span className="kicker">Пользователи</span>
                <h2>{users.length} из {data.users.length}</h2>
              </div>
              <input
                className="admin__search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск: ник, почта, ID"
                aria-label="Поиск пользователей"
              />
            </div>
            {users.length === 0 ? (
              <p className="muted">Никого не найдено.</p>
            ) : (
              <ul className="adminlist">
                {users.map((u) => (
                  <li key={u.id}>
                    <img className="adminlist__av" src={u.avatar_url || asset('logo-192.png')} alt="" width={44} height={44} />
                    <div className="adminlist__who">
                      <div className="adminlist__name">
                        <b>{u.username || 'Без ника'}</b>
                        {u.id === ownerId && <span className="badge badge--owner">Ты</span>}
                        <span className={`badge${u.banned ? ' badge--danger' : u.plan === 'premium' ? ' badge--accent' : ''}`}>
                          {u.banned ? 'Заблокирован' : u.plan === 'premium' ? 'Премиум' : 'Обычный'}
                        </span>
                        {!u.email_confirmed_at && <span className="badge">Почта не подтверждена</span>}
                      </div>
                      <small>{u.email || '—'} · регистрация {fmtDate(u.created_at)} · вход {u.last_sign_in_at ? fmtDate(u.last_sign_in_at) : '—'} · конфигов {u.configs}</small>
                      <small>
                        ID {u.id} · в игре {fmtPlay(u.play_seconds)} · сессий {u.sessions}
                        {u.client_version ? ` · клиент ${u.client_version}` : ''}
                        {u.favorite_feature ? ` · любит «${u.favorite_feature}»` : ''}
                      </small>
                    </div>
                    <div className="adminlist__act">
                      <button type="button" className="mini" onClick={() => void openConfigs(u)}>Конфиги</button>
                      <button type="button" className="mini" onClick={() => startEditUser(u)}>Изменить</button>
                      {u.id !== ownerId && (
                        <button type="button" className="mini" onClick={() => void togglePlan(u)} disabled={busy === u.id}>
                          {u.plan === 'premium' ? 'Снять премиум' : 'Дать премиум'}
                        </button>
                      )}
                      {u.id !== ownerId && (
                        <button
                          type="button"
                          className={`mini${u.banned ? ' mini--ok' : ' mini--danger'}`}
                          onClick={() => void toggleBan(u)}
                          disabled={busy === u.id}
                        >
                          {u.banned ? 'Разблокировать' : 'Заблокировать'}
                        </button>
                      )}
                      {u.id !== ownerId && (
                        <button type="button" className="mini mini--danger" onClick={() => void deleteUser(u)} disabled={busy === u.id}>
                          Удалить
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {editUser && editForm && (
            <div className="panel">
              <div className="friends__head">
                <div>
                  <span className="kicker">Редактирование профиля</span>
                  <h2>{editUser.username || editUser.email}</h2>
                </div>
                <button type="button" className="mini" onClick={() => { setEditUser(null); setEditForm(null); }}>Закрыть</button>
              </div>
              <div className="adminform">
                <div className="adminform__row">
                  <label className="field">
                    Ник
                    <input value={editForm.username} maxLength={20} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} />
                  </label>
                  <label className="field">
                    Тариф
                    <select value={editForm.plan} onChange={(e) => setEditForm({ ...editForm, plan: e.target.value as 'free' | 'premium' })}>
                      <option value="free">Обычный</option>
                      <option value="premium">Премиум</option>
                    </select>
                  </label>
                </div>
                <label className="field">
                  Любимая функция
                  <input value={editForm.favorite} maxLength={80} onChange={(e) => setEditForm({ ...editForm, favorite: e.target.value })} />
                </label>
                <label className="field">
                  О себе
                  <textarea value={editForm.bio} maxLength={600} onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })} />
                </label>
                <div className="adminform__row">
                  <label className="field">
                    Ссылка на аватар
                    <input value={editForm.avatarUrl} placeholder="https://…/koi-media/…/avatar-….webp" onChange={(e) => setEditForm({ ...editForm, avatarUrl: e.target.value })} />
                  </label>
                  <label className="field">
                    Ссылка на баннер
                    <input value={editForm.bannerUrl} placeholder="https://…/koi-media/…/banner-….webp" onChange={(e) => setEditForm({ ...editForm, bannerUrl: e.target.value })} />
                  </label>
                </div>
                <label className="adminform__check">
                  <input type="checkbox" checked={editForm.showStatus} onChange={(e) => setEditForm({ ...editForm, showStatus: e.target.checked })} />
                  Показывать статус «В сети»
                </label>
                <div className="admin__actions">
                  <button type="button" className="btn btn--sm btn--accent" disabled={busy === editUser.id} onClick={() => void saveUser()}>
                    {busy === editUser.id ? 'Сохраняем…' : 'Сохранить'}
                  </button>
                  <button type="button" className="btn btn--sm btn--ghost" onClick={() => { setEditUser(null); setEditForm(null); }}>Отмена</button>
                </div>
              </div>
            </div>
          )}

          {openUser && (
            <div className="panel">
              <div className="friends__head">
                <div>
                  <span className="kicker">Облачные конфиги</span>
                  <h2>{openUser.username || openUser.email}</h2>
                </div>
                <div className="admin__actions">
                  <button type="button" className="mini mini--ok" onClick={startAddCfg}>Добавить конфиг</button>
                  <button type="button" className="mini" onClick={() => { setOpenUser(null); setConfigs(null); setViewCfg(null); setCfgEdit(null); }}>Закрыть</button>
                </div>
              </div>
              {configs === null ? (
                <p className="muted">Загружаем конфиги…</p>
              ) : configs.length === 0 ? (
                <p className="muted">У этого пользователя пока нет облачных конфигов.</p>
              ) : (
                <ul className="cfglist">
                  {configs.map((c) => (
                    <li key={c.id}>
                      <div><b>{c.name}</b><small>обновлён {fmtDate(c.updated_at)}</small></div>
                      <span className="admin__cfgact">
                        <button type="button" className="mini" onClick={() => setViewCfg(viewCfg?.id === c.id ? null : c)}>JSON</button>
                        <button type="button" className="mini" onClick={() => startEditCfg(c)}>Изменить</button>
                        <button type="button" className="mini mini--danger" onClick={() => void deleteCfg(c)} disabled={busy === 'cfg'}>Удалить</button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {viewCfg && <pre className="jsonview">{JSON.stringify(viewCfg.payload, null, 2)}</pre>}
              {cfgEdit && (
                <div className="adminform">
                  <label className="field">
                    Название конфига
                    <input value={cfgEdit.name} maxLength={60} placeholder="Например: PvP" onChange={(e) => setCfgEdit({ ...cfgEdit, name: e.target.value })} />
                  </label>
                  <label className="field">
                    JSON конфига (объект, до 64 КБ)
                    <textarea value={cfgEdit.payload} spellCheck={false} onChange={(e) => setCfgEdit({ ...cfgEdit, payload: e.target.value })} />
                  </label>
                  <div className="admin__actions">
                    <button type="button" className="btn btn--sm btn--accent" disabled={busy === 'cfg'} onClick={() => void saveCfg()}>
                      {busy === 'cfg' ? 'Сохраняем…' : cfgEdit.id ? 'Сохранить конфиг' : 'Добавить конфиг'}
                    </button>
                    <button type="button" className="btn btn--sm btn--ghost" onClick={() => setCfgEdit(null)}>Отмена</button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="panel">
            <div className="friends__head">
              <div>
                <span className="kicker">Журнал действий</span>
                <h2>Последние действия админки</h2>
              </div>
              <span className="muted admin__hint">Хранятся последние 300 записей</span>
            </div>
            {audit.length === 0 ? (
              <p className="muted">Пока пусто — здесь появятся твои действия в админке.</p>
            ) : (
              <ul className="auditlist">
                {audit.map((a) => (
                  <li key={a.id}>
                    <b>{AUDIT_LABELS[a.action] || a.action}</b>
                    {a.actor_email && <span className="muted">{a.actor_email}</span>}
                    {a.target_id && <code>{a.target_id.slice(0, 8)}</code>}
                    {a.details && Object.keys(a.details).length > 0 && <span className="muted">{JSON.stringify(a.details)}</span>}
                    <small>{fmtDate(a.created_at)}</small>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : (
        <div className="panel">
          <p className="muted">Нет данных.</p>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => { setLoading(true); void load(); }}>Повторить</button>
        </div>
      )}
    </div>
  );
}
