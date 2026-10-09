// Encrypted-at-rest store for the chat transcript, in IndexedDB.
//
// Two key modes, picked by the user:
//
//   device      (default) A random AES-GCM key generated with
//               `extractable: false` and kept as a CryptoKey object in
//               IndexedDB. WebCrypto will use it but will not hand its bytes
//               to JavaScript, so neither the database file nor a script in
//               this page can read the key out. It protects the transcript
//               from anything that merely reads the profile directory — it
//               does NOT protect it from code running as this extension,
//               because that code can simply ask WebCrypto to decrypt.
//
//   passphrase  The key is derived from a passphrase (PBKDF2-SHA256, 310k
//               iterations) and never stored on disk — only in
//               chrome.storage.session, which the browser drops when it
//               quits. Nothing on disk can be decrypted without the
//               passphrase, so this is the mode to choose if the goal is
//               "nobody else can read it". Cost: one unlock per browser
//               session.
//
// Records are AES-GCM with a fresh 12-byte IV, so the tag also detects
// tampering.

const DB_NAME = 'devtab-vault'
const DB_VERSION = 1
const STORE_META = 'meta'
const STORE_DATA = 'data'

const META_KEY = 'deviceKey'
const META_PASS = 'passphrase'
const DATA_HISTORY = 'chatHistory'

const SESSION_KEY = 'devtab:vaultKey'
const VERIFIER = 'devtab-vault-v1'
const ITERATIONS = 310000

const enc = new TextEncoder()
const dec = new TextDecoder()

/* ------------------------------------------------------------ indexeddb -- */

let dbPromise = null

function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META)
      if (!db.objectStoreNames.contains(STORE_DATA)) db.createObjectStore(STORE_DATA)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

async function idbGet(store, key) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(key)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbSet(store, key, value) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function idbDelete(store, key) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/* --------------------------------------------------------- session cache -- */

// chrome.storage.session lives in memory for the life of the browser process
// and is never written to disk, so an unlocked passphrase survives opening a
// new tab without the key ever being persisted.
const session = {
  async get() {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      const got = await chrome.storage.session.get(SESSION_KEY)
      return got[SESSION_KEY] ?? null
    }
    try {
      const raw = sessionStorage.getItem(SESSION_KEY)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  },
  async set(value) {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.set({ [SESSION_KEY]: value })
      return
    }
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(value))
    } catch {
      /* ignore */
    }
  },
  async clear() {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.remove(SESSION_KEY)
      return
    }
    try {
      sessionStorage.removeItem(SESSION_KEY)
    } catch {
      /* ignore */
    }
  },
}

/* ------------------------------------------------------------- key mgmt -- */

const toB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

async function getDeviceKey() {
  let key = await idbGet(STORE_META, META_KEY)
  if (!key) {
    // extractable: false — the raw bytes never become reachable from JS.
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ])
    await idbSet(STORE_META, META_KEY, key)
  }
  return key
}

async function derivePassKey(passphrase, salt, iterations = ITERATIONS, extractable = false) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  )
}

/** The key for this session, or null when a passphrase vault is still locked. */
let memoryKey = null

async function activeKey() {
  const pass = await idbGet(STORE_META, META_PASS)
  if (!pass) return getDeviceKey()
  if (memoryKey) return memoryKey

  const cached = await session.get()
  if (cached?.raw) {
    memoryKey = await crypto.subtle.importKey(
      'raw',
      fromB64(cached.raw),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
    return memoryKey
  }
  return null
}

/* ------------------------------------------------------------- records -- */

async function encryptRecord(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(JSON.stringify(value)),
  )
  return { v: 1, iv: toB64(iv), ct: toB64(ct) }
}

async function decryptRecord(key, record) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(record.iv) },
    key,
    fromB64(record.ct),
  )
  return JSON.parse(dec.decode(plain))
}

/* ----------------------------------------------------------------- api -- */

export const vault = {
  async mode() {
    return (await idbGet(STORE_META, META_PASS)) ? 'passphrase' : 'device'
  },

  /** True only in passphrase mode with no key in this browser session. */
  async isLocked() {
    const pass = await idbGet(STORE_META, META_PASS)
    if (!pass) return false
    return (await activeKey()) === null
  },

  async unlock(passphrase) {
    const pass = await idbGet(STORE_META, META_PASS)
    if (!pass) return true
    const key = await derivePassKey(passphrase, fromB64(pass.salt), pass.iterations, true)
    try {
      const probe = await decryptRecord(key, pass.verifier)
      if (probe !== VERIFIER) return false
    } catch {
      return false
    }
    const raw = await crypto.subtle.exportKey('raw', key)
    await session.set({ raw: toB64(raw) })
    memoryKey = key
    return true
  },

  async lock() {
    memoryKey = null
    await session.clear()
  },

  /** Re-encrypts whatever is stored under a passphrase-derived key. */
  async enablePassphrase(passphrase) {
    if (!passphrase || passphrase.length < 4) {
      throw new Error('رمز عبور باید حداقل ۴ کاراکتر باشد.')
    }
    const history = await this.loadHistory()

    const salt = crypto.getRandomValues(new Uint8Array(16))
    const key = await derivePassKey(passphrase, salt, ITERATIONS, true)
    const verifier = await encryptRecord(key, VERIFIER)
    await idbSet(STORE_META, META_PASS, {
      salt: toB64(salt),
      iterations: ITERATIONS,
      verifier,
    })

    const raw = await crypto.subtle.exportKey('raw', key)
    await session.set({ raw: toB64(raw) })
    memoryKey = key

    await idbSet(STORE_DATA, DATA_HISTORY, await encryptRecord(key, history))
    // The device key is no longer the one protecting anything.
    await idbDelete(STORE_META, META_KEY)
  },

  /** Back to the device key; the transcript is kept and re-encrypted. */
  async disablePassphrase() {
    const history = await this.loadHistory()
    await idbDelete(STORE_META, META_PASS)
    memoryKey = null
    await session.clear()
    const key = await getDeviceKey()
    await idbSet(STORE_DATA, DATA_HISTORY, await encryptRecord(key, history))
  },

  async loadHistory() {
    const record = await idbGet(STORE_DATA, DATA_HISTORY)
    if (!record) return []
    const key = await activeKey()
    if (!key) return []
    try {
      const value = await decryptRecord(key, record)
      return Array.isArray(value) ? value : []
    } catch {
      // Wrong key or a tampered record — never silently return half a chat.
      return []
    }
  },

  async saveHistory(history) {
    const key = await activeKey()
    if (!key) return false
    await idbSet(STORE_DATA, DATA_HISTORY, await encryptRecord(key, history))
    return true
  },

  async clearHistory() {
    await idbDelete(STORE_DATA, DATA_HISTORY)
  },

  /** Drops the transcript, the passphrase record and the device key. */
  async destroy() {
    await idbDelete(STORE_DATA, DATA_HISTORY)
    await idbDelete(STORE_META, META_PASS)
    await idbDelete(STORE_META, META_KEY)
    memoryKey = null
    await session.clear()
  },
}
