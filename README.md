# DevTab — New Tab Dashboard

A Chrome / Firefox (Manifest V3) extension that replaces the New Tab page with a
fast, offline-first productivity dashboard for developers: focus timer, tasks,
sticky notes, developer tools, payment schedules, tab manager, and a
customizable lock screen.

Built with React + Vite + Tailwind. **Bilingual: English (default) and Persian
(فارسی)**, with full right-to-left layout support.

![Dashboard](docs/screenshots/dashboard.png)

## Screenshots

| | |
| --- | --- |
| ![Lock screen](docs/screenshots/lock-screen.png) <br> **Lock screen** with widgets and wallpapers | ![Focus](docs/screenshots/focus.png) <br> **Focus**: Pomodoro timer and tasks |
| ![Notes](docs/screenshots/notes.png) <br> **Notes**: sticky-note board with rich text | ![Tools](docs/screenshots/tools.png) <br> **Instant tools**: JSON, Base64, JWT, hashes, colors, images |
| ![Schedules](docs/screenshots/schedules.png) <br> **Schedules**: due dates and installments | ![Settings](docs/screenshots/settings.png) <br> **Settings**: themes, language, backup and sync |

The whole interface is also available in **Persian (فارسی)** with a full right-to-left layout. Switch to it in **Settings → Appearance → Language**.

## Features

- **Dashboard**: live clock and date, a configurable hero card, a "today" overview (focus sessions, open and overdue tasks), and real HTTP health checks for your local dev ports.
- **Focus**: a Pomodoro timer with three configurable modes. It counts from wall-clock time, so it stays accurate in background tabs, and supports system notifications. Includes an optional minimal focus mode and a full task manager with a list or kanban view.
- **Tasks**: projects, user-defined labels and priorities, due dates, reminders, recurrence, subtasks, and per-task focus stats. Export to JSON, CSV or Markdown.
- **Notes**: a sticky-note wall with a sanitized rich-text editor.
- **Instant tools**: JSON formatter/validator, Base64, URL, SHA hashes, JWT decoder, UUID and password generators, epoch timestamps, Lorem ipsum, a color studio, an image toolkit, image → PDF, and a clipboard manager.
- **Schedules**: recurring payments and due dates, with alerts.
- **Tab manager**: open tabs, recent bookmarks, top sites, and custom bookmark columns.
- **Lock screen**: wallpapers, glass effects, and draggable widgets (clock, calendar, weather, links).
- **Local AI (Ollama)**: streaming chat with a model running on your own machine. The transcript is encrypted.
- **Backup & sync**: encrypted `.he-tlg` file, Chrome sync storage, GitHub Gist, a synced folder, or Google Drive AppData.
- **Six themes**, a choice of app fonts, and English/Persian UI.

Everything runs locally. No analytics and no remote servers, apart from the optional ones you enable (weather, Gist, Drive).

## Installation

### From a release

1. Download the latest release from the [Releases](../../releases) page:
   - `devtab-<version>-chrome.zip` (Chrome, Edge or Brave in developer mode)
   - `devtab-<version>-firefox.xpi` (Firefox)
   - `devtab-<version>-chrome.crx` (a signed package; most browsers only accept it through enterprise policy)
2. **Chrome / Edge / Brave**: unzip it, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the unzipped folder.
3. **Firefox**: open `about:addons` → ⚙ → **Install Add-on From File…** and select the `.xpi`.
4. Open a new tab. Chrome may ask you to **Keep changes**; confirm it.

### From source

Requires Node.js 20+ and pnpm (or npm).

```bash
pnpm install
pnpm build          # Chrome build in dist/, Firefox build in dist-firefox/, packages in release/
```

Then load `dist/` with **Load unpacked** as described above.

`pnpm build:vite` builds only `dist/`. Packing a `.crx` (`pnpm crx`) needs the private signing key `devtab-key.pem` in the project root. The key is git-ignored and keeps the extension ID stable.

### Development

```bash
pnpm dev
```

This runs the page in a normal browser tab. In this mode, data is stored in
`localStorage` and Chrome extension APIs are not available.

```bash
pnpm test           # unit tests (node:test)
pnpm check          # Biome lint + format check
```

## Updating

Your data lives in the browser profile (`chrome.storage` and IndexedDB), so updating never erases it. Taking a backup first is still a good habit: **Settings → Backup**.

- **Unpacked install from a release**: download the new zip and unzip it **over the same folder**. Then click the ↻ reload button on the DevTab card in `chrome://extensions`. If you unzip to a new folder instead, Chrome will treat it as a different extension unless the manifest `key` is unchanged (it is in official releases).
- **Built from source**:

  ```bash
  git pull
  pnpm install
  pnpm build
  ```

  Then reload the extension in `chrome://extensions`.
- **Firefox**: install the new `.xpi`. It replaces the old version in place.

## Releasing

Releases are built and published by GitHub Actions ([.github/workflows/release.yml](.github/workflows/release.yml)) whenever a `vX.Y.Z` tag is pushed.

```bash
pnpm release patch --push     # or minor / major / 2.10.0
```

`scripts/release.mjs` bumps the version in both `package.json` and `public/manifest.json`, commits the change, creates the tag and pushes it. The workflow then:

1. Checks that the tag matches the manifest version.
2. Runs the linter and the tests.
3. Builds the extension.
4. Publishes a GitHub Release with `devtab-<v>-chrome.zip`, `devtab-<v>-chrome.crx`, `devtab-<v>-firefox.xpi`, `SHA256SUMS.txt` and auto-generated release notes.

Repository secrets (**Settings → Secrets and variables → Actions**):

| Secret | Required | Purpose |
| --- | --- | --- |
| `CRX_PRIVATE_KEY` | for `.crx` | Contents of `devtab-key.pem`. Without it, the `.crx` is skipped. The zip and xpi are still published. |
| `AMO_JWT_ISSUER`, `AMO_JWT_SECRET` | optional | [addons.mozilla.org API keys](https://addons.mozilla.org/developers/addon/api/key/). When set, the `.xpi` is signed (unlisted channel), so it installs permanently in regular Firefox. |

```bash
gh secret set CRX_PRIVATE_KEY < devtab-key.pem
```

To test a build without publishing, run the workflow manually (**Actions → Release → Run workflow**). The files appear as workflow artifacts.

## Language

Open **Settings → Appearance → Language** and choose **English** or **فارسی**. The choice is saved with your settings and applies immediately, including the text direction. English is the default.

The browser's own UI (the extension name in `chrome://extensions`) follows the browser language through `_locales/`.

### How translations work

| Location | Purpose |
| --- | --- |
| `src/i18n/index.js` | Framework-free core: `t(key, params)`, plural forms (`key_one` / `key_other` via `Intl.PluralRules`), `{name}` interpolation, English fallback, digit localization |
| `src/i18n/react.jsx` | `I18nProvider`, `useT()`, `useI18n()`. Sets `<html lang dir>` |
| `src/i18n/locales/<lang>/<namespace>.json` | Messages, one file per feature area (`settings`, `tasks`, `tools`, …) |
| `public/_locales/<lang>/messages.json` | Chrome-native strings for the manifest (name, description) |

To add a language:

1. Copy `src/i18n/locales/en/` to `src/i18n/locales/<code>/` and translate the values.
2. Register it in `LOCALES` and `MESSAGES` in `src/i18n/index.js`.
3. Optionally add `public/_locales/<code>/messages.json`.

Missing keys fall back to English.

## Backup & sync

All five paths share one envelope format ([src/lib/backupenvelope.js](src/lib/backupenvelope.js)) and one file name (`devtab-backup.json`). A backup written by one method can be restored by any other.

| Method | What you need to do | Size limit | Cost |
| --- | --- | --- | --- |
| `.he-tlg` file | Move the file yourself | none | — |
| Chrome sync storage | Nothing | 100 KB | — |
| GitHub Gist | Create a token with the `gist` scope | none | — |
| Synced folder | Pick a folder (Dropbox, Drive Desktop, Syncthing…) | none | — |
| Google Drive AppData | Nothing (after OAuth setup, below) | none | Your own Google Cloud project |

**Encrypted file (`.he-tlg`)**: the key is derived with PBKDF2-SHA256 (310,000 iterations, random 16-byte salt), and data is encrypted with AES-256-GCM (random 12-byte IV). The password is never stored.

**GitHub Gist**: DevTab creates a *secret* gist and keeps updating that same gist. The token is encrypted in IndexedDB with a non-extractable AES-GCM key. Note that a "secret" gist is unlisted, not private: anyone with its URL can read it. For that reason, chat history and other encrypted data are never included in cloud backups.

**Google Drive** writes to the hidden `appDataFolder` and only requests the `drive.appdata` scope. It needs your own OAuth client:

1. Create a project in [Google Cloud Console](https://console.cloud.google.com/) and enable **Google Drive API**.
2. Configure the **OAuth consent screen** (External) and add your account under **Test users**.
3. Go to **Credentials → OAuth client ID → Chrome Extension** and use the extension ID `igfgcdnfkfdlgakikhiomcakjjlnlced`.
4. Replace `REPLACE_WITH_YOUR_GOOGLE_OAUTH_CLIENT_ID…` in `public/manifest.json`, rebuild, and reload.

The fixed `key` in the manifest keeps that ID identical on every machine. Both `chrome.storage.sync` and OAuth depend on it.

## Privacy & encryption

- The **chat history** is stored in IndexedDB, encrypted with AES-256-GCM. It has two key modes ([src/lib/vault.js](src/lib/vault.js)):
  - **Device** (default): a non-extractable random key.
  - **Password**: the key never touches disk; you unlock it once per browser session.
- **Note HTML** is sanitized both on paste and on load ([src/lib/richtext.js](src/lib/richtext.js)). Scripts, event handlers, remote images and `javascript:` links are removed.
- **Tasks** are stored unencrypted in their own IndexedDB database, so they can be filtered, sorted and exported. Use an encrypted backup if you need them protected at rest.

## Permissions

Only `storage`, `favicon`, `geolocation`, `clipboardWrite` and `identity` are required. Everything else is optional: it is requested only when you use the feature that needs it, and you can revoke it in **Settings**.

| Permission | Used for |
| --- | --- |
| `tabs` | Listing open tabs |
| `bookmarks` | Recent bookmarks |
| `topSites` | Most-visited sites |
| `notifications`, `alarms` | Pomodoro and task/schedule reminders, even after the tab is closed |
| `clipboardRead` | Clipboard manager |
| `http://localhost/*`, `http://127.0.0.1/*` | Port health checks and a local Ollama server |
| `https://api.github.com/*` | Gist sync |
| `http://*/*`, `https://*/*` | Only if you point Ollama at another host |

If Ollama rejects requests with a CORS error, start it with `OLLAMA_ORIGINS=chrome-extension://*`.

## Project structure

```
public/manifest.json      MV3 manifest (new-tab override)
public/_locales/          Chrome-native translations (name/description)
public/background.js      Service worker: scheduled notifications and alarms
public/fonts/             Vazirmatn + JetBrains Mono (bundled; CSP forbids CDNs)
src/i18n/                 Translation core, React bindings and locale files
src/store.jsx             Global settings state with auto-save
src/tasks.jsx             Task state, mounted above the tab switch
src/schedules.jsx         Schedule state
src/chat.jsx              Ollama chat engine (survives tab switches)
src/components/           One component per tab / card
src/lib/                  Pure, tested logic (tasks, schedules, crypto, codecs, …)
scripts/                  Firefox build and CRX packaging
tests/                    node:test unit tests
```

## License

All rights reserved by the author unless a license file states otherwise.
