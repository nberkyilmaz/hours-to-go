import { chooseLang, lang } from '../i18n';

/** Where the app opens again after the reload a new language takes, read once by the app (D77). */
export const REOPEN_KEY = 'hours-to-go/reopen';

/** Names the other language in that language, so someone who can't read this page can still find it. */
export function LanguageSwitch({ reopen }: { reopen?: string }) {
  const other = lang() === 'fr' ? 'en' : 'fr';
  const choose = () => {
    if (reopen) {
      try {
        sessionStorage.setItem(REOPEN_KEY, reopen);
      } catch {
        // Then it opens where it always does.
      }
    }
    chooseLang(other);
  };
  return (
    <button type="button" className="link" lang={other === 'fr' ? 'fr-CA' : 'en-CA'} onClick={choose}>
      {other === 'fr' ? 'Français' : 'English'}
    </button>
  );
}
