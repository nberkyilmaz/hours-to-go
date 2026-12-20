import { today } from '../model/entry';
import type { GoalId, Profile } from '../model/profile';
import { GOALS } from '../rules/goals';
import { t } from '../i18n';

type UpdateProfile = (fn: (p: Profile) => Profile) => unknown;

/** The licences and ratings held, each with the day it was issued. In Profile and the setup (D74). */
export function HeldList({ profile, updateProfile }: { profile: Profile; updateProfile: UpdateProfile }) {
  const toggle = (id: GoalId, on: boolean) =>
    updateProfile((p) => {
      const held = { ...p.held };
      if (on) held[id] = { date: '' };
      else delete held[id];
      return { ...p, held };
    });
  return (
    <ul className="held-list">
      {GOALS.map((g) => {
        const held = profile.held[g.id];
        return (
          <li key={g.id}>
            <label className="toggle">
              <input type="checkbox" checked={held !== undefined} onChange={(e) => toggle(g.id, e.target.checked)} />
              <span>{t(g.name)}</span>
            </label>
            {held && (
              <label className="inline-field">
                <span>{t('Issued')}</span>
                <input
                  type="date"
                  max={today()}
                  value={held.date}
                  onChange={(e) => updateProfile((p) => ({ ...p, held: { ...p.held, [g.id]: { date: e.target.value } } }))}
                />
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );
}
