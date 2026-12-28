import React from 'react';
import { Check } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import type { NotificationItem } from '../../types';
import { NotificationIcon } from './NotificationIcon';
import { plainTitle } from './notificationList';

/** The reminders of a morning message: each line opens what it is about. What is already done is ticked. */
export const MorningItems: React.FC<{ notification: NotificationItem; detailed?: boolean; onOpen?: () => void }> = ({ notification, detailed = false, onOpen }) => {
  const { markNotificationRead, setActiveTab } = usePortal();
  return (
    <ul className="space-y-0.5" aria-label={plainTitle(notification.title)}>
      {(notification.items ?? []).map((item, index) => {
        const words = (
          <>
            <span className="w-4 h-4 mt-0.5 shrink-0">{item.done ? <Check className="w-4 h-4 text-faint" aria-label="انجام شد" /> : <NotificationIcon type={item.type} />}</span>
            <span className="min-w-0">
              <span className={`block text-xs leading-relaxed ${item.done ? 'text-faint line-through' : 'font-semibold text-ink'}`}>{plainTitle(item.title)}</span>
              {detailed && !item.done && <span className="block text-xs text-muted leading-relaxed">{item.message}</span>}
            </span>
          </>
        );
        const row = 'w-full flex items-start gap-2 py-1.5 text-right';
        return (
          // The lines of a message never change places.
          <li key={index}>
            {item.linkTab ? (
              <button
                type="button"
                onClick={() => {
                  if (!notification.isRead) void markNotificationRead(notification.id);
                  setActiveTab(item.linkTab!, item.linkId);
                  onOpen?.();
                }}
                className={`${row} rounded-lg hover:bg-surface`}
              >
                {words}
              </button>
            ) : (
              <div className={row}>{words}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
};
