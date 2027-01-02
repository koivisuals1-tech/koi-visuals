import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) || '').trim().replace(/\/+$/, '');
const anon = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '').trim();

/** Only the public anon key is ever shipped to the browser. All data is protected by RLS. */
export const supabaseReady = Boolean(url && anon && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url));

export const supabase: SupabaseClient | null = supabaseReady
  ? createClient(url, anon, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: 'implicit',
      },
    })
  : null;

/**
 * Where Supabase should send the user after confirming email / resetting password.
 * No hash here: tokens arrive in the URL fragment and main.tsx hands them to
 * the account page. This works even when the email link is opened in another browser.
 */
export function authRedirect(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export const AUTH_BOOT_KEY = 'koi-auth-boot';

/** Short Russian messages, never exposing raw backend details. */
export function ruError(err: unknown): string {
  const raw = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : '';
  const msg = raw.toLowerCase();
  if (msg.includes('invalid login credentials')) return 'Неверная почта или пароль.';
  if (msg.includes('email not confirmed')) return 'Почта ещё не подтверждена. Открой ссылку из письма.';
  if (msg.includes('user already registered') || msg.includes('already been registered')) return 'Эта почта уже зарегистрирована. Войди или сбрось пароль.';
  if (msg.includes('password should be at least')) return 'Пароль слишком короткий — нужно минимум 8 символов.';
  if (msg.includes('unable to validate email') || msg.includes('invalid email')) return 'Проверь адрес почты.';
  if (msg.includes('rate limit') || msg.includes('too many') || msg.includes('over_email_send_rate_limit')) return 'Слишком много попыток. Подожди пару минут.';
  if (msg.includes('failed to fetch') || msg.includes('network')) return 'Нет связи с сервером. Проверь интернет и попробуй снова.';
  if (msg.includes('same password')) return 'Новый пароль совпадает со старым.';
  if (msg.includes('weak') || msg.includes('pwned')) return 'Пароль слишком простой. Придумай другой.';
  if (msg.includes('signups not allowed')) return 'Регистрация сейчас закрыта.';
  if (msg.includes('username_taken')) return 'Этот ник уже занят.';
  if (msg.includes('bad_username')) return 'Ник: 3–20 латинских букв, цифр или _.';
  if (msg.includes('username')) return 'Этот ник уже занят или не подходит.';
  if (msg.includes('payload_too_large')) return 'JSON конфига больше 64 КБ.';
  if (msg.includes('bad_name')) return 'Название конфига: от 1 до 60 символов.';
  if (msg.includes('bad_announcement')) return 'Объявление длиннее 500 символов.';
  if (msg.includes('config_not_found')) return 'Конфиг не найден — обнови список.';
  if (msg.includes('payload too large') || msg.includes('exceeded the maximum allowed size')) return 'Файл слишком большой — максимум 2 МБ.';
  if (msg.includes('mime type') || msg.includes('invalid_mime')) return 'Поддерживаются только PNG, JPG и WebP.';
  if (msg.includes('not_allowed')) return 'Недостаточно прав.';
  if (msg.includes('cannot_ban_owner')) return 'Владельца нельзя заблокировать.';
  if (msg.includes('cannot_delete_owner')) return 'Владельца нельзя удалить.';
  if (msg.includes('bad_plan')) return 'Недопустимый тариф.';
  if (msg.includes('user_not_found')) return 'Пользователь не найден.';
  if (msg.includes('bad_media_url') || msg.includes('row-level security') || msg.includes('policy')) return 'Не удалось сохранить файл. Попробуй ещё раз.';
  return 'Не получилось. Попробуй ещё раз чуть позже.';
}

export type Profile = {
  id: string;
  username: string;
  favorite_feature: string;
  bio: string;
  show_status: boolean;
  plan: string;
  play_seconds: number;
  sessions: number;
  first_launch_at: string | null;
  last_launch_at: string | null;
  client_version: string | null;
  last_game: string | null;
  equipped: Record<string, string> | null;
  avatar_url: string | null;
  banner_url: string | null;
  created_at: string;
};

export type CloudConfig = {
  id: string;
  user_id: string;
  name: string;
  payload: Record<string, unknown>;
  updated_at: string;
};

export type Friendship = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted';
  created_at: string;
  requester?: { username: string; favorite_feature: string } | null;
  addressee?: { username: string; favorite_feature: string } | null;
};

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
