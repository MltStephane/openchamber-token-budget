import { DAY_MS, HOUR_MS } from '../service/model.ts';

/** A message whose form depends on the `count` parameter. */
type Plural = { one: string; other: string };

/** Reference dictionary: every other language must have the same keys and forms. */
const en = {
  'common.retry': 'Retry',
  'provider.claude': 'Claude',
  'provider.codex': 'Codex',
  'tab.hours': '{hours}h',
  'tab.days': '{days}d',
  'tab.history': 'History',
  'history.used': 'Used',
  'history.quota': 'Final quota',
  'history.left': 'Left',
  'history.label': { one: 'The last window: tokens used, tokens left and final quota.', other: 'The last {count} windows: tokens used, tokens left and final quota of each.' },
  'history.tip.range': '{from} → {to}',
  'history.tip.running': 'running',
  'history.tip.used': 'Used: {value}',
  'history.tip.usedPartial': 'Used: ≥\u00a0{value} (tracking started late)',
  'history.tip.left': 'Left: ≈\u00a0{value}',
  'history.tip.quota': 'Quota: {value}',
  'history.tip.estimated': 'Estimated total: ≈\u00a0{value}',
  'history.tip.unmeasured': 'Estimated total: too few points',
  'history.empty.title': 'No window yet',
  'history.empty.body': 'Each window shows here once the quota has been read in it.',
  'history.note': 'A full bar is the window’s estimated total, timed on its own points. A window where the quota rose less than 2 points shows only what was used.',
  'window.hours': { one: '{count}-hour window', other: '{count}-hour window' },
  'window.days': { one: '{count}-day window', other: '{count}-day window' },

  'unit.thousand': 'k',
  'unit.million': 'M',
  'unit.billion': 'B',
  'unit.percent': '{value}%',
  'unit.factor': '×{value}',
  'duration.days': '{days}d {hours}h',
  'duration.daysOnly': '{days}d',
  'duration.hours': '{hours}h {minutes}m',
  'duration.hoursOnly': '{hours}h',
  'duration.minutes': '{minutes} min',

  'reset': 'Resets {time} · in {duration}',

  'kpi.used': 'Used',
  'kpi.used.value': '{tokens} tokens',
  'kpi.used.partial': 'since tracking began',
  'kpi.left': 'Left',
  'kpi.left.value': '≈\u00a0{tokens}',
  'kpi.left.sub': 'of ≈\u00a0{budget} · ±{error}',
  'kpi.left.subProvisional': 'of ≈\u00a0{budget} · first estimate',
  'kpi.left.pending': 'Estimating…',
  'kpi.quota': 'Quota',
  'kpi.quota.sub': '≈\u00a0{percent} at reset',

  'pace.runsOut': 'At this pace, the quota runs out around {time}, {duration} before the reset.',
  'pace.rate': 'Using about {rate} an hour right now.',
  'pace.idle': 'Nothing used in the last {duration}.',
  'note.rateLimited': '{provider} is limiting quota reads: next reading around {time}.',
  'note.partial': 'Tracking started mid-window: earlier tokens are missing.',

  'tip.used': 'Used: {value}',
  'tip.left': 'Left: ≈\u00a0{value}',
  'tip.quota': 'Quota: {value}',
  'chart.label': '{window} since the last reset: {used} tokens used, quota at {percent}.',
  'chart.labelLeft': '{window} since the last reset: {used} tokens used, quota at {percent}, about {left} tokens left.',

  'empty.title': 'No reading yet',
  'empty.body': 'The quota is read every 3 minutes while an agent works.',
  'none.title': 'No subscription signed in',
  'none.body': 'Sign in with /login in Claude Code, or to ChatGPT in OpenCode, and the quota shows here.',
  'load.title': 'Couldn’t load the data',
  'load.stale': 'Showing the last data received',
  'load.status': 'The extension’s service returned an error ({status}).',
  'load.down': 'The extension’s service isn’t responding.',

  'details.summary': 'How it’s calculated',
  'details.budget': '{window} budget',
  'details.budget.value': '≈\u00a0{tokens} ±{error}',
  'details.budget.valueProvisional': '≈\u00a0{tokens}',
  'details.budget.provisional': 'First estimate: the margin shows once {min} windows are measured.',
  'details.budget.detail': { one: 'From {percent} quota points measured in {count} window.', other: 'From {percent} quota points measured across {count} windows.' },
  'details.budget.pending': 'Measuring…',
  'details.budget.pendingDetail': 'Ready once the quota has gone up {min} points within one window.',
  'details.weights': 'Token cost',
  'details.weights.ratio': '1 output token ≈\u00a0{cacheRead} cache reads, {cacheWrite} cache writes or {input} input tokens.',
  'details.weights.learned': { one: 'Learned, {count} window', other: 'Learned, {count} windows' },
  'details.weights.excluded': { one: '{count} set aside as inconsistent.', other: '{count} set aside as inconsistent.' },
  'details.weights.confidence': 'Confidence: cache reads {cacheRead}, cache writes {cacheWrite}, input {input}.',
  'details.weights.prices': 'API prices',
  'details.weights.pricesDetail': 'Learned once {min} windows are measured ({count} so far).',
  'details.models': 'Model cost',
  'details.models.detail': 'Compared with the most used model.',
  'details.reading': 'Last reading',
  'details.reading.detail': 'Every 3 min while an agent works, every 30 min otherwise.',
  'details.scope.claude': 'Only tokens that go through OpenChamber are counted, but the quota also covers claude.ai and Claude Code. Using them at the same time makes the budget look smaller.',
  'details.scope.codex': 'Only tokens that go through OpenChamber are counted, but the quota also covers ChatGPT and the Codex app and CLI. Using them at the same time makes the budget look smaller.',

  'error.claudeLogin': 'Claude Code sign-in not found. Sign in with /login in Claude Code.',
  'error.claudeExpired': 'Your Claude session has expired. Open Claude Code to renew it.',
  'error.codexLogin': 'Codex sign-in not found. Sign in to ChatGPT in OpenCode, or run codex login.',
  'error.codexExpired': 'Your Codex session has expired. Sign in again in OpenCode, or run codex login.',
  'error.codexUnsupported': 'ChatGPT doesn’t share the Codex quota for this sign-in method.',
  'error.quotaHttp': '{provider} didn’t return the quota (error {status}). Retrying in a few minutes.',
  'error.quotaFormat': 'The {provider} quota couldn’t be read: its format may have changed.',
  'error.quotaUnreachable': 'Couldn’t reach {provider} to read the quota.',
  'error.opencodeDenied': 'The extension can’t read OpenCode. Approve it again in the extension settings.',
  'error.opencodeHttp': 'OpenCode returned an error ({status}): token counts may be behind.',
  'error.unknown': 'Something went wrong while reading usage.',
} satisfies Record<string, string | Plural>;

const fr: typeof en = {
  'common.retry': 'Réessayer',
  'provider.claude': 'Claude',
  'provider.codex': 'Codex',
  'tab.hours': '{hours}\u00a0h',
  'tab.days': '{days}\u00a0j',
  'tab.history': 'Historique',
  'history.used': 'Utilisés',
  'history.quota': 'Quota final',
  'history.left': 'Restants',
  'history.label': { one: 'La dernière fenêtre : tokens utilisés, tokens restants et quota final.', other: 'Les {count} dernières fenêtres : tokens utilisés, tokens restants et quota final de chacune.' },
  'history.tip.range': '{from} → {to}',
  'history.tip.running': 'en cours',
  'history.tip.used': 'Utilisés : {value}',
  'history.tip.usedPartial': 'Utilisés : ≥\u00a0{value} (suivi démarré en cours)',
  'history.tip.left': 'Restants : ≈\u00a0{value}',
  'history.tip.quota': 'Quota : {value}',
  'history.tip.estimated': 'Total estimé : ≈\u00a0{value}',
  'history.tip.unmeasured': 'Total estimé : trop peu de points',
  'history.empty.title': 'Pas encore de fenêtre',
  'history.empty.body': 'Chaque fenêtre apparaît ici dès que le quota y a été mesuré.',
  'history.note': 'Une barre entière vaut le total estimé de la fenêtre, calculé sur ses propres points. Une fenêtre où le quota a monté de moins de 2 points ne montre que l’utilisé.',
  'window.hours': { one: 'Fenêtre de {count}\u00a0heure', other: 'Fenêtre de {count}\u00a0heures' },
  'window.days': { one: 'Fenêtre de {count}\u00a0jour', other: 'Fenêtre de {count}\u00a0jours' },

  'unit.thousand': 'k',
  'unit.million': 'M',
  'unit.billion': 'Md',
  'unit.percent': '{value}\u00a0%',
  'unit.factor': '×{value}',
  'duration.days': '{days}\u00a0j {hours}\u00a0h',
  'duration.daysOnly': '{days}\u00a0j',
  'duration.hours': '{hours}\u00a0h\u00a0{minutes}',
  'duration.hoursOnly': '{hours}\u00a0h',
  'duration.minutes': '{minutes}\u00a0min',

  'reset': 'Reset {time} · dans {duration}',

  'kpi.used': 'Utilisés',
  'kpi.used.value': '{tokens} tokens',
  'kpi.used.partial': 'depuis le début du suivi',
  'kpi.left': 'Restants',
  'kpi.left.value': '≈\u00a0{tokens}',
  'kpi.left.sub': 'sur ≈\u00a0{budget} · ±{error}',
  'kpi.left.subProvisional': 'sur ≈\u00a0{budget} · 1re estimation',
  'kpi.left.pending': 'Estimation en cours',
  'kpi.quota': 'Quota',
  'kpi.quota.sub': '≈\u00a0{percent} au reset',

  'pace.runsOut': 'À ce rythme, quota épuisé vers {time}, {duration} avant le reset.',
  'pace.rate': 'En ce moment : environ {rate} par heure.',
  'pace.idle': 'Rien consommé depuis {duration}.',
  'note.rateLimited': '{provider} limite les lectures du quota : prochaine mesure vers {time}.',
  'note.partial': 'Suivi démarré en cours de fenêtre : les tokens d’avant manquent.',

  'tip.used': 'Utilisés : {value}',
  'tip.left': 'Restants : ≈\u00a0{value}',
  'tip.quota': 'Quota : {value}',
  'chart.label': '{window} depuis le dernier reset : {used} tokens utilisés, quota à {percent}.',
  'chart.labelLeft': '{window} depuis le dernier reset : {used} tokens utilisés, quota à {percent}, environ {left} tokens restants.',

  'empty.title': 'Pas encore de mesure',
  'empty.body': 'Le quota est relu toutes les 3 minutes quand un agent travaille.',
  'none.title': 'Aucun abonnement connecté',
  'none.body': 'Connecte-toi avec /login dans Claude Code, ou à ChatGPT dans OpenCode, et le quota s’affiche ici.',
  'load.title': 'Impossible de charger les données',
  'load.stale': 'Affichage des dernières données reçues',
  'load.status': 'Le service de l’extension a renvoyé une erreur ({status}).',
  'load.down': 'Le service de l’extension ne répond pas.',

  'details.summary': 'Détails du calcul',
  'details.budget': 'Budget {window}',
  'details.budget.value': '≈\u00a0{tokens} ±{error}',
  'details.budget.valueProvisional': '≈\u00a0{tokens}',
  'details.budget.provisional': 'Première estimation : la marge s’affiche dès {min} fenêtres mesurées.',
  'details.budget.detail': { one: 'Mesuré sur {percent} points de quota, dans {count} fenêtre.', other: 'Mesuré sur {percent} points de quota, dans {count} fenêtres.' },
  'details.budget.pending': 'En cours…',
  'details.budget.pendingDetail': 'Disponible quand le quota aura monté de {min} points dans une même fenêtre.',
  'details.weights': 'Coût des tokens',
  'details.weights.ratio': '1 token de sortie ≈\u00a0{cacheRead} de cache lu, {cacheWrite} de cache écrit ou {input} d’entrée.',
  'details.weights.learned': { one: 'Appris, {count} fenêtre', other: 'Appris, {count} fenêtres' },
  'details.weights.excluded': { one: '{count} ignorée car incohérente.', other: '{count} ignorées car incohérentes.' },
  'details.weights.confidence': 'Fiabilité : cache lu {cacheRead}, cache écrit {cacheWrite}, entrée {input}.',
  'details.weights.prices': 'Prix de l’API',
  'details.weights.pricesDetail': 'Appris dès {min} fenêtres mesurées ({count} pour l’instant).',
  'details.models': 'Coût par modèle',
  'details.models.detail': 'Par rapport au modèle le plus utilisé.',
  'details.reading': 'Dernière mesure',
  'details.reading.detail': 'Toutes les 3 min quand un agent travaille, toutes les 30 min sinon.',
  'details.scope.claude': 'Seuls les tokens passés par OpenChamber sont comptés, mais le quota inclut aussi claude.ai et Claude Code. Les utiliser en parallèle fait paraître le budget plus petit.',
  'details.scope.codex': 'Seuls les tokens passés par OpenChamber sont comptés, mais le quota inclut aussi ChatGPT, l’app et la CLI Codex. Les utiliser en parallèle fait paraître le budget plus petit.',

  'error.claudeLogin': 'Connexion Claude Code introuvable. Connecte-toi avec /login dans Claude Code.',
  'error.claudeExpired': 'Ta session Claude a expiré. Ouvre Claude Code pour la renouveler.',
  'error.codexLogin': 'Connexion Codex introuvable. Connecte-toi à ChatGPT dans OpenCode, ou lance codex login.',
  'error.codexExpired': 'Ta session Codex a expiré. Reconnecte-toi dans OpenCode, ou lance codex login.',
  'error.codexUnsupported': 'ChatGPT ne partage pas le quota Codex pour ce mode de connexion.',
  'error.quotaHttp': '{provider} n’a pas renvoyé le quota (erreur {status}). Nouvel essai dans quelques minutes.',
  'error.quotaFormat': 'Quota {provider} illisible : son format a peut-être changé.',
  'error.quotaUnreachable': 'Impossible de joindre {provider} pour lire le quota.',
  'error.opencodeDenied': 'L’extension ne peut pas lire OpenCode. Réapprouve-la dans les réglages des extensions.',
  'error.opencodeHttp': 'OpenCode a renvoyé une erreur ({status}) : le décompte des tokens peut être en retard.',
  'error.unknown': 'Un problème est survenu pendant la lecture de l’usage.',
};

export const DICTIONARIES = { en, fr };
export type Locale = keyof typeof DICTIONARIES;
export type MessageKey = keyof typeof en;
export type MessageParams = Record<string, string | number>;

const isLocale = (tag: string): tag is Locale => Object.hasOwn(DICTIONARIES, tag);

/** Exact tag first, then its base language (`fr-CA` → `fr`), else English. */
export const resolveLocale = (tag: string | null | undefined): Locale => {
  const normalized = (tag ?? '').trim().toLowerCase();
  if (isLocale(normalized)) return normalized;
  const base = normalized.split('-')[0] ?? '';
  return isLocale(base) ? base : 'en';
};

let current: Locale = 'en';

export const setLocale = (tag: string | null | undefined): Locale => {
  current = resolveLocale(tag);
  return current;
};

export const getLocale = () => current;

const pluralRules = new Map<Locale, Intl.PluralRules>();
const pluralCategory = (count: number): Intl.LDMLPluralRule => {
  let rules = pluralRules.get(current);
  if (!rules) {
    rules = new Intl.PluralRules(current);
    pluralRules.set(current, rules);
  }
  return rules.select(count);
};

export const t = (key: MessageKey, params: MessageParams = {}): string => {
  const entry: string | Plural = DICTIONARIES[current][key];
  const { count } = params;
  const template = typeof entry === 'string' ? entry
    : typeof count === 'number' && pluralCategory(count) === 'one' ? entry.one : entry.other;
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = params[name];
    return value === undefined ? placeholder : String(value);
  });
};

// ---- Numbers, times and durations in the current language ----

/** A window's length in whole days, or in hours when it is not a whole number of days. */
const windowLength = (windowMs: number): { days: number } | { hours: number } =>
  (windowMs >= DAY_MS && windowMs % DAY_MS === 0 ? { days: windowMs / DAY_MS } : { hours: Math.max(1, Math.round(windowMs / HOUR_MS)) });

/** A window's tab: "5h", "7d". */
export const formatWindowTab = (windowMs: number) => {
  const length = windowLength(windowMs);
  return 'days' in length ? t('tab.days', length) : t('tab.hours', length);
};

/** A window's name in a sentence: "5-hour window". */
export const formatWindowName = (windowMs: number) => {
  const length = windowLength(windowMs);
  return 'days' in length ? t('window.days', { count: length.days }) : t('window.hours', { count: length.hours });
};

const number = (value: number, digits: number) => value.toLocaleString(current, { maximumFractionDigits: digits });

export const formatTokens = (n: number) => {
  // A no-break space keeps the number and its unit on one line.
  if (n >= 1e9) return `${number(n / 1e9, 1)}\u00a0${t('unit.billion')}`;
  if (n >= 1e6) return `${number(n / 1e6, n >= 1e7 ? 0 : 1)}\u00a0${t('unit.million')}`;
  if (n >= 1e3) return `${number(n / 1e3, 0)}\u00a0${t('unit.thousand')}`;
  return number(n, 0);
};

export const formatPercent = (value: number, digits = 0) => t('unit.percent', { value: number(value, digits) });

/** How many of `weight` make one reference token: 0.0145 → "69". */
export const formatCount = (value: number) => value.toLocaleString(current, { maximumSignificantDigits: 2 });

export const formatFactor = (value: number) => t('unit.factor', { value: value.toLocaleString(current, { maximumSignificantDigits: 2 }) });

export const formatClock = (at: number) => new Date(at).toLocaleTimeString(current, { hour: '2-digit', minute: '2-digit' });

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** "Mon 30" / "lun. 30": built by hand, since Intl orders the parts differently per language ("30 Mon" in English). */
export const formatDay = (at: number) => `${new Date(at).toLocaleDateString(current, { weekday: 'short' })} ${new Date(at).getDate()}`;

/** The time today, with the day otherwise. */
export const formatWhen = (at: number, now: number) => (sameDay(at, now) ? formatClock(at) : `${formatDay(at)} ${formatClock(at)}`);

export const formatDuration = (ms: number) => {
  const total = Math.max(0, Math.round(ms / 60_000));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  if (days > 0) return hours === 0 ? t('duration.daysOnly', { days }) : t('duration.days', { days, hours });
  if (hours > 0) return minutes === 0 ? t('duration.hoursOnly', { hours }) : t('duration.hours', { hours, minutes: String(minutes).padStart(2, '0') });
  return t('duration.minutes', { minutes });
};
