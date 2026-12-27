import type { SpecialEventPayload } from '../components/event/types';

/**
 * Whether «رویداد ویژه» has a link in the menu: while there is one that is not over. After its last day it is out of
 * everyone's menu, its managers, organizers and jurors too; its results and the next one are in «مرکز تنظیمات».
 */
export const eventInMenu = (specialEvent: SpecialEventPayload | null) => Boolean(specialEvent?.event && specialEvent.event.realPhase !== 'ended');
