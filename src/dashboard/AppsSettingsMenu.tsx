import { useState } from 'react';
import type { ReactNode } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { DashboardPreferenceMenu } from './DashboardPreferenceMenu.tsx';
import type { PreferenceMenu, SavePreference } from './DashboardPreferenceMenu.tsx';
import { DEFAULT_PREFERENCES } from './preferences.ts';

const preferenceGlyphs = {
  separator: 'M2 8h12',
  themes: 'M8 14a6 6 0 1 1 0-12 6 6 0 0 1 0 12Zm0-12v12',
  library: 'M2 3h3v10H2zm4 0h3v10H6zm4 1 2.5-1 3 9-2.5 1z',
  builder: 'm5 4-4 4 4 4m6-8 4 4-4 4M9 2 7 14',
  joined: 'M2.5 3h11v10h-11zM7 3v10m0-5h6.5',
  verticalScroll: 'm5 5 3-3 3 3m-3-3v12m-3-3 3 3 3-3',
  widgets: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
  shortcuts: 'M1.5 4h13v8h-13zM4 6.5h.2m2.5 0h.2m2.5 0h.2m2.4 0h.2M5 9.5h6',
};

export function AppsPreferenceIcon({ kind }: { kind: keyof typeof preferenceGlyphs }) {
  return <svg className="apps-preference-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d={preferenceGlyphs[kind]} /></svg>;
}

/* O menu da engrenagem do Add Apps. Mora aqui, fora do catálogo, porque é o menu da
   página inteira e não o do catálogo: a mesma lista abre no botão direito do fundo do
   dashboard e do vazio da barra de cima, onde ir buscar a engrenagem dentro do catálogo
   seria o caminho longo para trocar um tema. */
export function AppsSettingsMenu({ anchor, point, alignEnd, layout = DEFAULT_PREFERENCES, onPreference,
  themeSettings, onAddSeparator, onOpenAppPage, onClose }: MenuAnchor<HTMLElement> & {
  alignEnd?: boolean;
  layout?: typeof DEFAULT_PREFERENCES;
  onPreference?: SavePreference;
  themeSettings: ReactNode;
  onAddSeparator?: () => void;
  onOpenAppPage: (page: 'builder' | 'public-library') => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<'menu' | 'themes' | 'shortcuts' | PreferenceMenu>('menu');
  /* Aberto num ponto, o menu está preso a um lugar e não a um botão que o abre e fecha:
     aí qualquer clique fora dele fecha, inclusive o clique no fundo que o chamou. */
  const place = { anchor, point, alignEnd, dismissOnAnchor: !!point };

  if (mode === 'themes') {
    return <ActionMenu {...place} dialog label="Themes" onClose={onClose}>{themeSettings}</ActionMenu>;
  }
  if (mode === 'shortcuts') {
    return <ActionMenu {...place} dialog label="Shortcuts" onClose={onClose}>
      <table className="apps-shortcuts">
        <thead><tr><th scope="col">Action</th><th scope="col">Keyboard</th><th scope="col">Mouse</th></tr></thead>
        <tbody />
      </table>
    </ActionMenu>;
  }
  if (mode !== 'menu') {
    return onPreference ? <DashboardPreferenceMenu {...place} mode={mode} settings={layout} save={onPreference} onClose={onClose} /> : null;
  }

  return <ActionMenu {...place} label="Add Apps settings" onClose={onClose}>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
      onClose();
      onOpenAppPage('public-library');
    }}><AppsPreferenceIcon kind="library" />Public Library</button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
      onClose();
      onOpenAppPage('builder');
    }}><AppsPreferenceIcon kind="builder" />Builder</button>
    <button type="button" role="menuitem" tabIndex={-1} disabled={!onAddSeparator} title={!onAddSeparator ? 'Place two panels next to each other' : undefined} onClick={() => {
      onClose();
      onAddSeparator?.();
    }}><AppsPreferenceIcon kind="separator" />Separator</button>
    <hr className="action-menu-divider" />
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('themes')}><AppsPreferenceIcon kind="themes" />Themes</button>
    {onPreference && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('joined')}><AppsPreferenceIcon kind="joined" />Panels</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('verticalScroll')}><AppsPreferenceIcon kind="verticalScroll" />Page overflow</button>
    </>}
    <hr className="action-menu-divider" />
    {onPreference && <button type="button" role="menuitem" tabIndex={-1}
      onClick={() => setMode('widgets')}><AppsPreferenceIcon kind="widgets" />Widgets</button>}
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('shortcuts')}>
      <AppsPreferenceIcon kind="shortcuts" />Shortcuts
    </button>
  </ActionMenu>;
}
