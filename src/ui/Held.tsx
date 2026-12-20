import { today } from '../model/entry';
import type { GoalId, Profile } from '../model/profile';
import { GOALS } from '../rules/goals';
import { t } from '../i18n';

type UpdateProfile = (fn: (p: Profile) => Profile) => unknown;

/**
 * The licences and ratings held, each with the day it was issued. In Profile and the setup (D74). With `moveGoal`,
 * ticking the one being worked on moves the goal on to the first not held, as the first card did: however the setup
 * is left afterwards, Progress doesn't open on a licence already held.
 */
export function HeldList({ profile, updateProfile, moveGoal = false }: { profile: Profile; updateProfile: UpdateProfile; moveGoal?: boolean }) {
  const toggle = (id: GoalId, on: boolean) =>
    updateProfile((p) => {
      const held = { ...p.held };
      if (on) held[id] = { date: '' };
      else delete held[id];
      const next = moveGoal && on && p.focus === id ? GOALS.find((g) => held[g.id] === undefined) : undefined;
      return { ...p, held, ...(next ? { focus: next.id } : {}) };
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
