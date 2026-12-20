import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Maximize, Music, X } from 'lucide-react';
import '@fontsource/lalezar/arabic-400.css';
import { Bracket } from './Bracket';
import { CompetitionBoard } from './Standings';
import { JuryStrip, countdownText } from './EventParts';
import { EntryPicture, PersonAvatar, YALDA, entryName, heroStyle, isReady, performanceLine, scoreLine, sidesLine } from './eventUi';
import { playChime, playTick } from '../../lib/sound';
import { CHEER_FRESH_MS, HAFEZ_FAL, TEAM_PHOTO_SECONDS, WHEEL_SPIN_MS, canPlayTogether, eventEffects, formatRankValue, programStart, rankingTable, songsUpNext, teamPhotos, timerLeft, wheelPosition, wheelProgress, type OverallRow, type RevealedWord, type ScreenCheer, type ScreenState } from '../../../shared/specialEvents';
import { StageFx, useCelebrate, useStageFx } from './stage/StageFx';
import { Candle, CrownArt, Envelope, Equalizer, Laurel, LuckWheel, Medal, NightSky, Rays, Shamseh, Trophy, YaldaTrio } from './stage/YaldaArt';
import { Couplet, useScheduleNow } from './NightSection';
import { QuizOptions, useQuizLeft } from './QuizSection';
import { toPersianDigits } from '../../lib/jalali';
import type { EventCompetition, EventEntry, EventView } from './types';
import { MeetingScreen, isMeetingAnswer, type MeetingScreenAnswer } from '../meetings/MeetingScreen';

// The big screen in the hall (an Android touch TV). It has no account: it shows a 4-digit code until an
// organizer types it on their phone, then only follows what the remote picks. Everything is read here.

// (The TV of a meeting room pairs the same way and then shows a meeting of «صورت‌جلسات» instead.)
type ScreenAnswer = { paired: false; code: string; expiresAt: string; uses?: { event: boolean; meetings: boolean } } | ({ paired: true; screen: ScreenState } & EventView);

/** Pictures come through the screen's own address (it has no session for /uploads). */
const fileUrl = (url: string) => (url.startsWith('/uploads/') ? `/api/event_screen/file/${url.slice('/uploads/'.length)}` : url);

async function call<T>(method: 'GET' | 'POST', url: string): Promise<{ status: number; data: T | null }> {
  const res = await fetch(url, { method, credentials: 'same-origin', headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined, body: method === 'POST' ? '{}' : undefined });
  const data = res.headers.get('content-type')?.includes('application/json') ? ((await res.json()) as T) : null;
  return { status: res.status, data };
}

/** Seconds left on the screen's timer, by the server's clock (the TV's clock may be off). */
function useTimer(screen: ScreenState | null, offset: number) {
  const [, tick] = useState(0);
  const running = Boolean(screen?.timer.endsAt);
  useEffect(() => {
    if (!running) return undefined;
    const t = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(t);
  }, [running]);
  return screen ? timerLeft(screen.timer, Date.now() + offset) : 0;
}

const Big: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center text-center gap-6 px-[4vw] ${className}`}>{children}</div>
);

/** The night behind every scene: a deeper sky than the page's own, with candlelight coming up from below. */
const stageStyle: React.CSSProperties = {
  background: `radial-gradient(70% 42% at 50% 112%, rgba(233, 196, 106, 0.2) 0%, transparent 72%), ${heroStyle.background as string}`,
};

/** A scene's heading, in the display face. */
const Title: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = 'text-[4.4vw]' }) => (
  <h2 className={`font-display leading-tight ${className}`}>{children}</h2>
);

/**
 * A winner's picture with its honors: a breathing gold ring, and round a face a wreath of laurel.
 * `size` is the picture's height in vw.
 */
const Honored: React.FC<{ size: number; round?: boolean; wreath?: boolean; delay?: number; children: React.ReactNode }> = ({ size, round = false, wreath = false, delay = 0, children }) => (
  <div className="relative yx-pop shrink-0" style={{ animationDelay: `${delay}ms`, margin: wreath ? `${size * 0.17}vw ${size * 0.22}vw` : undefined }}>
    <span className={`yx-aura ${round ? 'rounded-full' : 'rounded-[2.4vw]'}`} />
    {wreath && <Laurel className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ width: `${size * 1.5}vw`, height: `${size * 1.5}vw` }} />}
    <div className="relative">{children}</div>
  </div>
);

/**
 * A team on stage: its own photo when it has put one up (as high as the badge would be, and wider),
 * otherwise its badge or the player's picture.
 */
const StagePicture: React.FC<{ entry: EventEntry | undefined; people: EventView['people']; height: string; badge: string }> = ({ entry, people, height, badge }) =>
  entry?.photo ? (
    <img src={fileUrl(entry.photo)} alt="" className={`${height} w-auto max-w-[36vw] rounded-[2vw] object-cover shrink-0 shadow-2xl`} />
  ) : (
    <EntryPicture entry={entry} people={people} fileUrl={fileUrl} className={`${height} ${badge}`} />
  );

const Welcome: React.FC<{ view: EventView; offset: number }> = ({ view, offset }) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, Math.floor((programStart(view.event).getTime() - (Date.now() + offset)) / 1000));
  return (
    <Big className="gap-[1.6vw]">
      <YaldaTrio className="text-[7vw] yx-fade" />
      <h1 className="font-display text-[7.4vw] leading-[1.15] yx-gold">{view.event.title}</h1>
      {view.event.intro && <p className="text-[2.2vw] opacity-90 max-w-[70vw] leading-relaxed">{view.event.intro}</p>}
      {left > 0 && (
        <p className="rounded-full border border-amber-200/40 bg-black/25 px-[2.6vw] py-[0.7vw] text-[2.6vw] font-bold tabular-nums" style={{ color: YALDA.gold }}>
          {countdownText(left)} تا شروع
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-[1.2vw] text-[1.9vw] font-bold">
        {view.competitions.map((c) => (
          <span key={c.id} className="rounded-full bg-white/10 border border-white/15 px-[1.6vw] py-[0.5vw]">
            {c.icon} {c.title}
          </span>
        ))}
      </div>
    </Big>
  );
};

const Live: React.FC = () => (
  <span className="ms-4 inline-flex items-center gap-2 text-red-400">
    <span className="w-[1vw] h-[1vw] rounded-full bg-red-500 animate-pulse" />
    زنده
  </span>
);

const StageMatch: React.FC<{ view: EventView; competition: EventCompetition | undefined; matchId: string | null }> = ({ view, competition, matchId }) => {
  const match = competition?.matches.find((m) => m.id === matchId);
  const ranking = competition?.format === 'ranking';
  // The winner's side of the screen answers with paper and stars (the first side is on the right).
  const wonA = Boolean(match?.winnerId) && match?.winnerId === match?.entryA;
  useCelebrate(!ranking && match?.winnerId ? `${match.id}:${match.winnerId}` : null, 'match', { side: wonA ? 'right' : 'left', x: wonA ? 0.74 : 0.26, y: 0.42 });
  useCelebrate(ranking && match?.done && !match.walkover ? `${match.id}:done` : null, 'reveal', { y: 0.4 });
  if (!competition || !match) return <Big><Title>بازی بعدی به‌زودی…</Title></Big>;
  if (ranking) {
    // One performer: their picture, the score as it moves (or the time once entered), and the top three so far.
    const entry = competition.entries.find((e) => e.id === match.entryA);
    const counts = competition.rankBy === 'high';
    // The best so far, with shared places sharing a medal.
    const best = rankingTable(
      competition.matches.filter((m) => m.entryA).map((m) => ({ entryId: m.entryA!, value: m.scoreA, done: m.done })),
      competition.rankBy,
    ).filter((r) => r.rank !== null && r.rank <= 3);
    return (
      <Big>
        <p className="text-[2.4vw] font-bold" style={{ color: YALDA.gold }}>
          {competition.icon} {competition.title} · {match.roundName} از {toPersianDigits(competition.matches.length)}
          {match.live && !match.done && <Live />}
        </p>
        <StagePicture entry={entry} people={view.people} height="h-[18vw]" badge="w-[18vw] rounded-[3vw] text-[11vw]" />
        <p className="font-display text-[4.4vw] leading-tight">{entryName(entry, view.people)}</p>
        {competition.kind === 'team' && entry && <p className="text-[1.8vw] opacity-75">{entry.members.map((id) => view.people[id]?.firstName).join('، ')}</p>}
        {match.done ? (
          <p key="done" className="text-[8vw] font-black leading-none tabular-nums yx-pop" style={{ color: YALDA.gold }}>{performanceLine(competition, match)}</p>
        ) : (
          counts && <p className="text-[12vw] font-black leading-none tabular-nums">{toPersianDigits(match.scoreA ?? 0)}</p>
        )}
        {best.length > 0 && (
          <ol className="flex gap-[3vw] text-[1.8vw] opacity-95">
            {best.map((r) => (
              <li key={r.entryId} className="flex items-center gap-[0.6vw]">
                <Medal rank={r.rank!} className="h-[3.2vw] w-auto" />
                {entryName(competition.entries.find((e) => e.id === r.entryId), view.people)}: {performanceLine(competition, competition.matches.find((m) => m.entryA === r.entryId)!)}
              </li>
            ))}
          </ol>
        )}
      </Big>
    );
  }
  const side = (entryId: string | null, score: number | null) => {
    const entry = competition.entries.find((e) => e.id === entryId);
    const won = match.winnerId && match.winnerId === entryId;
    return (
      <div className={`flex-1 min-w-0 flex flex-col items-center gap-4 transition-opacity duration-700 ${match.winnerId && !won ? 'opacity-45' : ''}`}>
        <div className="relative">
          {won && <span className="yx-aura rounded-[3vw]" />}
          {won && <CrownArt className="absolute z-10 left-1/2 -translate-x-1/2 -top-[5.2vw] w-[9vw] yx-drop" />}
          <div className="relative">
            <StagePicture entry={entry} people={view.people} height="h-[16vw]" badge="w-[16vw] rounded-[3vw] text-[10vw]" />
          </div>
        </div>
        <p className={`font-display text-[3.8vw] leading-tight max-w-full break-words ${won ? 'yx-gold' : ''}`}>
          {entryName(entry, view.people)}
          {won && <span className="sr-only"> (برنده)</span>}
        </p>
        {competition.kind === 'team' && entry && <p className="text-[1.6vw] opacity-75">{entry.members.map((id) => view.people[id]?.firstName).join('، ')}</p>}
        {competition.scoring !== 'winner' && <p className="text-[12vw] font-black leading-none tabular-nums">{toPersianDigits(score ?? 0)}</p>}
      </div>
    );
  };
  return (
    <Big>
      <p className="text-[2.4vw] font-bold" style={{ color: YALDA.gold }}>
        {competition.icon} {competition.title} · {match.roundName}
        {match.live && !match.winnerId && <Live />}
      </p>
      <div className="w-full flex items-start gap-[3vw] pt-[3vw]">
        {side(match.entryA, match.scoreA)}
        <span className="self-center font-display text-[5vw] opacity-50" style={{ color: YALDA.gold }}>
          {match.winnerId ? '–' : 'VS'}
        </span>
        {side(match.entryB, match.scoreB)}
      </div>
      {match.tieA !== null && match.tieB !== null && <p className="text-[2.4vw] font-bold">پنالتی: {scoreLine(match)}</p>}
      <PredictionLine view={view} competition={competition} matchId={match.id} />
    </Big>
  );
};

/** «پیش‌بینی همکاران»: how the hall picked this match, once picking closed. */
const PredictionLine: React.FC<{ view: EventView; competition: EventCompetition; matchId: string }> = ({ view, competition, matchId }) => {
  const counts = view.predictions.matches[matchId]?.counts;
  if (!counts || counts.total === 0) return null;
  const match = competition.matches.find((m) => m.id === matchId)!;
  const pct = (n: number) => toPersianDigits(Math.round((n * 100) / counts.total));
  const name = (id: string | null) => entryName(competition.entries.find((e) => e.id === id), view.people);
  return (
    <p className="text-[1.8vw] opacity-85">
      🔮 پیش‌بینی {toPersianDigits(counts.total)} همکار: {name(match.entryA)} {pct(counts.a)}٪
      {competition.format === 'league' && counts.draw > 0 && <> · مساوی {pct(counts.draw)}٪</>} · {name(match.entryB)} {pct(counts.b)}٪
    </p>
  );
};

/** «برنامهٔ امشب»: the evening's items, the one on now lit up. */
const ScheduleScene: React.FC<{ view: EventView; offset: number }> = ({ view, offset }) => {
  const { ordered, current, next } = useScheduleNow(view, offset);
  // A long program (Yalda's has 13 parts) would run off a 16:9 screen in one column: it goes in two or three,
  // read from the right, each column top to bottom.
  const columns = ordered.length <= 8 ? 1 : ordered.length <= 16 ? 2 : 3;
  const rows = Math.ceil(ordered.length / columns);
  const text = columns === 1 ? 'text-[2.3vw]' : columns === 2 ? 'text-[1.9vw]' : 'text-[1.5vw]';
  return (
    <Big className="justify-start pt-[3vw]">
      <Title className="text-[4.2vw]">برنامهٔ امشب</Title>
      <ol
        className={`w-full ${columns === 1 ? 'max-w-[70vw] space-y-[0.7vw]' : 'max-w-[92vw] grid gap-x-[1.5vw] gap-y-[0.7vw]'} text-right`}
        style={columns === 1 ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, auto)`, gridAutoFlow: 'column' }}
      >
        {ordered.map((item) => {
          const now = current?.id === item.id;
          const past = Boolean(current && item.time < current.time);
          return (
            <li
              key={item.id}
              className={`rounded-[1.4vw] px-[1.8vw] py-[0.8vw] flex items-center gap-[2vw] ${text} ${now ? 'bg-white/20 ring-[0.3vw] ring-amber-300' : 'bg-white/5'} ${past ? 'opacity-45' : ''}`}
            >
              <span className={`${columns === 1 ? 'w-[8vw]' : 'w-[6.5vw]'} shrink-0 font-black tabular-nums`} style={{ color: YALDA.gold }}>
                {toPersianDigits(item.time)}
              </span>
              <span className={`flex-1 min-w-0 truncate ${now ? 'font-black' : 'font-bold'}`}>{item.title}</span>
              {now && <span className="text-[1.6vw] font-black px-[1vw] py-[0.2vw] rounded-full bg-amber-300 text-amber-950">الان</span>}
              {next?.id === item.id && <span className="text-[1.6vw] font-bold opacity-80">بعدی</span>}
            </li>
          );
        })}
      </ol>
    </Big>
  );
};

/** «پاکت انتخاب‌ها»: the sealed envelope with the shortlist, then the winner once it is opened. */
/** How long the envelope takes to open before the winner comes out of it, in ms. */
const ENVELOPE_OPENS_MS = 2150;

const EnvelopeScene: React.FC<{ view: EventView; awardId: string | null | undefined }> = ({ view, awardId }) => {
  const award = view.awards.find((a) => a.id === awardId);
  const winner = award?.stage === 'revealed' && award.winnerId ? view.people[award.winnerId] : null;
  // The paper and the fanfare wait for the envelope to open.
  useCelebrate(award && winner ? `${award.id}:${winner.id}` : null, 'award', { onShow: true, delayMs: ENVELOPE_OPENS_MS, y: 0.5 });
  if (!award) return <Big><Title>پاکت بعدی به‌زودی…</Title></Big>;
  const photo = (p: EventView['people'][string] | undefined) => (p?.avatarUrl ? fileUrl(p.avatarUrl) : undefined);
  return (
    <Big className="gap-[1.4vw]">
      <p className="font-display text-[3.2vw]" style={{ color: YALDA.gold }}>
        {award.icon} {award.title}
      </p>
      {award.stage === 'revealed' ? (
        winner ? (
          <div key={`open-${award.id}`} className="relative flex flex-col items-center gap-[1vw]">
            {/* First the envelope opens in the middle and leaves; then the winner comes on with the light. */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none yx-envelope-leave">
              <Envelope open className="text-[17vw]">
                <span className="font-display text-[0.2em] text-amber-700">برنده…</span>
              </Envelope>
            </div>
            <div className="absolute inset-0 yx-fade" style={{ animationDelay: `${ENVELOPE_OPENS_MS - 200}ms` }}>
              <Rays />
            </div>
            <Honored size={19} round wreath delay={ENVELOPE_OPENS_MS}>
              <PersonAvatar person={winner} src={photo(winner)} className="w-[19vw] h-[19vw] rounded-full text-[7vw] object-cover" />
            </Honored>
            <p className="relative font-display text-[6vw] leading-tight yx-rise" style={{ animationDelay: `${ENVELOPE_OPENS_MS + 350}ms` }}>
              <span className="yx-gold" style={{ animationDelay: `${ENVELOPE_OPENS_MS + 900}ms` }}>{winner.name}</span>
            </p>
            {winner.position && (
              <p className="relative text-[2vw] opacity-80 yx-rise" style={{ animationDelay: `${ENVELOPE_OPENS_MS + 600}ms` }}>
                {winner.position}
              </p>
            )}
          </div>
        ) : (
          <p className="text-[4vw] font-black">این بخش امسال برنده‌ای نداشت.</p>
        )
      ) : (
        <>
          <div className="yx-suspense py-[1vw]">
            <Envelope className="text-[15vw]" />
          </div>
          <p className="font-display text-[3.4vw] yx-gold">و برنده کیست…؟</p>
          {award.nominees.length > 0 && (
            <ul className="flex flex-wrap justify-center gap-[3vw]">
              {award.nominees.map((n, i) => (
                <li key={n.id} className="flex flex-col items-center gap-[0.6vw] yx-rise" style={{ animationDelay: `${i * 120}ms` }}>
                  <PersonAvatar person={view.people[n.id]} src={photo(view.people[n.id])} className="w-[9vw] h-[9vw] rounded-full text-[3.4vw] object-cover ring-[0.3vw] ring-amber-200/50" />
                  <span className="text-[1.9vw] font-bold">{view.people[n.id]?.name ?? 'همکار'}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Big>
  );
};

/** «فال حافظ» for the whole hall. */
const FalScene: React.FC<{ index: number | null | undefined }> = ({ index }) => {
  const drawn = index !== null && index !== undefined && Boolean(HAFEZ_FAL[index]);
  // A new verse comes with a little gold dust.
  useCelebrate(drawn ? `fal-${index}` : null, 'board');
  return (
    <Big>
      <Shamseh className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[58vw] h-[58vw] text-amber-200 opacity-[0.13] yx-spin-slow pointer-events-none" style={{ animationDuration: '240s' }} />
      <div className="relative flex items-center gap-[1.2vw]">
        <Candle className="h-[5vw] w-auto" />
        <Title className="text-[3.6vw] yx-gold">فال حافظ</Title>
        <Candle className="h-[5vw] w-auto" />
      </div>
      {drawn ? (
        <div key={index} className="relative space-y-[2vw] animate-[envelope-open_700ms_ease-out]">
          <Couplet index={index!} className="text-[4.2vw] leading-[1.9]" />
          <p className="text-[2.1vw] opacity-85 max-w-[70vw] mx-auto leading-relaxed">{HAFEZ_FAL[index!].reading}</p>
        </div>
      ) : (
        <p className="relative text-[3vw] yx-suspense">نیت کنید…</p>
      )}
    </Big>
  );
};

/** «مسابقهٔ همه»: the question with its colored options and clock; then the right one and how the hall answered. */
const QuizScene: React.FC<{ view: EventView; offset: number }> = ({ view, offset }) => {
  const current = view.quiz.current;
  const left = useQuizLeft(current, offset);
  useCelebrate(current?.revealed ? `${current.id}:answer` : null, 'reveal', { y: 0.62 });
  if (!current) return <Big><Title>مسابقهٔ همه: گوشی‌ها آماده! 📱</Title></Big>;
  return (
    <Big className="justify-start pt-[2.5vw] gap-[2vw]">
      <div className="w-full flex items-center gap-[2vw]">
        <p className="text-[2vw] font-bold" style={{ color: YALDA.gold }}>
          سؤال {toPersianDigits(current.index)} از {toPersianDigits(view.quiz.count)}
        </p>
        <p className="ms-auto text-[2vw] opacity-85">{toPersianDigits(current.answered)} جواب</p>
        {!current.revealed && (
          <p className={`text-[6vw] font-black leading-none tabular-nums ${left <= 5 ? 'text-red-400' : ''}`}>{toPersianDigits(left)}</p>
        )}
      </div>
      <h2 className="text-[3.8vw] font-black leading-tight">{current.text}</h2>
      <div className="w-full">
        <QuizOptions current={{ ...current, myChoice: null }} big />
      </div>
    </Big>
  );
};

/** A table of the best: medals for the first three, the rows coming in one after another. */
const Leaders: React.FC<{ view: EventView; rows: { employeeId: string; rank: number; value: string }[] }> = ({ view, rows }) => (
  <ol className="w-full max-w-[70vw] space-y-[0.55vw] text-right">
    {rows.map((l, i) => {
      const person = view.people[l.employeeId];
      return (
        <li
          key={l.employeeId}
          className={`rounded-[1.2vw] px-[1.6vw] py-[0.45vw] flex items-center gap-[1.4vw] text-[2vw] yx-rise ${l.rank === 1 ? 'bg-amber-300/25 ring-[0.2vw] ring-amber-300/70' : 'bg-white/10'}`}
          style={{ animationDelay: `${i * 90}ms` }}
        >
          <span className="w-[4vw] flex justify-center font-black tabular-nums" style={{ color: YALDA.gold }}>
            {l.rank <= 3 ? <Medal rank={l.rank} className="h-[3.3vw] w-auto" /> : toPersianDigits(l.rank)}
          </span>
          <PersonAvatar person={person} src={person?.avatarUrl ? fileUrl(person.avatarUrl) : undefined} className="w-[3.2vw] h-[3.2vw] rounded-full text-[1.3vw] object-cover" />
          <span className="flex-1 min-w-0 truncate font-black">{person?.name ?? 'همکار'}</span>
          <span className="font-bold tabular-nums">{l.value}</span>
        </li>
      );
    })}
  </ol>
);

/** «جدول مسابقهٔ همه». */
const QuizBoard: React.FC<{ view: EventView }> = ({ view }) => {
  const leaders = view.quiz.leaders.slice(0, 8);
  useCelebrate(leaders.length > 0 ? 'quizboard' : null, 'board', { onShow: true });
  return (
    <Big className="justify-start pt-[2.4vw] gap-[1.6vw]">
      <Title className="text-[3.8vw]">جدول مسابقهٔ همه</Title>
      <Leaders view={view} rows={leaders.map((l) => ({ employeeId: l.employeeId, rank: l.rank, value: toPersianDigits(l.points) }))} />
    </Big>
  );
};

/** «بهترین پیش‌بین‌ها»: who guessed the most winners. */
const Predictors: React.FC<{ view: EventView }> = ({ view }) => {
  const leaders = view.predictions.leaders.slice(0, 8);
  useCelebrate(leaders.length > 0 ? 'predictors' : null, 'board', { onShow: true });
  return (
    <Big className="justify-start pt-[2.4vw] gap-[1.6vw]">
      <Title className="text-[3.8vw]">🔮 بهترین پیش‌بین‌ها</Title>
      {leaders.length === 0 ? (
        <p className="text-[2.4vw] opacity-80">هنوز بازی‌ای که پیش‌بینی شده باشد تمام نشده.</p>
      ) : (
        <Leaders view={view} rows={leaders.map((l) => ({ employeeId: l.employeeId, rank: l.rank, value: `${toPersianDigits(l.correct)} از ${toPersianDigits(l.total)}` }))} />
      )}
    </Big>
  );
};

/** One winner of «برندگان همگانی شب»: medal, face, name, total and what made it. */
const OverallWinner: React.FC<{ view: EventView; row: OverallRow; big: boolean; delayMs: number }> = ({ view, row, big, delayMs }) => {
  const person = view.people[row.employeeId];
  const parts = [
    row.quiz > 0 && `مسابقه ${toPersianDigits(row.quiz)}`,
    row.predictions > 0 && `پیش‌بینی ${toPersianDigits(row.predictions)}`,
    row.kid > 0 && `بچه ${toPersianDigits(row.kid)}`,
  ].filter(Boolean);
  const face = (
    <PersonAvatar
      person={person}
      src={person?.avatarUrl ? fileUrl(person.avatarUrl) : undefined}
      className={`${big ? 'w-[15vw] h-[15vw] text-[6vw]' : 'w-[10vw] h-[10vw] text-[4vw]'} rounded-full object-cover`}
    />
  );
  return (
    <li className="w-[26vw] flex flex-col items-center gap-[0.8vw] yx-rise" style={{ animationDelay: `${delayMs}ms` }}>
      <Medal rank={row.rank} className={`${big ? 'h-[6vw]' : 'h-[4.4vw]'} w-auto`} />
      {big ? (
        <Honored size={15} round>
          {face}
        </Honored>
      ) : (
        face
      )}
      <p className={`${big ? 'text-[3.2vw]' : 'text-[2.3vw]'} font-black leading-tight`}>{person?.name ?? 'همکار'}</p>
      <p className={`${big ? 'text-[2.6vw]' : 'text-[2vw]'} font-black tabular-nums`} style={{ color: YALDA.gold }}>
        {toPersianDigits(row.points)} امتیاز
      </p>
      <p className="text-[1.3vw] opacity-75">{parts.join(' · ')}</p>
    </li>
  );
};

/**
 * «برندگان همگانی شب»: the quiz, the predictions and «این بچه کیه؟» added up. With up to three winners
 * they come up as a podium, third first and the first last; with more, as a table.
 */
const OverallScene: React.FC<{ view: EventView }> = ({ view }) => {
  const { settings, leaders } = view.overall;
  const winners = leaders.filter((r) => r.rank <= settings.winners);
  const podium = winners.length > 0 && winners.length <= 3;
  const lastDelay = podium ? 400 + (winners.length - 1) * 1100 : 0;
  useCelebrate(winners.length > 0 ? `overall:${winners.map((w) => w.employeeId).join()}` : null, 'champion', { onShow: true, delayMs: lastDelay + 450, y: 0.5 });
  // Second, first, third from right to left: the first in the middle, raised.
  const order = podium ? [winners[1], winners[0], winners[2]].filter((w): w is OverallRow => Boolean(w)) : [];
  return (
    <Big className="gap-[1.6vw]">
      <Title className="text-[4.4vw] yx-gold">برندگان همگانی شب</Title>
      <p className="text-[1.7vw] opacity-80">جمع امتیاز مسابقهٔ همه، پیش‌بینی برنده و «این بچه کیه؟»</p>
      {winners.length === 0 ? (
        <p className="text-[2.4vw] opacity-80">هنوز کسی امتیازی نگرفته است.</p>
      ) : podium ? (
        <ol className="flex items-end justify-center gap-[2vw]">
          {order.map((row) => {
            const place = winners.indexOf(row);
            return <OverallWinner key={row.employeeId} view={view} row={row} big={place === 0} delayMs={400 + (winners.length - 1 - place) * 1100} />;
          })}
        </ol>
      ) : (
        <Leaders view={view} rows={winners.map((w) => ({ employeeId: w.employeeId, rank: w.rank, value: `${toPersianDigits(w.points)} امتیاز` }))} />
      )}
    </Big>
  );
};

/** «چند دانه؟»: the question and how many guessed; then the answer and the three closest. */
const GuessScene: React.FC<{ view: EventView }> = ({ view }) => {
  const { guess } = view;
  useCelebrate(guess?.revealed ? 'guess' : null, 'reveal', { y: 0.36 });
  if (!guess) return <Big><Title>بازی «چند دانه؟» امسال نیست.</Title></Big>;
  return (
    <Big>
      <Title>{guess.question}</Title>
      {guess.revealed ? (
        <>
          <p className="font-display text-[14vw] leading-none tabular-nums yx-pop">
            <span className="yx-gold">{toPersianDigits(guess.answer ?? 0)}</span>
          </p>
          <ol className="flex flex-wrap justify-center gap-[4vw]">
            {guess.winners.map((w, i) => {
              const person = view.people[w.employeeId];
              return (
                <li key={w.employeeId} className={`flex flex-col items-center gap-2 yx-rise ${i === 0 ? '' : 'opacity-90'}`} style={{ animationDelay: `${500 + i * 250}ms` }}>
                  <Medal rank={i + 1} className="h-[5vw] w-auto" />
                  <PersonAvatar person={person} src={person?.avatarUrl ? fileUrl(person.avatarUrl) : undefined} className={`${i === 0 ? 'w-[12vw] h-[12vw] text-[5vw]' : 'w-[8vw] h-[8vw] text-[3vw]'} rounded-full object-cover`} />
                  <p className={`${i === 0 ? 'text-[3vw]' : 'text-[2vw]'} font-black`}>{person?.name ?? 'همکار'}</p>
                  <p className="text-[1.8vw] opacity-80 tabular-nums">
                    حدس {toPersianDigits(w.value)}
                    {w.diff === 0 ? ' · دقیق!' : ''}
                  </p>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <>
          <p className="font-display text-[13vw] leading-none yx-float" style={{ color: YALDA.gold }} aria-hidden>
            ؟
          </p>
          <p className="text-[3vw] font-bold">{toPersianDigits(guess.count)} نفر حدس زده‌اند</p>
        </>
      )}
    </Big>
  );
};

/** «آرزوهای یلدا»: the approved wishes, six at a time, turning page every few seconds. */
const WISHES_PAGE = 6;
const WishesScene: React.FC<{ view: EventView }> = ({ view }) => {
  const wall = view.wishes.wall;
  const pages = Math.max(1, Math.ceil(wall.length / WISHES_PAGE));
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (pages <= 1) return undefined;
    const t = window.setInterval(() => setPage((p) => (p + 1) % pages), 9000);
    return () => window.clearInterval(t);
  }, [pages]);
  // Newest first, so a wish approved a moment ago is on the first page.
  const shown = [...wall].reverse().slice((page % pages) * WISHES_PAGE, (page % pages) * WISHES_PAGE + WISHES_PAGE);
  return (
    <Big className="justify-start pt-[3vw]">
      <div className="flex items-center gap-[1.2vw]">
        <Candle className="h-[5.4vw] w-auto" />
        <Title className="text-[4.2vw]">آرزوهای یلدا</Title>
        <Candle className="h-[5.4vw] w-auto" />
      </div>
      {wall.length === 0 ? (
        <p className="text-[2.6vw] opacity-85">آرزویتان را در پرتال، صفحهٔ رویداد بنویسید تا اینجا بیاید.</p>
      ) : (
        <ul key={page} className="w-full grid grid-cols-2 gap-[1.6vw] text-right">
          {shown.map((w, i) => (
            <li key={w.id} className="rounded-[1.6vw] px-[2vw] py-[1.4vw] space-y-[0.6vw] border border-amber-200/25 yx-rise" style={{ background: 'linear-gradient(160deg, rgba(233,196,106,0.16), rgba(255,255,255,0.08))', animationDelay: `${i * 110}ms` }}>
              <p className="text-[2.2vw] font-bold leading-relaxed">«{w.text}»</p>
              <p className="text-[1.6vw] font-black" style={{ color: YALDA.gold }}>
                {w.byId ? (view.people[w.byId]?.name ?? 'همکار') : 'بی‌نام'}
              </p>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <p className="text-[1.4vw] opacity-60 tabular-nums">
          {toPersianDigits((page % pages) + 1)} از {toPersianDigits(pages)}
        </p>
      )}
    </Big>
  );
};

/** «گردونهٔ شانس»: names run fast and slow down to stop on the winner; then the winner, big. */
const WheelScene: React.FC<{ view: EventView; offset: number; started: boolean }> = ({ view, offset, started }) => {
  const { effects } = useStageFx();
  const spin = view.wheel.spins.at(-1);
  const at = spin ? new Date(spin.at).getTime() : 0;
  const elapsed = Date.now() + offset - at;
  const spinning = Boolean(spin) && elapsed < WHEEL_SPIN_MS;
  const [, tick] = useState(0);
  const lastName = useRef(-1);
  // While it spins the reel is drawn on every frame, so the names roll rather than jump.
  useEffect(() => {
    if (!spinning) return undefined;
    let frame = requestAnimationFrame(function roll() {
      tick((n) => n + 1);
      frame = requestAnimationFrame(roll);
    });
    return () => cancelAnimationFrame(frame);
  }, [spinning, spin?.id]);
  const position = spin ? wheelPosition(elapsed, spin.reel.length) : 0;
  // The moment it stops on a name is the celebration; a turn that ended a while ago is only shown.
  const stopped = Boolean(spin) && !spinning && elapsed < WHEEL_SPIN_MS + 6000;
  useCelebrate(stopped && spin ? spin.id : null, 'wheel', { onShow: true, y: 0.42 });
  // A soft click as each name passes; when it stops, the chime (the fanfare takes its place when the effects have sound).
  const fanfare = effects.level !== 'off' && effects.sound;
  useEffect(() => {
    if (!spin || !started) return;
    if (lastName.current !== position && spinning) playTick();
    if (!fanfare && lastName.current !== -1 && lastName.current < spin.reel.length - 1 && position === spin.reel.length - 1) playChime();
    lastName.current = position;
  }, [position, spin, spinning, started, fanfare]);

  if (!spin) {
    return (
      <Big>
        <div className="relative">
          <LuckWheel className="w-[20vw] h-[20vw] yx-spin-slow" />
          <span className="absolute left-1/2 -top-[1.2vw] -translate-x-1/2 border-x-[1.2vw] border-x-transparent border-t-[2.4vw] border-t-amber-200 drop-shadow" aria-hidden />
        </div>
        <Title className="text-[5.4vw] yx-gold">گردونهٔ شانس</Title>
        <p className="text-[2.4vw] opacity-85">{toPersianDigits(view.wheel.left)} نفر در گردونه‌اند؛ هر کس در صفحهٔ رویداد کاری کرده.</p>
      </Big>
    );
  }
  if (spinning) {
    // Five names in the window: the one in the gold frame is where the wheel is now.
    const exact = wheelProgress(elapsed, spin.reel.length);
    const shift = exact - position;
    const rows = [-2, -1, 0, 1, 2, 3].map((k) => ({ k, id: spin.reel[position + k] as string | undefined }));
    return (
      <Big className="gap-[1.6vw]">
        <p className="text-[2.6vw] font-bold opacity-90">گردونه می‌چرخد…{spin.prize ? ` (${spin.prize})` : ''}</p>
        <div className="relative w-[64vw] h-[38vw] overflow-hidden" style={{ WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 28%, #000 72%, transparent 100%)', maskImage: 'linear-gradient(180deg, transparent 0%, #000 28%, #000 72%, transparent 100%)' }}>
          {rows.map(({ k, id }) => {
            const distance = k - shift;
            const near = Math.max(0, 1 - Math.abs(distance) / 2.6);
            return (
              <p
                key={position + k}
                className="absolute inset-x-0 top-1/2 font-display leading-none whitespace-nowrap text-[6.4vw]"
                style={{ transform: `translateY(calc(-50% + ${(distance * 8.4).toFixed(2)}vw)) scale(${(0.55 + near * 0.45).toFixed(3)})`, opacity: (0.15 + near * 0.85).toFixed(3), color: Math.abs(distance) < 0.5 ? YALDA.gold : undefined }}
              >
                {id ? (view.people[id]?.name ?? 'همکار') : ''}
              </p>
            );
          })}
        </div>
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 w-[66vw] h-[9.4vw] mt-[0.3vw] rounded-[2vw] border-[0.35vw] border-amber-300/90 shadow-[0_0_4vw_rgba(246,196,83,0.35)] pointer-events-none" aria-hidden />
      </Big>
    );
  }
  const winner = view.people[spin.winnerId];
  return (
    <Big key={spin.id} className="gap-[1.2vw]">
      <Rays />
      <Honored size={18} round wreath>
        <PersonAvatar person={winner} src={winner?.avatarUrl ? fileUrl(winner.avatarUrl) : undefined} className="w-[18vw] h-[18vw] rounded-full text-[7vw] object-cover" />
      </Honored>
      <p className="relative font-display text-[6.4vw] leading-tight yx-rise" style={{ animationDelay: '250ms' }}>
        <span className="yx-gold">{winner?.name ?? 'همکار'}</span>
      </p>
      {spin.prize && (
        <p className="relative rounded-full border border-amber-200/50 bg-black/30 px-[2.4vw] py-[0.6vw] text-[2.8vw] font-bold yx-rise" style={{ color: YALDA.gold, animationDelay: '500ms' }}>
          🎁 {spin.prize}
        </p>
      )}
      {spin.absent && <p className="relative text-[2vw] opacity-75">در سالن نبود؛ گردونه دوباره می‌چرخد.</p>}
    </Big>
  );
};

/** «این بچه کیه؟»: the childhood photo and how many guessed; then today's face and name beside it. */
const KidScene: React.FC<{ view: EventView }> = ({ view }) => {
  const current = view.kid.current;
  useCelebrate(current?.revealed ? `${current.id}:owner` : null, 'reveal', { x: 0.3, y: 0.5 });
  if (!current) {
    const leaders = view.kid.leaders.filter((l) => l.rank <= 3);
    return (
      <Big>
        <p className="text-[10vw] leading-none yx-float" aria-hidden>
          👶
        </p>
        <Title className="text-[5.4vw] yx-gold">این بچه کیه؟</Title>
        {leaders.length > 0 && (
          <p className="text-[2.4vw] font-bold" style={{ color: YALDA.gold }}>
            بهترین حدس‌ها: {leaders.map((l) => `${view.people[l.employeeId]?.name ?? 'همکار'} (${toPersianDigits(l.correct)})`).join('، ')}
          </p>
        )}
      </Big>
    );
  }
  const owner = current.revealed && current.ownerId ? view.people[current.ownerId] : undefined;
  return (
    <Big>
      <Title className="text-[4.4vw]">
        {current.revealed ? <span key="owner" className="yx-gold">{owner?.name ?? 'همکار'}</span> : 'این بچه کیه؟'}
      </Title>
      <div className="flex items-center justify-center gap-[5vw]">
        <img src={fileUrl(current.url)} alt="" className="h-[55vh] max-w-[45vw] rounded-[2vw] object-contain shadow-2xl ring-[0.3vw] ring-amber-200/40" />
        {owner && (
          <Honored size={20} round>
            <PersonAvatar person={owner} src={owner.avatarUrl ? fileUrl(owner.avatarUrl) : undefined} className="w-[20vw] h-[20vw] rounded-full text-[8vw] object-cover" />
          </Honored>
        )}
      </div>
      <p className="text-[2.6vw] font-bold" style={{ color: YALDA.gold }}>
        {current.revealed
          ? `${toPersianDigits(current.right ?? 0)} نفر از ${toPersianDigits(current.guessed)} نفر درست گفتند`
          : `${toPersianDigits(current.guessed)} نفر حدس زده‌اند؛ روی گوشی انتخاب کنید`}
      </p>
    </Big>
  );
};

/** «عکس گروه‌ها»: the teams' own photos, one at a time, with the team's name and people. */
const TeamsScene: React.FC<{ view: EventView }> = ({ view }) => {
  const photos = teamPhotos(view.competitions);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (photos.length <= 1) return undefined;
    const t = window.setInterval(() => setTurn((n) => n + 1), TEAM_PHOTO_SECONDS * 1000);
    return () => window.clearInterval(t);
  }, [photos.length]);
  if (photos.length === 0) {
    return (
      <Big>
        <Camera className="w-[9vw] h-[9vw]" style={{ color: YALDA.gold }} aria-hidden />
        <Title className="text-[5.4vw]">عکس گروه‌ها</Title>
        <p className="text-[2.4vw] opacity-85 max-w-[70vw] leading-relaxed">یک عکس دسته‌جمعی از تیمتان بگیرید و در پرتال، صفحهٔ رویداد، کارت مسابقه بگذارید تا اینجا بیاید.</p>
      </Big>
    );
  }
  const item = photos[turn % photos.length];
  const titles = view.competitions.filter((c) => item.competitionIds.includes(c.id));
  return (
    <Big className="gap-[1.4vw]">
      <p className="text-[2.2vw] font-bold" style={{ color: YALDA.gold }}>
        <Camera className="inline w-[2.4vw] h-[2.4vw] me-[0.8vw] -mt-[0.4vw]" aria-hidden />
        عکس گروه‌ها
        {photos.length > 1 && (
          <span className="ms-[1.5vw] opacity-80 tabular-nums">
            {toPersianDigits((turn % photos.length) + 1)} از {toPersianDigits(photos.length)}
          </span>
        )}
      </p>
      <img key={item.photo} src={fileUrl(item.photo)} alt="" className="max-h-[56vh] max-w-[84vw] rounded-[2vw] object-contain shadow-2xl ring-[0.35vw] ring-amber-200/60 animate-[envelope-open_700ms_ease-out]" />
      <p className="font-display text-[4.8vw] leading-tight">
        {item.championOf.length > 0 && (
          <span role="img" aria-label="قهرمان">
            <CrownArt className="inline w-[4.4vw] h-auto me-[1vw] -mt-[1vw]" />
          </span>
        )}
        {item.name}
      </p>
      <p className="text-[1.8vw] opacity-80 max-w-[84vw]">{item.members.map((id) => view.people[id]?.firstName ?? '').filter(Boolean).join('، ')}</p>
      <p className="text-[1.6vw] opacity-70">{titles.map((c) => `${c.icon} ${c.title}`).join('، ')}</p>
    </Big>
  );
};

/**
 * «همه با هم روی صحنه»: the performers of a ranking playing at the same time, side by side: each one's
 * picture and name, the count as it moves, and once results are in, the value with a medal for the top three.
 */
const TogetherScene: React.FC<{ view: EventView; competition: EventCompetition | undefined }> = ({ view, competition }) => {
  const together = competition && canPlayTogether(competition) ? competition : undefined;
  const turns = (together?.matches ?? []).filter((m) => m.entryA).sort((a, b) => a.slot - b.slot);
  const ranks = new Map(rankingTable(turns.map((m) => ({ entryId: m.entryA!, value: m.scoreA, done: m.done })), together?.rankBy ?? 'high').map((r) => [r.entryId, r.rank]));
  // Once every result is in, the paper flies over the one who came first (the first performer stands on the right).
  const finished = turns.length > 0 && turns.every((m) => m.done);
  const first = finished ? turns.findIndex((m) => ranks.get(m.entryA!) === 1) : -1;
  useCelebrate(first >= 0 ? `${together!.id}:${turns[first].entryA}` : null, 'match', { x: 1 - (first + 0.5) / Math.max(1, turns.length), y: 0.4 });
  if (!competition || !together) return <Big><Title>بازی بعدی به‌زودی…</Title></Big>;
  const counts = competition.rankBy === 'high';
  const live = turns.some((m) => m.live && !m.done);
  const few = turns.length <= 4;
  return (
    <Big className="gap-[2.4vw]">
      <p className="text-[2.4vw] font-bold" style={{ color: YALDA.gold }}>
        {competition.icon} {competition.title} · همه با هم
        {live && <Live />}
      </p>
      <ul className={`w-full flex items-start justify-center ${few ? 'gap-[3vw]' : 'gap-[1.4vw]'}`}>
        {turns.map((m) => {
          const entry = competition.entries.find((e) => e.id === m.entryA);
          const rank = m.done ? (ranks.get(m.entryA!) ?? null) : null;
          return (
            <li key={m.id} className={`flex-1 min-w-0 ${few ? 'max-w-[21vw]' : 'max-w-[11vw]'} flex flex-col items-center gap-[1vw]`}>
              {entry?.photo ? (
                <img src={fileUrl(entry.photo)} alt="" className={`w-full aspect-[4/3] object-cover shadow-2xl ${few ? 'rounded-[2vw]' : 'rounded-[1.2vw]'}`} />
              ) : (
                <EntryPicture entry={entry} people={view.people} fileUrl={fileUrl} className={few ? 'w-[13vw] h-[13vw] rounded-[2.4vw] text-[8vw]' : 'w-[8vw] h-[8vw] rounded-[1.6vw] text-[5vw]'} />
              )}
              <p className={`${few ? 'text-[2.6vw]' : 'text-[1.7vw]'} font-black leading-tight max-w-full break-words ${rank === 1 ? 'yx-gold' : ''}`}>{entryName(entry, view.people)}</p>
              {m.done ? (
                <p className={`${few ? 'text-[6vw]' : 'text-[3.6vw]'} font-black leading-none tabular-nums`} style={rank === 1 ? { color: YALDA.gold } : undefined}>
                  {m.walkover ? 'نیامد' : formatRankValue(m.scoreA, competition.rankBy)}
                </p>
              ) : (
                counts && <p className={`${few ? 'text-[8vw]' : 'text-[4.6vw]'} font-black leading-none tabular-nums`}>{toPersianDigits(m.scoreA ?? 0)}</p>
              )}
              {rank !== null && rank <= 3 && <Medal rank={rank} className={`${few ? 'h-[5.4vw]' : 'h-[3.6vw]'} w-auto yx-pop`} />}
            </li>
          );
        })}
      </ul>
    </Big>
  );
};

/**
 * «آهنگ‌های شما»: the song playing now with who suggested it and how many said «من هم», and under it the
 * songs that come next (the most wanted first). The portal plays no sound: the music lead does.
 */
const SongsScene: React.FC<{ view: EventView; songId: string | null }> = ({ view, songId }) => {
  const songs = view.songs.filter((s) => !s.hidden);
  if (songs.length === 0) {
    return (
      <Big>
        <Music className="w-[9vw] h-[9vw]" style={{ color: YALDA.gold }} aria-hidden />
        <Title className="text-[5.4vw]">آهنگ‌های شما</Title>
        <p className="text-[2.4vw] opacity-85 max-w-[70vw] leading-relaxed">در پرتال، صفحهٔ رویداد، آهنگی را که دوست دارید امشب پخش شود پیشنهاد بدهید.</p>
      </Big>
    );
  }
  const playing = songs.find((s) => s.id === songId);
  // On a 16:9 screen the song playing now leaves room for three more rows above the bottom edge.
  const next = songsUpNext(songs, songId, songId ? 3 : undefined);
  const played = songs.filter((s) => s.playedAt).length;
  const by = playing?.byId ? view.people[playing.byId]?.name : undefined;
  return (
    <Big className="gap-[1.4vw]">
      <p className="text-[2.2vw] font-bold" style={{ color: YALDA.gold }}>
        <Music className="inline w-[2.4vw] h-[2.4vw] me-[0.8vw] -mt-[0.4vw]" aria-hidden />
        آهنگ‌های شما
        {played > 0 && (
          <span className="ms-[1.5vw] opacity-80 tabular-nums">
            {toPersianDigits(played)} از {toPersianDigits(songs.length)} پخش شد
          </span>
        )}
      </p>
      {playing ? (
        <>
          <p className="text-[1.8vw] opacity-80 flex items-center gap-[0.9vw]">
            <Equalizer className="text-[2.6vw] text-amber-300" />
            <span>در حال پخش</span>
            <Equalizer className="text-[2.6vw] text-amber-300" />
          </p>
          <h2 key={playing.id} className="font-display text-[6.6vw] leading-tight max-w-[88vw] break-words animate-[envelope-open_700ms_ease-out]">
            <span className="yx-gold">{playing.title}</span>
          </h2>
          {playing.artist && <p className="text-[3vw] opacity-85">{playing.artist}</p>}
          <p className="text-[2vw] opacity-90">
            {by ? `پیشنهاد ${by}` : 'پیشنهاد یکی از همکاران'}
            {playing.votes > 1 && ` و «من هم» ${toPersianDigits(playing.votes - 1)} نفر دیگر`}
          </p>
          {playing.note && <p className="text-[1.8vw] opacity-75 max-w-[70vw]">«{playing.note}»</p>}
        </>
      ) : next.length > 0 ? (
        <Title className="text-[5vw]">پرطرفدارترین پیشنهادها</Title>
      ) : (
        <Title>همهٔ {toPersianDigits(songs.length)} آهنگ پیشنهادی پخش شد</Title>
      )}
      {next.length > 0 && (
        <div className="w-full max-w-[64vw] mt-[1vw]">
          {playing && <p className="text-[1.5vw] opacity-65 mb-[0.6vw]">آهنگ‌های بعدی</p>}
          <ol className="space-y-[0.5vw]">
            {next.map((s) => (
              <li key={s.id} className="flex items-baseline gap-[1.2vw] rounded-[1vw] bg-white/10 px-[1.6vw] py-[0.6vw] text-right text-[1.9vw]">
                <span className="font-bold min-w-0 truncate">{s.title}</span>
                {s.artist && <span className="opacity-70 text-[1.5vw] min-w-0 truncate">{s.artist}</span>}
                <span className="ms-auto shrink-0 tabular-nums opacity-90">♥ {toPersianDigits(s.votes)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Big>
  );
};

const Today: React.FC<{ view: EventView }> = ({ view }) => {
  const rows = view.competitions
    .flatMap((c) => c.matches.filter((m) => isReady(c, m) && (m.onStage || m.day === view.event.programDate)).map((m) => ({ c, m })))
    .sort((a, b) => Number(a.m.onStage) - Number(b.m.onStage) || (a.m.time || '99').localeCompare(b.m.time || '99'))
    .slice(0, 12);
  return (
    <Big className="justify-start pt-[3vw]">
      <Title className="text-[4.2vw]">بازی‌های امروز</Title>
      {rows.length === 0 ? (
        <p className="text-[2.4vw] opacity-80">امروز بازی‌ای در جدول نیست.</p>
      ) : (
        <ul className="w-full grid grid-cols-2 gap-[1.2vw] text-right">
          {rows.map(({ c, m }) => (
            <li key={m.id} className="bg-white/10 rounded-[1.4vw] px-[1.6vw] py-[1vw] flex items-center gap-[1.2vw] text-[1.8vw]">
              <span className="w-[9vw] shrink-0 font-black tabular-nums" style={{ color: YALDA.gold }}>
                {m.onStage ? 'صحنه' : toPersianDigits(m.time || '—')}
              </span>
              <span className="shrink-0">{c.icon}</span>
              <span className="flex-1 min-w-0 truncate font-bold">{sidesLine(c, m, view.people)}</span>
              <span className="shrink-0 font-black tabular-nums">{m.done ? scoreLine(m, c) || '✓' : m.live ? 'زنده' : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </Big>
  );
};

const Champion: React.FC<{ view: EventView; competition: EventCompetition | undefined }> = ({ view, competition }) => {
  const list = (competition ? [competition] : view.competitions).filter((c) => c.champion);
  // Putting a champion on the screen is the announcement: the whole celebration, for as long as the organizers set.
  useCelebrate(list.length > 0 ? list.map((c) => `${c.id}:${c.champion}`).join() : null, 'champion', { onShow: true, delayMs: 450, y: 0.48 });
  if (list.length === 0) {
    return (
      <Big>
        <Trophy className="w-[11vw] h-auto yx-float opacity-90" />
        <Title>قهرمان به‌زودی معلوم می‌شود…</Title>
      </Big>
    );
  }
  const one = list.length === 1;
  return (
    <Big key={list.map((c) => c.id).join()} className="gap-[1vw]">
      <Rays />
      <div className={`relative flex flex-wrap justify-center ${one ? '' : 'gap-x-[5vw] gap-y-[2vw]'}`}>
        {list.map((c, i) => {
          const entry = c.entries.find((e) => e.id === c.champion);
          // A face or a badge gets the laurel; a team's own photo is wide, and gets the gold ring alone.
          const face = !entry?.photo && !entry?.image && Boolean(entry);
          const size = one ? 19 : 11;
          return (
            <div key={c.id} className="flex flex-col items-center gap-[0.9vw]">
              <p className={`flex items-center gap-[1vw] font-display ${one ? 'text-[3.6vw]' : 'text-[2.4vw]'} yx-rise`} style={{ color: YALDA.gold, animationDelay: `${i * 150}ms` }}>
                <Trophy className={`${one ? 'w-[5.4vw]' : 'w-[3.4vw]'} h-auto yx-drop`} style={{ animationDelay: `${150 + i * 150}ms` }} />
                قهرمان {c.title}
              </p>
              <Honored size={size} round={face} wreath={one && !entry?.photo} delay={350 + i * 150}>
                <StagePicture
                  entry={entry}
                  people={view.people}
                  height={one ? 'h-[19vw]' : 'h-[11vw]'}
                  badge={`${one ? 'w-[19vw] text-[12vw]' : 'w-[11vw] text-[7vw]'} ${face ? 'rounded-full' : 'rounded-[2.4vw]'}`}
                />
              </Honored>
              <p className={`font-display ${one ? 'text-[6.4vw]' : 'text-[3.2vw]'} leading-tight yx-rise`} style={{ animationDelay: `${750 + i * 150}ms` }}>
                <span className="yx-gold" style={{ animationDelay: `${1300 + i * 150}ms` }}>{entryName(entry, view.people)}</span>
              </p>
              {c.kind === 'team' && entry && (
                <p className={`${one ? 'text-[1.9vw]' : 'text-[1.4vw]'} opacity-85 yx-rise`} style={{ animationDelay: `${1000 + i * 150}ms` }}>
                  {entry.members.map((id) => view.people[id]?.name).join('، ')}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Big>
  );
};

const Scene: React.FC<{ view: EventView; screen: ScreenState; offset: number; timer: number; started: boolean }> = ({ view, screen, offset, timer, started }) => {
  const competition = view.competitions.find((c) => c.id === screen.competitionId) ?? view.competitions[0];
  switch (screen.scene) {
    case 'jury':
      return (
        <Big>
          <Title>هیئت داوران</Title>
          <JuryStrip view={view} fileUrl={fileUrl} big />
        </Big>
      );
    case 'bracket':
      return competition && competition.matches.length > 0 ? (
        <Big className="justify-start pt-[2vw]">
          <Title className="text-[3.6vw]">
            {competition.icon} {competition.title}
          </Title>
          {competition.format === 'knockout' ? (
            <div className="text-ink bg-page rounded-[2vw] p-[1.4vw] max-w-full" style={{ zoom: 1.5 }}>
              <Bracket competition={competition} people={view.people} fileUrl={fileUrl} />
            </div>
          ) : (
            <div className="text-ink bg-page rounded-[2vw] p-[1.4vw] w-full max-w-[80vw] max-h-[75vh] overflow-hidden">
              <CompetitionBoard competition={competition} people={view.people} fileUrl={fileUrl} big />
            </div>
          )}
        </Big>
      ) : (
        <Big><Title>جدول به‌زودی منتشر می‌شود</Title></Big>
      );
    case 'match':
      return <StageMatch view={view} competition={competition} matchId={screen.matchId} />;
    case 'together':
      return <TogetherScene view={view} competition={competition} />;
    case 'songs':
      return <SongsScene view={view} songId={screen.songId ?? null} />;
    case 'today':
      return <Today view={view} />;
    case 'schedule':
      return <ScheduleScene view={view} offset={offset} />;
    case 'envelope':
      return <EnvelopeScene view={view} awardId={screen.awardId} />;
    case 'fal':
      return <FalScene index={screen.falIndex} />;
    case 'quiz':
      return <QuizScene view={view} offset={offset} />;
    case 'quizboard':
      return <QuizBoard view={view} />;
    case 'predictors':
      return <Predictors view={view} />;
    case 'overall':
      return <OverallScene view={view} />;
    case 'guess':
      return <GuessScene view={view} />;
    case 'wishes':
      return <WishesScene view={view} />;
    case 'teams':
      return <TeamsScene view={view} />;
    case 'wheel':
      return <WheelScene view={view} offset={offset} started={started} />;
    case 'kid':
      return <KidScene view={view} />;
    case 'champion':
      return <Champion view={view} competition={screen.competitionId ? competition : undefined} />;
    case 'break':
      return (
        <Big>
          <YaldaTrio className="text-[7vw]" />
          <Title className="text-[6.4vw] yx-gold">استراحت</Title>
          {timer > 0 && <p className="text-[10vw] font-black tabular-nums leading-none">{countdownText(timer)}</p>}
        </Big>
      );
    default:
      return <Welcome view={view} offset={offset} />;
  }
};

/**
 * «جشن» from the remote: plays over whatever scene is on, once for each press. A screen that opens later
 * does not play one that has passed.
 */
const CheerWatcher: React.FC<{ cheer: ScreenCheer | null | undefined; offset: number }> = ({ cheer, offset }) => {
  const { celebrate } = useStageFx();
  const seen = useRef<number | null>(null);
  const n = cheer?.n ?? 0;
  useEffect(() => {
    const first = seen.current === null;
    const before = seen.current ?? 0;
    seen.current = n;
    if (!cheer || n <= before) return;
    if (first && Date.now() + offset - new Date(cheer.at).getTime() > CHEER_FRESH_MS) return;
    celebrate(cheer.kind);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
};

/**
 * The words of the pantomime act just played, over the scene: guessed ones bright with a tick, passed ones
 * faded, in as many columns as keep a long act inside a 16:9 screen.
 */
const WordsReveal: React.FC<{ words: RevealedWord[] }> = ({ words }) => {
  const guessed = words.filter((w) => w.guessed).length;
  // As many columns as keep the list inside a 16:9 screen, and a smaller hand the more there are.
  const [cols, size] = words.length <= 5 ? ['grid-cols-1', 'text-[3.2vw]'] : words.length <= 12 ? ['grid-cols-2', 'text-[2.8vw]'] : words.length <= 24 ? ['grid-cols-3', 'text-[2.2vw]'] : ['grid-cols-4', 'text-[1.8vw]'];
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center p-[3vw]" style={stageStyle} aria-label="کلمه‌های این اجرا">
      <div className="max-w-[90vw] max-h-full rounded-[2vw] bg-white/10 border border-white/20 px-[4vw] py-[2.4vw] flex flex-col items-center gap-[1.6vw] animate-[envelope-open_700ms_ease-out]">
        <Title className="text-[3.6vw] yx-gold">کلمه‌های این اجرا</Title>
        <ul className={`grid ${cols} gap-x-[4vw] gap-y-[0.8vw]`}>
          {words.map((w, i) => (
            <li key={i} className={`flex items-center gap-[1vw] ${size} font-black ${w.guessed ? '' : 'opacity-45'}`}>
              {w.guessed ? <Check aria-hidden className="w-[1em] h-[1em] shrink-0 text-emerald-300" strokeWidth={3.5} /> : <X aria-hidden className="w-[1em] h-[1em] shrink-0" strokeWidth={3.5} />}
              <span className={`break-words ${w.guessed ? '' : 'line-through decoration-[0.2vw]'}`}>{w.word}</span>
              <span className="sr-only">{w.guessed ? 'حدس زدند' : 'رد شد'}</span>
            </li>
          ))}
        </ul>
        <p className="text-[2vw] font-bold opacity-85">
          {toPersianDigits(guessed)} از {toPersianDigits(words.length)} کلمه حدس زده شد
        </p>
      </div>
    </div>
  );
};

/** The whole screen: the code until it is paired, then the scene the remote picked. */
export const EventScreen: React.FC = () => {
  const [answer, setAnswer] = useState<ScreenAnswer | null>(null);
  const [meeting, setMeeting] = useState<MeetingScreenAnswer | null>(null);
  const [offline, setOffline] = useState(false);
  const [started, setStarted] = useState(false);
  const [offset, setOffset] = useState(0);
  const lastVersion = useRef<number | null>(null);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);

  const poll = useCallback(async () => {
    try {
      let res = await call<ScreenAnswer | MeetingScreenAnswer>('GET', '/api/event_screen/state');
      if (res.status === 401) {
        await call('POST', '/api/event_screen/hello');
        res = await call<ScreenAnswer | MeetingScreenAnswer>('GET', '/api/event_screen/state');
      }
      if (res.status === 404) {
        setAnswer(null);
        setMeeting(null);
        setOffline(true);
        return;
      }
      if (res.data && res.status === 200 && isMeetingAnswer(res.data)) {
        setMeeting(res.data);
        setAnswer(null);
        setOffline(false);
        setOffset(new Date(res.data.serverNow).getTime() - Date.now());
        return;
      }
      if (res.data && res.status === 200) {
        const data = res.data as ScreenAnswer;
        setMeeting(null);
        setAnswer(data);
        setOffline(false);
        if (data.paired) setOffset(new Date(data.serverNow).getTime() - Date.now());
      }
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    document.title = 'صفحهٔ بزرگ رویداد';
    void call('POST', '/api/event_screen/hello').then(poll);
  }, [poll]);

  const paired = answer?.paired ?? false;
  const onMeeting = Boolean(meeting);
  useEffect(() => {
    const t = window.setInterval(() => void poll(), paired ? 1000 : onMeeting ? 3000 : 2500);
    return () => window.clearInterval(t);
  }, [poll, paired, onMeeting]);

  // A soft chime when the remote switches the scene (once sound is allowed by a first tap).
  const version = answer?.paired ? answer.screen.version : null;
  const effects = eventEffects(answer?.paired ? answer.event.effects : null);
  // (A champion comes on with the fanfare instead, when the effects have sound.)
  const fanfareScene = answer?.paired && answer.screen.scene === 'champion' && effects.level !== 'off' && effects.sound;
  useEffect(() => {
    if (version === null) return;
    if (lastVersion.current !== null && version !== lastVersion.current && started && !fanfareScene) playChime();
    lastVersion.current = version;
  }, [version, started]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setStarted(true);
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {
      // Some TV browsers refuse full screen; the page still works.
    }
    try {
      const nav = navigator as unknown as { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
      wakeLock.current = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      // Without a wake lock the TV's own settings decide when it dims.
    }
  };
  // The wake lock is dropped when the page is hidden; ask again when it comes back.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible' && started) void start();
    };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [started]);  

  const screen = answer?.paired ? answer.screen : null;
  const timer = useTimer(screen, offset);

  if (meeting) {
    return (
      <>
        <MeetingScreen answer={meeting} offset={offset} />
        {!started && (
          <button
            type="button"
            onClick={() => void start()}
            className="fixed z-40 bottom-[4vw] left-[2vw] flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 text-white px-[2vw] py-[1vw] text-[1.6vw] font-bold"
          >
            <Maximize className="w-[2vw] h-[2vw]" /> یک بار لمس کنید: تمام‌صفحه
          </button>
        )}
        {offline && <span className="fixed z-40 bottom-[4vw] right-[2vw] text-[1.2vw] text-amber-300">ارتباط قطع شد؛ در حال وصل شدن دوباره…</span>}
      </>
    );
  }

  return (
    <div className="fixed inset-0 text-white flex flex-col select-none overflow-hidden" style={stageStyle} dir="rtl">
     <StageFx effects={effects} sound={started}>
      <NightSky stars={120} embers={effects.level === 'full' ? 12 : 0} moon />
      {!answer ? (
        <Big>
          <p className="text-[3vw] font-black">{offline ? 'صفحهٔ بزرگ به پرتال وصل نشد یا رویداد ویژه خاموش است.' : 'در حال آماده شدن…'}</p>
          {offline && <p className="text-[1.8vw] opacity-75">چند ثانیه دیگر دوباره امتحان می‌شود.</p>}
        </Big>
      ) : !answer.paired ? (
        <Big>
          <p className="text-[2.6vw] font-bold opacity-85">برای وصل کردن این صفحه، در پرتال روی گوشی بروید به</p>
          {answer.uses?.event !== false && (
            <p className="text-[2.6vw] font-black" style={{ color: YALDA.gold }}>
              رویداد ویژه ← ریموت صفحهٔ بزرگ ← وصل کردن صفحهٔ بزرگ
            </p>
          )}
          {answer.uses?.meetings && (
            <p className="text-[2.2vw] font-black" style={{ color: YALDA.gold }}>
              {answer.uses.event ? 'یا برای جلسه: ' : ''}صورت‌جلسات ← جلسه ← صفحهٔ بزرگ
            </p>
          )}
          <p className="text-[2.6vw] font-bold opacity-85">و این کد را وارد کنید:</p>
          <p className="text-[16vw] font-black leading-none tracking-[0.2em] tabular-nums" dir="ltr">
            {toPersianDigits(answer.code)}
          </p>
          <p className="text-[1.6vw] opacity-60">کد هر ۱۵ دقیقه عوض می‌شود.</p>
        </Big>
      ) : (
        <>
          <Scene view={answer} screen={answer.screen} offset={offset} timer={timer} started={started} />
          <CheerWatcher cheer={answer.screen.cheer} offset={offset} />
          {answer.screen.words?.length ? <WordsReveal words={answer.screen.words} /> : null}
          {answer.screen.scene !== 'break' && (answer.screen.timer.endsAt || timer !== answer.screen.timer.durationSec) && (
            <div className="absolute z-20 top-[2vw] left-[2vw] rounded-[1.4vw] bg-black/40 px-[2vw] py-[0.8vw] text-[4vw] font-black tabular-nums" aria-label="زمان‌سنج">
              {countdownText(timer) || toPersianDigits('00:00:00')}
            </div>
          )}
          {(() => {
            // The song playing now, in a thin strip at the bottom of every scene.
            // (not on «آهنگ‌های شما», which shows it large).
            const song = answer.screen.songId && answer.screen.scene !== 'songs' ? answer.songs.find((s) => s.id === answer.screen.songId) : undefined;
            return song ? (
              <p className="relative z-10 shrink-0 flex items-center justify-center gap-[1vw] text-[1.8vw] font-bold py-[0.8vw] bg-black/40" aria-label="در حال پخش">
                <Equalizer className="text-[2vw] text-amber-300" />
                <span>{song.title}</span>
                {song.artist && <span className="opacity-70">· {song.artist}</span>}
                {song.byId && answer.people[song.byId] && <span className="opacity-60 text-[1.4vw]">(پیشنهاد {answer.people[song.byId].name})</span>}
              </p>
            ) : null;
          })()}
          {answer.screen.caption && (
            <p className="relative z-10 shrink-0 text-center text-[2.4vw] font-bold py-[1.4vw] bg-black/30" style={{ color: YALDA.gold }}>
              {answer.screen.caption}
            </p>
          )}
        </>
      )}
      {!started && (
        <button
          type="button"
          onClick={() => void start()}
          className="absolute z-40 bottom-[2vw] right-[2vw] flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 px-[2vw] py-[1vw] text-[1.6vw] font-bold"
        >
          <Maximize className="w-[2vw] h-[2vw]" /> یک بار لمس کنید: تمام‌صفحه و صدا
        </button>
      )}
      {offline && answer && <span className="absolute z-40 bottom-[1vw] left-[1vw] text-[1.2vw] text-amber-300">ارتباط قطع شد؛ در حال وصل شدن دوباره…</span>}
     </StageFx>
    </div>
  );
};
