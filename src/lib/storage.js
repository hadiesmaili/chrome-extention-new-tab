// Thin persistence layer: chrome.storage.local inside the extension, plain
// localStorage when the page runs under `npm run dev`.

const KEY = 'devtab:state'
const hasChrome = typeof chrome !== 'undefined' && chrome.storage?.local

export const isExtension = Boolean(hasChrome)

export async function loadState() {
  if (hasChrome) {
    const got = await chrome.storage.local.get(KEY)
    return got[KEY] ?? null
  }
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export async function saveState(state) {
  if (hasChrome) {
    await chrome.storage.local.set({ [KEY]: state })
    return
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* quota or private mode — nothing worth breaking the UI over */
  }
}

export async function clearState() {
  if (hasChrome) await chrome.storage.local.remove(KEY)
  else localStorage.removeItem(KEY)
}

export async function storageBytes() {
  if (hasChrome && chrome.storage.local.getBytesInUse) {
    return chrome.storage.local.getBytesInUse(KEY)
  }
  return new Blob([localStorage.getItem(KEY) ?? '']).size
}
