import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { applyDocumentLocale, setLocale } from "./i18n/index.js";
import { I18nProvider } from "./i18n/react.jsx";
import { applyAppFont } from "./lib/fonts";
import { paintLockBackdrop } from "./lib/lockscreen";
import { readShellSync } from "./lib/storage";
import { StoreProvider } from "./store";
import "./index.css";

/* Everything React needs to render comes out of chrome.storage, which answers
   after the first paint. The theme and the typeface are mirrored in
   localStorage, and the lock screen — which every tab opens on — gets a
   stand-in backdrop, so the page opens as itself instead of flashing the
   defaults and correcting itself a frame later. */
const shell = readShellSync();
if (shell?.theme) document.documentElement.dataset.theme = shell.theme;
if (shell?.appFont) applyAppFont(shell.appFont);
setLocale(shell?.locale);
applyDocumentLocale();
paintLockBackdrop();

createRoot(document.getElementById("root")).render(
	<StrictMode>
		<StoreProvider>
			<I18nProvider>
				<App />
			</I18nProvider>
		</StoreProvider>
	</StrictMode>,
);
