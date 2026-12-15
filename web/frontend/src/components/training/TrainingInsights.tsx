/**
 * The Entraînement overview beyond today's cards (GET /profiles/{u}/training/overview,
 * services/diagnosis.py): the diagnosis (the themes that cost the most, each with a
 * session on it), how winning positions were converted and lost ones saved, the
 * progress of the reviews, and every theme to train on. No borders: rows get the
 * --raise surface on hover, bars sit on the --raise track.
 */
import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { formatShortDate, themeFinding, themeName, themeTraining } from '../../lib/display';
import type { ThemeStat, TrainingOverview } from '../../lib/types';
import { EmptyText, Section, Zone } from '../Page';
import { Figure } from '../profile/stats/StatParts';

type StartTheme = (theme: string) => void;

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v)}\u202f%`);

/** « Ce qui vous coûte le plus »: the diagnosed themes, each with its session. */
export function Diagnosis({ overview, onStart, disabled }: { overview: TrainingOverview; onStart: StartTheme; disabled: boolean }) {
  const themes = overview.diagnosis
    .map((key) => overview.themes.find((t) => t.key === key))
    .filter((t): t is ThemeStat => Boolean(t));
  return (
    <Section label="Ce qui vous coûte le plus">
      {themes.length === 0 ? (
        <EmptyText>Le diagnostic apparaît quand un thème réunit au moins 3 erreurs. Synchronisez plus de parties pour l'obtenir.</EmptyText>
      ) : (
        <ol className="-mx-3 my-0 flex list-none flex-col gap-1 p-0">
          {themes.map((theme, i) => (
            <li key={theme.key} className="list-row flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3">
              <span className="font-display tabular w-8 text-[28px] font-bold leading-none" style={{ color: 'var(--accent)' }}>{i + 1}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5" style={{ minWidth: 240 }}>
                <span className="text-[17px] font-semibold">{themeName(theme.key)}</span>
                <span className="text-[14px] leading-snug" style={{ color: 'var(--text-2)' }}>{themeFinding(theme)}</span>
                <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{themeTraining(theme)}</span>
              </span>
              <button type="button" className="btn btn-text" style={{ color: 'var(--accent)' }}
                disabled={disabled || theme.active === 0} onClick={() => onStart(theme.key)}>
                S'entraîner
                <ArrowRight size={20} strokeWidth={1.8} />
              </button>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

/** « Convertir et sauver »: what became of the winning and the lost positions. */
export function Conversion({ overview, onStart, disabled }: { overview: TrainingOverview; onStart: StartTheme; disabled: boolean }) {
  const c = overview.conversion;
  if (!c.winning && !c.losing) return null;
  const has = (key: string) => (overview.themes.find((t) => t.key === key)?.active ?? 0) > 0;
  const action = (key: string, label: string) => has(key) && (
    <button type="button" className="btn btn-link" disabled={disabled} onClick={() => onStart(key)}>{label}</button>
  );
  return (
    <Section label="Convertir et sauver">
      <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
        <div className="flex flex-col gap-1">
          <Figure label="Avantages convertis" value={pct(c.conversion_rate)}
            detail={`${c.converted} victoire${c.converted > 1 ? 's' : ''} sur ${c.winning} partie${c.winning > 1 ? 's' : ''} où vous avez été à +2`} />
          {action('situation:convert', 'S’entraîner à convertir')}
        </div>
        <div className="flex flex-col gap-1">
          <Figure label="Positions sauvées" value={pct(c.save_rate)}
            detail={`${c.saved} sur ${c.losing} partie${c.losing > 1 ? 's' : ''} tombée${c.losing > 1 ? 's' : ''} à −2, sans les perdre`} />
          {action('situation:defend', 'S’entraîner à défendre')}
        </div>
      </div>
    </Section>
  );
}

/** « Vos progrès »: first-try success and the reviews of the last 14 days. */
export function Progress({ overview }: { overview: TrainingOverview }) {
  const p = overview.progress;
  const top = Math.max(1, ...p.days.map((d) => d.reviews));
  const trend = p.success_30d !== null && p.success_previous_30d !== null
    ? ` · ${Math.round(p.success_previous_30d)} % les 30 jours d’avant`
    : '';
  return (
    <Section label="Vos progrès">
      {p.total === 0 ? (
        <EmptyText>Vos progrès s'afficheront après vos premières révisions.</EmptyText>
      ) : (
        <div className="flex flex-col gap-5">
          <Figure label="Réussite du premier coup" value={pct(p.success_30d)} accent
            detail={`sur les 30 derniers jours (${p.reviews_30d} révision${p.reviews_30d > 1 ? 's' : ''})${trend}`} />
          <div className="flex flex-col gap-1.5">
            <div className="flex h-16 items-end gap-1" role="img"
              aria-label={p.days.map((d) => `${formatShortDate(d.date)} : ${d.reviews} révisions`).join(', ')}>
              {p.days.map((d) => (
                <span key={d.date} className="relative flex-1 overflow-hidden rounded-sm" title={`${formatShortDate(d.date)} · ${d.reviews} révisions, ${d.first_try} du premier coup`}
                  style={{ height: `${Math.max(4, (100 * d.reviews) / top)}%`, background: 'var(--raise)' }}>
                  <span className="absolute inset-x-0 bottom-0" style={{ height: d.reviews ? `${(100 * d.first_try) / d.reviews}%` : 0, background: 'var(--accent)' }} />
                </span>
              ))}
            </div>
            <span className="text-[13px]" style={{ color: 'var(--muted)' }}>
              Révisions des 14 derniers jours ; en couleur, celles réussies du premier coup.
            </span>
          </div>
        </div>
      )}
    </Section>
  );
}

const GROUPS: { prefix: string; label: string }[] = [
  { prefix: 'motif:', label: 'Motifs tactiques' },
  { prefix: 'situation:', label: 'Situations' },
  { prefix: 'phase:', label: 'Phases de jeu' },
];

/** « S'entraîner par thème »: every theme of the deck, a row starts its session. */
export function ThemeList({ overview, onStart, disabled }: { overview: TrainingOverview; onStart: StartTheme; disabled: boolean }) {
  const top = Math.max(1, ...overview.themes.map((t) => t.lost));
  return (
    <Section label="S'entraîner par thème">
      <div className="grid gap-x-12 gap-y-8" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))' }}>
        {GROUPS.map((group) => {
          const themes = overview.themes.filter((t) => t.key.startsWith(group.prefix));
          if (themes.length === 0) return null;
          return (
            <div key={group.prefix} className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold">{group.label}</span>
              <ul className="-mx-3 my-0 flex list-none flex-col p-0">
                {themes.map((t) => (
                  <ThemeRow key={t.key} theme={t} fraction={t.lost / top} disabled={disabled || t.active === 0}
                    onClick={() => onStart(t.key)} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="m-0 text-[13px]" style={{ color: 'var(--muted)' }}>
        La barre montre les chances de gain perdues sur ce thème. Les motifs sont lus dans les lignes de Stockfish : ce que
        vous pouviez jouer (raté) et ce que votre coup permettait (subi).
      </p>
    </Section>
  );
}

function ThemeRow({ theme, fraction, disabled, onClick }: { theme: ThemeStat; fraction: number; disabled: boolean; onClick: () => void }) {
  const detail: ReactNode = [
    `${theme.cards} erreur${theme.cards > 1 ? 's' : ''}`,
    `−${Math.round(theme.average_loss)} % en moyenne`,
    theme.retired ? `${theme.retired} acquise${theme.retired > 1 ? 's' : ''}` : '',
    theme.success !== null ? `${Math.round(theme.success)} % du premier coup` : '',
  ].filter(Boolean).join(' · ');
  return (
    <li className="list-row">
      <button type="button" className="btn grid w-full items-center gap-x-4 px-3 py-2 text-left" disabled={disabled}
        aria-label={`S'entraîner : ${themeName(theme.key)}, ${theme.active} cartes`} onClick={onClick}
        style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(48px, 28%) 2.5rem' }}>
        <span className="flex min-w-0 flex-col">
          <span className="text-[15px] font-semibold leading-snug">{themeName(theme.key)}</span>
          <span className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{detail}</span>
        </span>
        <span className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--raise)' }} aria-hidden="true">
          <span className="block h-full rounded-full" style={{ width: `${Math.round(fraction * 1000) / 10}%`, background: 'var(--accent)' }} />
        </span>
        <span className="tabular text-right text-[15px] font-semibold" title="Cartes à travailler">{theme.active}</span>
      </button>
    </li>
  );
}

/** Today's cards and the deck, with the button that starts the daily session. */
export function Today({ overview, loading, onStart }: { overview: TrainingOverview; loading: boolean; onStart: () => void }) {
  const { summary } = overview;
  const today = summary.due + summary.new_today;
  const cards = (n: number) => `${n} carte${n > 1 ? 's' : ''}`;
  return (
    <Zone>
      <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))' }}>
        <Figure label="Aujourd'hui" value={String(today)} accent
          detail={`${summary.due} à revoir · ${summary.new_today} nouvelle${summary.new_today > 1 ? 's' : ''}`} />
        <Figure label="En réserve" value={String(summary.new - summary.new_today)} detail="nouvelles cartes des jours suivants" />
        <Figure label="En cours" value={String(summary.learning)}
          detail={summary.next_due ? `prochaine le ${formatShortDate(summary.next_due)}` : 'aucune programmée'} />
        <Figure label="Acquises" value={String(summary.retired)} detail="sorties du paquet" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-accent" disabled={today === 0 || loading} onClick={onStart}>
          {loading ? 'Préparation…' : today ? `Séance du jour (${cards(today)})` : 'Rien à revoir aujourd’hui'}
        </button>
        {today === 0 && <span className="text-[15px]" style={{ color: 'var(--muted)' }}>Revenez demain, ou choisissez un thème ci-dessous.</span>}
      </div>
    </Zone>
  );
}
