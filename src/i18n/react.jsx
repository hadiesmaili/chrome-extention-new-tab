import { createContext, useContext, useEffect, useMemo } from "react";
import { useStore } from "../store";
import {
	applyDocumentLocale,
	DEFAULT_LOCALE,
	getDir,
	getIntlLocale,
	isLocale,
	setLocale,
	t,
} from "./index.js";

const I18nContext = createContext(null);

/**
 * Binds the module-level locale to `settings.locale` and exposes it to React.
 * The locale is set during render (not in an effect) so lib helpers that call
 * `t()` while a child renders already see the new language on that same pass.
 */
export function I18nProvider({ children }) {
	const { state, setSettings } = useStore();
	const locale = isLocale(state.settings.locale)
		? state.settings.locale
		: DEFAULT_LOCALE;
	setLocale(locale);

	useEffect(() => applyDocumentLocale(locale), [locale]);

	const value = useMemo(
		() => ({
			locale,
			dir: getDir(locale),
			intl: getIntlLocale(locale),
			isRtl: getDir(locale) === "rtl",
			setLocale: (next) => setSettings({ locale: next }),
			t: (key, params) => t(key, params, locale),
		}),
		[locale, setSettings],
	);

	return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** `{ t, locale, dir, intl, isRtl, setLocale }` for the active language. */
export function useI18n() {
	const ctx = useContext(I18nContext);
	if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
	return ctx;
}

/** Shorthand for components that only need the translate function. */
export const useT = () => useI18n().t;
