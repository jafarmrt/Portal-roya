import React, { useRef, useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronDown, Circle, ExternalLink, ListChecks, Lock, Maximize2, NotebookPen, Pencil, Plus, Repeat, Star, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { inputClass } from '../common/Modal';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { TodoFormModal } from '../todos/TodoFormModal';
import { AssignedTasksStrip } from '../tasks/AssignedTasksStrip';
import { MeetingActionsStrip } from '../meetings/MeetingActionsStrip';
import { taskOpen } from '../../../shared/tasks';
import { DueDateField, QuickDueDates } from '../todos/DueDateField';
import { useTickTodo } from '../todos/useTickTodo';
import { featureInPreview } from '../../lib/features';
import { haptic, pop } from '../../lib/feedback';
import { isValidJalaliDate, toJalali, toPersianDigits, todayJalali } from '../../lib/jalali';
import { byImportanceAndDue, GROUP_STYLE, shortDue } from '../todos/todoText';
import type { ActiveTab, PersonalTodo } from '../../types';
import { TODO_GROUPS, TODO_TITLE_MAX, todoGroup, todoSource, type TodoGroup } from '../../../shared/todos';

/** Open notes shown before «نمایش همه»; the card sits in the narrow side column. */
const SHOWN = 5;

/**
 * «یادداشت‌های من»: the person's own notes, grouped into overdue, today, this week and later.
 * Only they see it; they are reminded on the morning of the due date (and the morning before if they
 * ask). Notes added from a news item, event, course or document link back to it.
 */
export const PersonalTodosCard: React.FC = () => {
  const { todos, addTodo, updateTodo, setActiveTab, appSettings, isLoaded, featureOn, tasks } = usePortal();
  const tick = useTickTodo();
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PersonalTodo | null>(null);
  const [detailed, setDetailed] = useState<{ title: string; dueDate: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const today = todayJalali();
  // Work colleagues handed over shows above the notes (see AssignedTasksStrip); the empty state then shrinks.
  const hasAssigned = !featureOn('myWork') && featureOn('tasks') && tasks.mine.some((t) => taskOpen(t.status));
  const open = todos.filter((t) => !t.doneAt);
  // Only what was ticked off today; earlier days are on the «یادداشت‌های من» page until archived.
  const done = todos.filter((t) => t.doneAt && toJalali(t.doneAt) === today).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  const groups = TODO_GROUPS.map((g) => ({ ...g, items: open.filter((t) => todoGroup(t.dueDate, today) === g.id).sort(byImportanceAndDue) })).filter(
    (g) => g.items.length > 0,
  );
  // The first five across the groups, unless everything is shown.
  let budget = showAll ? Infinity : SHOWN;
  const shownGroups = groups
    .map((g) => {
      const items = g.items.slice(0, Math.max(0, budget));
      budget -= items.length;
      return { ...g, items };
    })
    .filter((g) => g.items.length > 0);
  const urgent = open.filter((t) => t.dueDate !== null && t.dueDate <= today).length;
  const canAdd = Boolean(title.trim()) && isValidJalaliDate(dueDate);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAdd) return;
    setAdding(true);
    const created = await addTodo({ title: title.trim(), dueDate });
    setAdding(false);
    if (created) {
      setTitle('');
      setDueDate('');
      setFormOpen(false);
    }
  };

  return (
    <section className="bg-white border border-line/70 shadow-card rounded-3xl p-4 space-y-3" aria-labelledby="personal-todos-title">
      <div className="flex items-center gap-2">
        <span className="p-1.5 bg-sky-100 text-sky-800 rounded-xl"><NotebookPen className="w-4 h-4" /></span>
        <h2 id="personal-todos-title" className="text-sm font-black text-ink">یادداشت‌های من</h2>
        {urgent > 0 && (
          <span className="px-2 py-0.5 text-xs font-bold bg-amber-100 text-amber-900 rounded-full" title="سررسید امروز یا گذشته">
            {toPersianDigits(urgent)} امروز
          </span>
        )}
        {featureInPreview(appSettings, 'todos') && (
          <span className="px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('todos')}
          aria-label="صفحهٔ یادداشت‌های من"
          title="صفحهٔ یادداشت‌های من: همهٔ یادداشت‌ها، جستجو و سوابق"
          className="ms-auto p-1.5 rounded-xl text-brand-strong hover:bg-brand-soft"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-expanded={formOpen}
          aria-label={formOpen ? 'بستن فرم یادداشت تازه' : 'یادداشت تازه'}
          title={formOpen ? 'بستن' : 'یادداشت تازه'}
          onClick={() => setFormOpen((o) => !o)}
          className="p-1.5 rounded-xl bg-action hover:bg-action-hover text-white"
        >
          {formOpen ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
        </button>
      </div>
      <p className="text-xs text-faint flex items-center gap-1 -mt-1">
        <Lock className="w-3 h-3" /> فقط خودتان می‌بینید
      </p>

      {formOpen && (
        <form onSubmit={add} className="p-3 bg-surface-soft border border-line rounded-2xl space-y-2">
          <input
            value={title}
            maxLength={TODO_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="عنوان یادداشت تازه"
            placeholder="یادداشت تازه‌ای بنویسید…"
            autoFocus
            className={inputClass}
          />
          <DueDateField value={dueDate} onChange={setDueDate} />
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setDetailed({ title, dueDate })} className="tap-area text-xs font-bold text-brand-strong hover:underline">
              مهم، تکرار، گام‌ها…
            </button>
            <button
              type="submit"
              disabled={adding || !canAdd}
              title={!isValidJalaliDate(dueDate) ? 'تاریخ سررسید را انتخاب کنید' : undefined}
              className="px-4 py-2 text-xs font-bold text-white bg-action hover:bg-action-hover rounded-xl disabled:opacity-50 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> افزودن
            </button>
          </div>
        </form>
      )}

      {/* With «کار من» on, both are in its card; here are only the person's own notes. */}
      {!featureOn('myWork') && (
        <>
          <AssignedTasksStrip />
          <MeetingActionsStrip />
        </>
      )}

      {!isLoaded('todos') ? (
        <SkeletonRows rows={3} />
      ) : open.length === 0 && hasAssigned ? (
        <p className="text-xs text-muted">یادداشت شخصی بازی ندارید.</p>
      ) : open.length === 0 ? (
        <EmptyState
          compact
          icon={<NotebookPen />}
          title={done.length > 0 ? 'همهٔ کارهای امروز انجام شد 👏' : 'یادداشت بازی ندارید'}
          hint="با «+» یادداشتی بنویسید، یا از هر خبر، رویداد، دوره و سند «افزودن به یادداشت‌های من» را بزنید."
        />
      ) : (
        <div className="space-y-2">
          {shownGroups.map((g) => (
            <div key={g.id} role="group" aria-label={g.label}>
              <h3 className={`text-xs font-black mb-1 ${GROUP_STYLE[g.id]}`}>
                {g.label} <span className="font-bold">({toPersianDigits(groups.find((x) => x.id === g.id)!.items.length)})</span>
              </h3>
              <ul className="space-y-1">
                {g.items.map((t) => (
                  <TodoRow
                    key={t.id}
                    todo={t}
                    today={today}
                    group={g.id}
                    onToggle={() => void tick(t)}
                    onEdit={() => setEditing(t)}
                    onStar={() => void updateTodo(t.id, { important: !t.important })}
                    onDate={(date) => void updateTodo(t.id, { dueDate: date })}
                    onOpenSource={setActiveTab}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {open.length > SHOWN && (
        <button type="button" onClick={() => setShowAll((s) => !s)} className="tap-area text-xs font-bold text-brand-strong hover:underline">
          {showAll ? 'نمایش کمتر' : `نمایش همه (${toPersianDigits(open.length)})`}
        </button>
      )}

      {done.length > 0 && (
        <div className="pt-2 border-t border-surface-strong space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={showDone}
              onClick={() => setShowDone((s) => !s)}
              className="tap-area text-xs font-bold text-muted flex items-center gap-1"
            >
              <ChevronDown className={`w-4 h-4 transition-transform ${showDone ? 'rotate-180' : ''}`} />
              انجام‌شده‌های امروز ({toPersianDigits(done.length)})
            </button>
          </div>
          {showDone && (
            <>
              <ul className="space-y-1">
                {done.map((t) => (
                  <TodoRow key={t.id} todo={t} today={today} onToggle={() => void updateTodo(t.id, { done: false })} onEdit={() => setEditing(t)} onOpenSource={setActiveTab} />
                ))}
              </ul>
              <p className="text-xs text-faint">
                انجام‌شده‌های روزهای قبل در{' '}
                <button type="button" onClick={() => setActiveTab('todos')} className="font-bold text-brand-strong hover:underline">
                  صفحهٔ یادداشت‌ها
                </button>{' '}
                می‌مانند تا خودتان بایگانی‌شان کنید.
              </p>
            </>
          )}
        </div>
      )}

      {editing && <TodoFormModal todo={editing} onClose={() => setEditing(null)} />}
      {detailed && (
        <TodoFormModal
          initial={{ title: detailed.title, dueDate: detailed.dueDate || undefined }}
          onClose={() => {
            setDetailed(null);
            setTitle('');
            setDueDate('');
            setFormOpen(false);
          }}
        />
      )}
    </section>
  );
};

interface TodoRowProps {
  todo: PersonalTodo;
  today: string;
  /** Open notes only: which group it is listed in. */
  group?: TodoGroup;
  onToggle: () => void;
  onEdit: () => void;
  onStar?: () => void;
  /** Postpones the note, or gives an old note without a date one. */
  onDate?: (date: string) => void;
  onOpenSource: (tab: ActiveTab, id: string) => void;
}

const iconButton = 'p-1 rounded-lg shrink-0 text-faint hover:bg-white';

const TodoRow: React.FC<TodoRowProps> = ({ todo, today, group, onToggle, onEdit, onStar, onDate, onOpenSource }) => {
  const [dating, setDating] = useState(false);
  // Ticking off: the circle fills and a line is drawn through the title before the note leaves the list.
  const [ticking, setTicking] = useState(false);
  const check = useRef<HTMLSpanElement>(null);
  const isDone = Boolean(todo.doneAt);
  const struck = isDone || ticking;
  const source = todoSource(todo.sourceType);
  const toggle = () => {
    haptic();
    if (isDone) {
      onToggle();
      return;
    }
    setTicking(true);
    pop(check.current);
    window.setTimeout(onToggle, 420);
  };
  const stepsDone = todo.steps.filter((s) => s.done).length;
  const late = group === 'overdue';
  const canPostpone = onDate && (group === 'overdue' || group === 'today' || group === 'none');
  return (
    <li className={`rounded-xl border ${late ? 'bg-danger-50 border-danger-200' : group === 'today' ? 'bg-amber-50 border-amber-200' : 'bg-surface-soft border-line'}`}>
      <div className="flex items-center gap-1 px-1.5 py-1">
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          aria-label={isDone ? `برگرداندن «${todo.title}» به یادداشت‌های باز` : `انجام شد: ${todo.title}`}
          onClick={toggle}
          disabled={ticking && !isDone}
          className="p-1 rounded-lg hover:bg-white shrink-0"
        >
          <span ref={check} className="block">
            {struck ? <CheckCircle2 className="w-[18px] h-[18px] text-emerald-600" /> : <Circle className="w-[18px] h-[18px] text-faint" />}
          </span>
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="flex-1 min-w-0 text-right flex items-center gap-1"
          aria-label={`باز کردن ${todo.title}`}
          title={todo.note ? `${todo.title}\n${todo.note}` : todo.title}
        >
          <span className={`truncate text-xs font-bold strike ${struck ? 'is-struck text-faint' : 'text-ink'}`}>{todo.title}</span>
          {todo.repeat && <Repeat className="w-3 h-3 text-sky-700 shrink-0" aria-label="تکراری" />}
          {todo.steps.length > 0 && (
            <span className="text-xs text-muted flex items-center gap-0.5 shrink-0" aria-label={`${toPersianDigits(stepsDone)} از ${toPersianDigits(todo.steps.length)} گام`}>
              <ListChecks className="w-3 h-3" />
              {toPersianDigits(`${stepsDone} از ${todo.steps.length}`)}
            </span>
          )}
        </button>
        <button type="button" onClick={onEdit} aria-label={`ویرایش ${todo.title}`} title="ویرایش" className={`${iconButton} hover:text-brand-strong`}>
          <Pencil className="w-3.5 h-3.5" />
        </button>
        {onStar && (
          <button
            type="button"
            aria-pressed={todo.important}
            aria-label={todo.important ? `برداشتن ستارهٔ ${todo.title}` : `مهم: ${todo.title}`}
            title={todo.important ? 'مهم' : 'علامت مهم'}
            onClick={onStar}
            className={iconButton}
          >
            <Star className={`w-3.5 h-3.5 ${todo.important ? 'fill-amber-500 text-amber-500' : 'text-line-strong'}`} />
          </button>
        )}
        {todo.dueDate && !isDone && (
          <span className={`text-xs whitespace-nowrap ${late ? 'text-danger-700 font-bold' : group === 'today' ? 'text-amber-800 font-bold' : 'text-muted'}`}>
            {shortDue(todo.dueDate, today)}
          </span>
        )}
        {canPostpone && (
          <button
            type="button"
            aria-expanded={dating}
            aria-label={todo.dueDate ? `به تعویق انداختن ${todo.title}` : `تاریخ برای ${todo.title}`}
            title={todo.dueDate ? 'به تعویق انداختن' : 'تاریخ بگذارید'}
            onClick={() => setDating((d) => !d)}
            className={`${iconButton} ${todo.dueDate ? '' : 'text-brand-strong'}`}
          >
            <CalendarClock className="w-4 h-4" />
          </button>
        )}
        {source && todo.sourceId && (
          <button
            type="button"
            onClick={() => onOpenSource(source.tab, todo.sourceId!)}
            title={`رفتن به ${source.label}`}
            aria-label={`رفتن به ${source.label}`}
            className={`${iconButton} hover:text-brand-strong`}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {dating && onDate && (
        <div className="px-2 pb-2 flex items-center gap-2">
          <span className="text-xs font-bold text-muted">{todo.dueDate ? 'انتقال به:' : 'سررسید:'}</span>
          <QuickDueDates
            value=""
            only={todo.dueDate ? ['tomorrow', 'nextWeek'] : undefined}
            onPick={(date) => {
              setDating(false);
              onDate(date);
            }}
          />
        </div>
      )}
    </li>
  );
};
