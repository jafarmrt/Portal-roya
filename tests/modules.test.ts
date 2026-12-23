import { describe, expect, it } from 'vitest';
import { FEATURES, featureOfTab, featureTab } from '../shared/features';
import { isModuleId, mayOpen, MODULES, type ModuleInfo, type ModuleViewer } from '../shared/modules';

const viewer = (over: Partial<ModuleViewer> = {}): ModuleViewer => ({ isGuest: false, isAdmin: false, can: () => false, guestDirectory: false, ...over });

describe('the list of pages', () => {
  it('names every page once', () => {
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(MODULES.length);
    expect(isModuleId('hr')).toBe(true);
    expect(isModuleId('nothing')).toBe(false);
  });

  it('gives each switch of «امکانات» its pages', () => {
    const keys = new Set<string>(FEATURES.map((f) => f.key));
    for (const m of MODULES as readonly ModuleInfo[]) if (m.feature) expect(keys.has(m.feature)).toBe(true);
    expect(featureOfTab('hr')).toBe('hrServices');
    expect(featureOfTab('dashboard')).toBeUndefined();
    expect(featureTab('recognition')).toBe('thanks');
    // A suggestion box opens the page of its section.
    expect(featureTab('suggestionsHr')).toBe('suggestions');
  });

  it('opens each page only to whom it is for', () => {
    const guest = viewer({ isGuest: true });
    expect(mayOpen('news', guest)).toBe(true);
    expect(mayOpen('tasks', guest)).toBe(false);
    expect(mayOpen('colleagues', guest)).toBe(false);
    expect(mayOpen('colleagues', viewer({ isGuest: true, guestDirectory: true }))).toBe(true);
    expect(mayOpen('tasks', viewer())).toBe(true);
    expect(mayOpen('reports', viewer())).toBe(false);
    expect(mayOpen('reports', viewer({ can: (p) => p === 'reports.view' }))).toBe(true);
    expect(mayOpen('audit', viewer({ can: () => true }))).toBe(false);
    expect(mayOpen('audit', viewer({ isAdmin: true }))).toBe(true);
  });
});
