export const SITE = {
  name: 'Koi Visuals',
  version: '2.0.4',
  jarFile: 'koi-visuals-2.0.4.jar',
  jarSize: '122,8 МБ',
  jarBytes: 122750888,
  sha256: 'F927C44C084509416DD9F412805590B6435BD106BF540585A598AFF2D6B87730',
  sha256Short: 'F927C44C…6B87730',
  minecraft: '1.21.11',
  fabricLoader: '0.18+',
  java: '21',
  discord: 'https://discord.gg/cCnTueEJ2Q',
  repo: 'https://github.com/koivisuals1-tech/koi-visuals',
  release: 'https://github.com/koivisuals1-tech/koi-visuals/releases/download/v2.0.4/koi-visuals-2.0.4.jar',
  releasePage: 'https://github.com/koivisuals1-tech/koi-visuals/releases/tag/v2.0.4',
  siteUrl: 'https://koivisuals1-tech.github.io/koi-visuals/',
} as const;

export const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`;

export type Season = 'day' | 'night' | 'sakura' | 'winter';

export type SeasonDef = {
  id: Season;
  label: string;
  next: Season;
  accent: string;
  accentHi: string;
  accentInk: string;
};

export const SEASONS: Record<Season, SeasonDef> = {
  day: { id: 'day', label: 'День', next: 'night', accent: '#ff5a4e', accentHi: '#ff8178', accentInk: '#1b0705' },
  night: { id: 'night', label: 'Ночь', next: 'sakura', accent: '#8fb2ff', accentHi: '#aec8ff', accentInk: '#081226' },
  sakura: { id: 'sakura', label: 'Сакура', next: 'winter', accent: '#ff80b3', accentHi: '#ffa3c9', accentInk: '#260817' },
  winter: { id: 'winter', label: 'Зима', next: 'day', accent: '#86d9ea', accentHi: '#a9e6f2', accentInk: '#062026' },
};

export const SEASON_ORDER: Season[] = ['day', 'night', 'sakura', 'winter'];

/** Facts shown when a koi is clicked. All describe real mod 2.0.4 features. */
export const FISH_FACTS = [
  'HUD 2.0: 11 панелей — от брони и зелий до миникарты и компаса.',
  'В редакторе HUD четыре темы и свой акцент — Right Shift → HUD → «Редактор HUD».',
  'Свечение рук работает по глубине кадра и не просвечивает через стены.',
  'Пять режимов свечения рук: поток, пламя, пульс, энергия и статика. F5 выключает эффект.',
  'Эффекты боя: частицы удара, цифры урона, следы взмаха и снарядов, маркеры цели.',
  'Эффект тотема и метки попадания включаются отдельно в разделе PvP.',
  'Атмосфера: туман, небо, время суток, подсветка блоков и плавные анимации чанков.',
  'Косметика: плащи, крылья, рюкзаки и головные уборы для персонажа.',
  'Fabric API и все библиотеки уже внутри JAR — отдельно скачивать ничего не нужно.',
  'Мод работает на Fabric 1.21.11, Java 21, Fabric Loader 0.18+.',
  'Меню мода открывается Right Shift, а закрывается по Esc.',
  'Пять быстрых кликов по одному карпу делают его золотым. Проверь.',
];

export type FeatureDef = {
  id: string;
  title: string;
  lead: string;
  text: string;
  points: string[];
};

export const FEATURES: FeatureDef[] = [
  {
    id: 'hud',
    title: 'HUD 2.0',
    lead: '11 панелей, 4 темы и редактор прямо в игре.',
    text: 'Включи нужные панели, перетащи мышью, выбери тему и акцент. Всё сохраняется в конфиге и остаётся между запусками.',
    points: ['Островок, Зелья, Броня, Таргет, WASD', 'Координаты, Кулдауны, Инвентарь', 'Миникарта, Компас, Сессия', 'Размер, скругление и прозрачность'],
  },
  {
    id: 'glow',
    title: 'Свечение рук',
    lead: 'Рука и предмет светятся из глубины кадра.',
    text: 'Эффект строится по буферу глубины: свечение не проходит сквозь стены и работает на зачарованных предметах.',
    points: ['Поток, пламя, пульс, энергия, статика', 'F5 выключает и включает эффект', 'Цвет и интенсивность в меню мода', 'Не просвечивает через блоки'],
  },
  {
    id: 'combat',
    title: 'Эффекты боя',
    lead: 'Удар видно: частицы, цифры урона и следы.',
    text: 'Визуальные эффекты для PvP и выживания. Каждый включается отдельно — можно оставить только нужное.',
    points: ['Частицы удара и цифры урона', 'Следы взмаха и снарядов', 'Маркеры цели и метки попадания', 'Эффекты тотема'],
  },
  {
    id: 'world',
    title: 'Мир и атмосфера',
    lead: 'Туман, небо, свет и подсветка блоков.',
    text: 'Аккуратные улучшения картинки, которые не меняют геймплей и не мешают играть.',
    points: ['Туман, небо и время суток', 'Подсветка блоков', 'Следы и частицы', 'Плавные анимации чанков'],
  },
  {
    id: 'cosmetics',
    title: 'Косметика',
    lead: 'Плащи, крылья, рюкзаки и головные уборы.',
    text: 'Косметические аксессуары для персонажа в разделе «Косметика» меню мода — самый большой раздел.',
    points: ['Плащи', 'Крылья', 'Рюкзаки', 'Головные уборы и аксессуары'],
  },
];

export const HUD_PANELS = ['Островок', 'Зелья', 'Броня', 'Таргет', 'WASD', 'Координаты', 'Кулдауны', 'Инвентарь', 'Миникарта', 'Компас', 'Сессия'] as const;

export type GalleryItem = { id: string; src: string; alt: string; title: string; note: string; tall?: boolean };

export const GALLERY: GalleryItem[] = [
  {
    id: 'hud',
    src: 'media/hud-day.webp',
    alt: 'HUD 2.0 в игре днём: миникарта, координаты, броня, WASD, сессия, инвентарь и зачарованный меч',
    title: 'HUD 2.0 целиком',
    note: 'День, творческий мир: миникарта, координаты, броня, сессия, инвентарь и WASD.',
  },
  {
    id: 'map',
    src: 'media/hud-map.webp',
    alt: 'Крупный план: круглая миникарта и панель координат с координатами XYZ и скоростью',
    title: 'Миникарта и координаты',
    note: 'Панели показывают позицию, скорость и окружение без открытия F3.',
    tall: true,
  },
  {
    id: 'panels',
    src: 'media/hud-panels.webp',
    alt: 'Крупный план правой части HUD: клавиши WASD, ЛКМ и ПКМ, панель сессии и инвентарь',
    title: 'WASD, сессия, инвентарь',
    note: 'Клавиши нажатий, статистика сессии и содержимое инвентаря.',
    tall: true,
  },
];

export const FAQ_ITEMS = [
  { q: 'Koi Visuals — это мод или лаунчер?', a: 'Мод для Fabric. На сайте скачивается только JAR, лаунчера нет. Запускай игру через любой лаунчер с Fabric 1.21.11.' },
  { q: 'Нужно ли отдельно ставить Fabric API?', a: 'Нет. Fabric API и остальные библиотеки уже упакованы в JAR. Нужен Fabric Loader 0.18+ для Minecraft 1.21.11 и Java 21.' },
  { q: 'Куда положить файл?', a: 'В папку mods твоего профиля Fabric 1.21.11: .minecraft/mods или папка профиля выбранного лаунчера. Right Shift откроет меню мода.' },
  { q: 'Как проверить файл?', a: 'Сверь SHA-256 со значением на странице загрузки. Windows: certutil -hashfile koi-visuals-2.0.4.jar SHA256. Linux/macOS: shasum -a 256 koi-visuals-2.0.4.jar.' },
  { q: 'Игра вылетает или мод не виден. Что проверить?', a: 'Убедись, что запущены Minecraft 1.21.11, Fabric Loader 0.18+ и Java 21, а в mods лежит только один файл мода. Лог: .minecraft/logs/latest.log.' },
  { q: 'Зачем аккаунт?', a: 'Один аккаунт для сайта и мода: профиль, статистика, друзья и облачные конфиги. В игре можно войти или зарегистрироваться в меню аккаунта.' },
  { q: 'Как обновляться?', a: 'Скачай новый JAR, удали старый из mods и положи новый. Конфиги сохраняются.' },
  { q: 'Где задать вопрос?', a: 'В Discord-сообществе: discord.gg/cCnTueEJ2Q.' },
];

export const FAVORITE_FEATURES = ['HUD 2.0', 'Свечение рук', 'Эффекты боя', 'Мир и атмосфера', 'Косметика'] as const;
