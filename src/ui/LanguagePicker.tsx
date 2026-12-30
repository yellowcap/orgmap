import { LANGUAGES, setLang, t, useLang, type Lang } from "../i18n";

/** Shows the two-letter code; the native list, opened by an invisible select on top, has full names. */
export function LanguagePicker() {
  const lang = useLang();
  return (
    <span className="lang">
      <span className="item-label" aria-hidden="true">
        {t("common.language")}
      </span>
      <span aria-hidden="true">{lang.toUpperCase()}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} title={t("common.language")} aria-label={t("common.language")}>
        {LANGUAGES.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </span>
  );
}
