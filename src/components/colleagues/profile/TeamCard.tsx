import React from 'react';
import { ChevronLeft, Users } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { managerOf, NO_POSITION, unitHeads } from '../../../../shared/profile';
import { tabOn } from '../../../lib/features';
import { toPersianDigits } from '../../../lib/jalali';
import type { UserProfile } from '../../../types';
import { Avatar } from '../../common/Avatar';
import { Card } from './parts';

const SHOWN = 5;

/** Who the colleague reports to (their manager, or else the head of their unit), and the people of their unit. */
export const TeamCard: React.FC<{ user: UserProfile; className?: string }> = ({ user, className }) => {
  const { employees, departmentPages, setActiveTab, appSettings } = usePortal();
  const here = (id: string) => employees.find((e) => e.id === id && e.isActive);
  const lead = managerOf(user, unitHeads(departmentPages), (id) => Boolean(here(id)));
  const manager = lead && here(lead.id);
  const mates = user.department ? employees.filter((e) => e.isActive && e.department === user.department && e.id !== user.id && e.id !== manager?.id) : [];
  // A manager who is not in the list (a former colleague) is still named, as text.
  if (!manager && mates.length === 0 && !user.directManager) return null;
  const people = [...(manager ? [{ person: manager, tag: lead.viaUnit ? 'مسئول واحد' : 'مدیر مستقیم' }] : []), ...mates.slice(0, SHOWN).map((person) => ({ person, tag: '' }))];

  return (
    <Card title="هم‌تیمی‌ها" icon={<Users />} className={className}>
      {!manager && user.directManager && <p className="text-xs text-muted mb-2">مدیر مستقیم: <strong className="text-ink">{user.directManager}</strong></p>}
      <ul className="-mx-2">
        {people.map(({ person, tag }) => (
          <li key={person.id}>
            <button type="button" onClick={() => setActiveTab('colleagues', person.id)} className="w-full text-right flex items-center gap-3 p-2 rounded-xl hover:bg-surface">
              <Avatar src={person.avatar} firstName={person.firstName} lastName={person.lastName} className="w-9 h-9 rounded-xl text-xs shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-ink truncate">{person.firstName} {person.lastName}</span>
                <span className="block text-xs text-faint truncate">{person.position || NO_POSITION}</span>
              </span>
              {tag && <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface text-xs font-bold text-ink-soft">{tag}</span>}
            </button>
          </li>
        ))}
      </ul>
      {mates.length > SHOWN && appSettings?.departments.includes(user.department) && tabOn(appSettings, 'departments') && (
        <button type="button" onClick={() => setActiveTab('departments', user.department)} className="mt-1 text-xs font-bold text-brand hover:underline underline-offset-4 flex items-center gap-1">
          همهٔ {toPersianDigits(mates.length + 1 + (manager?.department === user.department ? 1 : 0))} نفر واحد <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      )}
    </Card>
  );
};
