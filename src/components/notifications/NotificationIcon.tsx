import React from 'react';
import {
  Briefcase,
  Cake,
  CalendarDays,
  ClipboardList,
  FileSignature,
  FileText,
  GraduationCap,
  HandHeart,
  Heart,
  ListChecks,
  Megaphone,
  MessageSquareText,
  Newspaper,
  NotebookPen,
  ScrollText,
  ServerCog,
  Sparkles,
  Sunrise,
  Target,
  User,
  Vote,
} from 'lucide-react';

/** The picture of a kind of notification, on its row and on its line in a morning message. */
export const NotificationIcon: React.FC<{ type: string }> = ({ type }) => {
  switch (type) {
    case 'birthday':
      return <Cake className="w-4 h-4 text-pink-600" />;
    case 'poll':
      return <Vote className="w-4 h-4 text-indigo-600" />;
    case 'training':
      return <GraduationCap className="w-4 h-4 text-blue-600" />;
    case 'calendar':
      return <CalendarDays className="w-4 h-4 text-sky-700" />;
    case 'welcome':
      return <User className="w-4 h-4 text-emerald-600" />;
    case 'document':
      return <FileText className="w-4 h-4 text-stone-600" />;
    case 'suggestion':
      return <MessageSquareText className="w-4 h-4 text-indigo-700" />;
    case 'kudos':
      return <Heart className="w-4 h-4 text-rose-600" />;
    case 'recognition':
      return <HandHeart className="w-4 h-4 text-amber-600" />;
    case 'system':
      return <ServerCog className="w-4 h-4 text-amber-700" />;
    case 'morning':
      return <Sunrise className="w-4 h-4 text-brand-strong" />;
    case 'work':
      return <ListChecks className="w-4 h-4 text-brand-strong" />;
    case 'task':
      return <ClipboardList className="w-4 h-4 text-violet-700" />;
    case 'recruitment':
      return <Briefcase className="w-4 h-4 text-brand-strong" />;
    case 'hr':
      return <FileSignature className="w-4 h-4 text-emerald-700" />;
    case 'meeting':
      return <ScrollText className="w-4 h-4 text-sky-800" />;
    case 'todo':
      return <NotebookPen className="w-4 h-4 text-teal-700" />;
    case 'dayStart':
      return <Sunrise className="w-4 h-4 text-amber-600" />;
    case 'sales':
      return <Target className="w-4 h-4 text-emerald-700" />;
    case 'notice':
      return <Megaphone className="w-4 h-4 text-amber-700" />;
    case 'event':
      return <Sparkles className="w-4 h-4 text-red-700" />;
    default:
      return <Newspaper className="w-4 h-4 text-red-600" />;
  }
};
