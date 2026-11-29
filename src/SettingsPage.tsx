export const settingsSections = [
  { id: 'profile', label: 'Perfil' },
  { id: 'subscription', label: 'Assinatura' },
  { id: 'tell-a-friend', label: 'Tell a friend' },
  { id: 'themes', label: 'Themes' },
] as const;

export type SettingsSection = typeof settingsSections[number]['id'];

export function SettingsPage({ section, select }: {
  section: SettingsSection;
  select: (section: SettingsSection) => void;
}) {
  return <div className="settings-page">
    <nav aria-label="Settings" className="settings-sidebar">
      {settingsSections.map(({ id, label }) => <button className="dashboard-link" key={id} type="button"
        aria-current={section === id ? 'page' : undefined} onClick={() => select(id)}>{label}</button>)}
    </nav>
    <section aria-label={settingsSections.find(({ id }) => id === section)?.label} />
  </div>;
}
