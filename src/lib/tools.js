// Pure, offline developer utilities used by the "ابزارهای فوری" tab.

export const uuidV4 = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (crypto.getRandomValues(new Uint8Array(1))[0] / 255) * 16 | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })

export function nanoId(size = 10) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.getRandomValues(new Uint8Array(size))
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

export function randomPassword(len = 20) {
  const sets = [
    'abcdefghijkmnopqrstuvwxyz',
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    '23456789',
    '!@#$%^&*-_=+?',
  ]
  const all = sets.join('')
  const bytes = crypto.getRandomValues(new Uint8Array(len))
  const chars = Array.from(bytes, (b) => all[b % all.length])
  // Guarantee at least one character from each set.
  sets.forEach((set, i) => {
    const pick = crypto.getRandomValues(new Uint8Array(1))[0]
    chars[i] = set[pick % set.length]
  })
  return chars.join('')
}

export const encodeBase64 = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)))

export const decodeBase64 = (b64) => {
  const bin = atob(b64.trim())
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** JWT payload/header decode — no signature verification, just inspection. */
export function decodeJwt(token) {
  const parts = token.trim().split('.')
  if (parts.length < 2) throw new Error('ساختار توکن معتبر نیست (باید سه بخش داشته باشد).')
  const seg = (s) => JSON.parse(decodeBase64(s.replace(/-/g, '+').replace(/_/g, '/')))
  return { header: seg(parts[0]), payload: seg(parts[1]), signature: parts[2] ?? '' }
}

export function formatJson(text, indent = 2) {
  return JSON.stringify(JSON.parse(text), null, indent)
}

export function minifyJson(text) {
  return JSON.stringify(JSON.parse(text))
}

/** Counts keys/arrays so the formatter can report something more useful than "ok". */
export function jsonStats(value) {
  let keys = 0
  let nodes = 0
  let depth = 0
  const walk = (v, d) => {
    nodes++
    depth = Math.max(depth, d)
    if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1))
    else if (v && typeof v === 'object')
      Object.values(v).forEach((x) => {
        keys++
        walk(x, d + 1)
      })
  }
  walk(value, 1)
  return { keys, nodes, depth }
}

const FA_WORDS = `لورم ایپسوم متن ساختگی با تولید سادگی نامفهوم از صنعت چاپ و استفاده از طراحان گرافیک
چاپگرها متون بلکه روزنامه مجله ستون سطر آنچنان لازم برای شرایط فعلی تکنولوژی مورد نیاز کاربردهای
متنوع هدف بهبود ابزارهای کاربردی بسیاری در زبان فارسی ایجاد کرده است تا با نرم‌افزارها شناخت بیشتری
را طراحی اساسا مورد استفاده قرار گیرد`
  .split(/\s+/)
  .filter(Boolean)

const EN_WORDS = `lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor
incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco
laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse
cillum eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident`
  .split(/\s+/)
  .filter(Boolean)

const LENGTHS = { short: [18, 28], medium: [34, 52], long: [60, 90] }

export function generateLorem({ lang = 'fa', paragraphs = 2, length = 'medium' } = {}) {
  const words = lang === 'fa' ? FA_WORDS : EN_WORDS
  const [min, max] = LENGTHS[length] ?? LENGTHS.medium
  const out = []
  for (let p = 0; p < paragraphs; p++) {
    const n = min + Math.floor(Math.random() * (max - min + 1))
    const picked = []
    for (let i = 0; i < n; i++) picked.push(words[Math.floor(Math.random() * words.length)])
    let text = picked.join(' ')
    text = text.charAt(0).toUpperCase() + text.slice(1)
    out.push(text + (lang === 'fa' ? '.' : '.'))
  }
  return out.join('\n\n')
}

export const countWords = (text) => text.trim().split(/\s+/).filter(Boolean).length

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Clipboard API can be blocked when the page is not focused.
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}
