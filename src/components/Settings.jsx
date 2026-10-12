import { useEffect, useRef, useState } from 'react'
import { defaultState, useStore } from '../store'
import { Button, Card, CardHead, Field, Icons, Input, Modal, Switch, useToast } from './ui'
import { toFa } from '../lib/datetime'
import {
  backupFileName,
  decryptBackup,
  downloadText,
  encryptBackup,
  FILE_EXT,
} from '../lib/crypto'
import { storageBytes } from '../lib/storage'
import { fromLegacyTasks } from '../lib/tasks'
import { useTasks } from '../tasks'
import {
  hasPermission,
  isExtension,
  LOCALHOST_ORIGINS,
  removePermission,
  requestPermission,
} from '../lib/browser'

// `swatch` previews the theme itself: page background, a card on top of it and
// the accent — so the button looks like the theme it applies.
const THEMES = [
  { key: 'obsidian', label: 'Obsidian', mode: 'تیره', swatch: ['#12161a', '#1f2630', '#34d399'] },
  { key: 'obsidian-dark', label: 'Obsidian Dark', mode: 'تیره', swatch: ['#111417', '#1f2528', '#31dc7e'] },
  { key: 'obsidian-light', label: 'Obsidian Light', mode: 'روشن', swatch: ['#f5f7f7', '#ffffff', '#047857'] },
  { key: 'sandstone', label: 'Sandstone', mode: 'روشن گرم', swatch: ['#faf7f2', '#fffdfa', '#a16207'] },
  { key: 'nordic', label: 'Nordic', mode: 'تیره', swatch: ['#242933', '#333a47', '#88c0d0'] },
  { key: 'oled', label: 'OLED', mode: 'تیره', swatch: ['#000000', '#0e1114', '#34d399'] },
]

const OPTIONAL = [
  { key: 'tabs', label: 'تب‌های باز مرورگر', hint: 'نمایش، فعال‌سازی و بستن تب‌ها' },
  { key: 'bookmarks', label: 'نشانک‌های کروم', hint: 'خواندن نشانک‌های اخیر' },
  { key: 'topSites', label: 'سایت‌های پربازدید', hint: 'فهرست پربازدیدترین سایت‌ها' },
  { key: 'notifications', label: 'اعلان سیستمی', hint: 'اطلاع پایان جلسه پومودورو' },
]

/* ---------------------------------------------------------- permissions -- */

function PermissionsCard() {
  const toast = useToast()
  const [granted, setGranted] = useState({})

  const refresh = async () => {
    const entries = await Promise.all(
      OPTIONAL.map(async (p) => [p.key, await hasPermission({ permissions: [p.key] })]),
    )
    entries.push(['localhost', await hasPermission({ origins: LOCALHOST_ORIGINS })])
    setGranted(Object.fromEntries(entries))
  }

  useEffect(() => {
    refresh()
  }, [])

  const toggle = async (key, next) => {
    const request = key === 'localhost' ? { origins: LOCALHOST_ORIGINS } : { permissions: [key] }
    const ok = next ? await requestPermission(request) : await removePermission(request)
    if (!ok) toast(next ? 'دسترسی داده نشد' : 'لغو دسترسی ناموفق بود', 'error')
    refresh()
  }

  return (
    <div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
      <h3 className="text-sm font-bold text-fg flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-purple-400" />
        دسترسی‌های اختیاری
      </h3>
      <p className="text-[11px] text-fgMuted leading-relaxed">
        DevTab با کمترین دسترسی ممکن نصب می‌شود. هر قابلیت فقط وقتی فعال می‌شود که شما اجازه بدهید و
        هر لحظه قابل لغو است.
      </p>
      <div className="space-y-3 pt-1">
        {[...OPTIONAL, { key: 'localhost', label: 'پایش پورت‌های لوکال', hint: 'localhost و 127.0.0.1' }].map(
          (p) => (
            <Switch
              key={p.key}
              label={p.label}
              hint={p.hint}
              checked={Boolean(granted[p.key])}
              onChange={(next) => toggle(p.key, next)}
            />
          ),
        )}
      </div>
      {!isExtension && (
        <p className="text-[11px] text-warnSoft/90">
          این بخش فقط وقتی اکستنشن در کروم نصب شده باشد کار می‌کند.
        </p>
      )}
    </div>
  )
}

/* --------------------------------------------------------- backup card -- */

function BackupCard() {
  const { state, replaceAll } = useStore()
  // Tasks are no longer part of `state`, so the envelope has to collect them
  // from IndexedDB itself — otherwise a backup would quietly omit them.
  const { snapshot, replaceAll: replaceTasks, tasks: taskList } = useTasks()
  const taskCount = taskList.length
  const toast = useToast()
  const fileRef = useRef(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pendingFile, setPendingFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [bytes, setBytes] = useState(0)

  useEffect(() => {
    storageBytes().then(setBytes)
  }, [state])

  const doExport = async () => {
    if (password !== confirmPw) return toast('رمز عبور و تکرار آن یکسان نیستند', 'error')
    setBusy(true)
    try {
      const file = await encryptBackup(
        { app: 'DevTab', version: state.version, state, tasks: snapshot() },
        password,
      )
      downloadText(backupFileName(), file)
      toast('فایل پشتیبان رمزنگاری‌شده ساخته شد')
      setExportOpen(false)
      setPassword('')
      setConfirmPw('')
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const pickFile = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setPendingFile({ name: file.name, text: String(reader.result) })
      setPassword('')
      setImportOpen(true)
    }
    reader.onerror = () => toast('خواندن فایل ناموفق بود', 'error')
    reader.readAsText(file)
  }

  const doImport = async () => {
    setBusy(true)
    try {
      const payload = await decryptBackup(pendingFile.text, password)
      const incoming = payload?.state ?? payload
      replaceAll(incoming)

      if (payload?.tasks) {
        await replaceTasks(payload.tasks)
      } else if (Array.isArray(incoming?.tasks) && incoming.tasks.length) {
        // A backup taken before the move: a flat checklist and no taxonomies,
        // so the labels and priorities already in this profile are kept.
        const current = snapshot()
        await replaceTasks({
          tasks: fromLegacyTasks(incoming.tasks),
          labels: current.labels,
          priorities: current.priorities,
        })
      }
      toast('اطلاعات با موفقیت بازیابی شد')
      setImportOpen(false)
      setPendingFile(null)
      setPassword('')
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
      <h3 className="text-sm font-bold text-fg flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-cyan-400" />
        پشتیبان‌گیری رمزنگاری‌شده
      </h3>
      <p className="text-[11px] text-fgMuted leading-relaxed">
        خروجی با الگوریتم <span className="font-mono">AES-256-GCM</span> و کلید مشتق‌شده از رمز عبور
        شما (<span className="font-mono">PBKDF2-SHA256</span>، ۳۱۰٬۰۰۰ تکرار) رمز می‌شود. بدون رمز
        عبور، فایل قابل بازگشایی نیست — حتی توسط ما.
      </p>
      <div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
        <span>حجم تنظیمات و نشانک‌ها</span>
        <span className="text-brand">{toFa((bytes / 1024).toFixed(1))} کیلوبایت</span>
      </div>
      <div className="flex items-center justify-between text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2">
        <span>تسک‌ها در IndexedDB</span>
        <span className="text-brand">{toFa(taskCount)} تسک</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Button variant="primary" onClick={() => setExportOpen(true)}>
          <Icons.download className="w-3.5 h-3.5" />
          خروجی رمزنگاری‌شده
        </Button>
        <Button onClick={() => fileRef.current?.click()}>
          <Icons.upload className="w-3.5 h-3.5" />
          بازیابی از فایل
        </Button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={`.${FILE_EXT}`}
        className="hidden"
        onChange={pickFile}
      />
      <p className="text-[10px] text-fgSubtle font-mono" dir="ltr">
        export-YYYY-MM-DD_HH-mm-ss.{FILE_EXT}
      </p>

      <Modal
        open={exportOpen}
        title="رمز عبور فایل پشتیبان"
        onClose={() => setExportOpen(false)}
        footer={
          <>
            <Button onClick={() => setExportOpen(false)}>انصراف</Button>
            <Button variant="primary" onClick={doExport} disabled={busy || password.length < 4}>
              {busy ? 'در حال رمزنگاری…' : 'ساخت فایل'}
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-2 text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
          <Icons.lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>این رمز هیچ‌جا ذخیره نمی‌شود. اگر آن را فراموش کنید، فایل قابل بازیابی نیست.</span>
        </div>
        <Field label="رمز عبور" hint="حداقل ۴ کاراکتر — ترجیحاً عبارت بلند و یکتا.">
          <Input
            type="password"
            autoFocus
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label="تکرار رمز عبور">
          <Input
            type="password"
            dir="ltr"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && doExport()}
          />
        </Field>
      </Modal>

      <Modal
        open={importOpen}
        title="بازگشایی فایل پشتیبان"
        onClose={() => setImportOpen(false)}
        footer={
          <>
            <Button onClick={() => setImportOpen(false)}>انصراف</Button>
            <Button variant="primary" onClick={doImport} disabled={busy || !password}>
              {busy ? 'در حال بازگشایی…' : 'بازیابی و جایگزینی'}
            </Button>
          </>
        }
      >
        <p className="text-[11px] text-fgMuted font-mono truncate" dir="ltr">
          {pendingFile?.name}
        </p>
        <div className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
          بازیابی، تمام داده‌های فعلی (تسک‌ها، نشانک‌ها، سرویس‌ها و تنظیمات) را جایگزین می‌کند.
        </div>
        <Field label="رمز عبور فایل">
          <Input
            type="password"
            autoFocus
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && doImport()}
          />
        </Field>
      </Modal>
    </div>
  )
}

/* ------------------------------------------------------------------ tab -- */

export default function Settings() {
  const { state, setSettings, replaceAll } = useStore()
  const { resetAll: resetTasks } = useTasks()
  const toast = useToast()
  const s = state.settings
  const [resetOpen, setResetOpen] = useState(false)

  const setPomodoro = (key, value) => {
    const minutes = Math.min(180, Math.max(1, Number(value) || 1))
    setSettings({ pomodoro: { ...s.pomodoro, [key]: minutes } })
  }

  return (
    <div className="space-y-6 fade-in">
      <Card className="p-6 sm:p-8 space-y-6">
        <CardHead
          icon={<Icons.gear className="w-4 h-4" />}
          title="تنظیمات اکستنشن DevTab"
          subtitle="ظاهر، حریم خصوصی، پشتیبان‌گیری محلی و کلیدهای میانبر"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Appearance */}
          <div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-fg flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              پوسته و ظاهر
            </h3>

            <Field label="تم رنگی">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {THEMES.map((t) => {
                  const on = s.theme === t.key
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setSettings({ theme: t.key })}
                      aria-pressed={on}
                      className={`rounded-xl overflow-hidden text-right transition ${
                        on
                          ? 'ring-2 ring-emerald-500 border border-emerald-500'
                          : 'border border-borderDark hover:border-fgSubtle'
                      }`}
                    >
                      <span
                        className="flex items-center gap-1.5 px-2.5 py-3"
                        style={{ background: t.swatch[0] }}
                      >
                        <span
                          className="h-6 flex-1 rounded-md"
                          style={{ background: t.swatch[1], border: `1px solid ${t.swatch[2]}33` }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ background: t.swatch[2] }}
                        />
                      </span>
                      <span className="flex items-center justify-between gap-1 px-2.5 py-1.5 bg-surface">
                        <span
                          className={`text-[11px] truncate ${on ? 'text-fg font-bold' : 'text-fgBody'}`}
                        >
                          {t.label}
                        </span>
                        <span className="text-[9px] text-fgSubtle shrink-0">{t.mode}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </Field>

            <Field label="نام نمایشی" hint="در سلام صفحه اصلی و آواتار استفاده می‌شود.">
              <Input
                value={s.displayName}
                maxLength={24}
                onChange={(e) => setSettings({ displayName: e.target.value })}
                placeholder="DV"
              />
            </Field>

            <div className="space-y-3 pt-1">
              <Switch
                label="حالت مینیمال فوکوس"
                hint="تا وقتی تایمر در حال اجراست (تمرکز یا استراحت) فقط تایمر روشن می‌ماند و کارت‌های تسک و یادداشت کم‌رنگ می‌شوند"
                checked={s.focusMode}
                onChange={(v) => setSettings({ focusMode: v })}
              />
              <Switch
                label="اعداد فارسی"
                hint="نمایش شمارنده‌ها با ارقام فارسی"
                checked={s.faDigits}
                onChange={(v) => setSettings({ faDigits: v })}
              />
              <Switch
                label="پایش خودکار پورت‌ها"
                hint="بررسی سلامت سرویس‌ها هنگام باز شدن تب"
                checked={s.autoProbePorts}
                onChange={(v) => setSettings({ autoProbePorts: v })}
              />
            </div>
          </div>

          {/* Pomodoro */}
          <div className="bg-canvas border border-borderDark rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-fg flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              مدت جلسات پومودورو
            </h3>
            <div className="grid grid-cols-3 gap-3">
              {[
                ['focus', 'تمرکز'],
                ['short', 'استراحت کوتاه'],
                ['long', 'استراحت طولانی'],
              ].map(([key, label]) => (
                <Field key={key} label={label}>
                  <Input
                    type="number"
                    min={1}
                    max={180}
                    dir="ltr"
                    className="text-center code-font"
                    value={s.pomodoro[key]}
                    onChange={(e) => setPomodoro(key, e.target.value)}
                  />
                </Field>
              ))}
            </div>
            <div className="text-[11px] text-fgMuted bg-surface border border-borderDark rounded-xl px-3 py-2 flex items-center justify-between">
              <span>مجموع جلسات انجام‌شده</span>
              <span className="font-mono text-brand">
                {toFa(state.stats.pomodoroSessions)} جلسه / {toFa(state.stats.focusMinutes)} دقیقه
              </span>
            </div>
            <Button
              variant="subtle"
              className="w-full"
              onClick={() => {
                replaceAll({ ...state, stats: defaultState().stats })
                toast('آمار تمرکز صفر شد')
              }}
            >
              صفر کردن آمار تمرکز
            </Button>
          </div>

          <PermissionsCard />
          <BackupCard />
        </div>

        {/* Hotkeys */}
        <div className="bg-canvas border border-borderDark rounded-2xl p-4 text-xs space-y-2">
          <span className="font-bold text-fgBody">کلیدهای میانبر:</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 pt-1">
            {[
              ['۱', 'داشبورد'],
              ['۲', 'تمرکز'],
              ['۳', 'ابزارهای فوری'],
              ['۴', 'تب‌ها و نشانک‌ها'],
              ['۵', 'هوش لوکال'],
              ['۶', 'تنظیمات'],
              ['Esc', 'بستن پنجره‌ها'],
            ].map(([key, label]) => (
              <div
                key={key}
                className="p-2 rounded-lg bg-surface border border-borderDark text-center text-fgBody"
              >
                <kbd className="font-mono text-brand">{key}</kbd> {label}
              </div>
            ))}
          </div>
        </div>

        {/* Danger zone */}
        <div className="bg-rose-500/5 border border-rose-500/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-dangerSoft">بازنشانی کامل</h3>
            <p className="text-[11px] text-fgMuted mt-1">
              همه تسک‌ها، نشانک‌ها، سرویس‌ها و تنظیمات به حالت اولیه برمی‌گردند.
            </p>
          </div>
          <Button variant="danger" className="shrink-0" onClick={() => setResetOpen(true)}>
            <Icons.trash className="w-3.5 h-3.5" />
            بازنشانی DevTab
          </Button>
        </div>
      </Card>

      <Modal
        open={resetOpen}
        title="بازنشانی کامل؟"
        onClose={() => setResetOpen(false)}
        footer={
          <>
            <Button onClick={() => setResetOpen(false)}>انصراف</Button>
            <Button
              variant="danger"
              onClick={async () => {
                replaceAll(defaultState())
                // chrome.storage and the task database are two stores now;
                // half a reset would leave old tasks beside fresh settings.
                await resetTasks()
                setResetOpen(false)
                toast('DevTab به حالت اولیه بازگشت')
              }}
            >
              بله، همه چیز پاک شود
            </Button>
          </>
        }
      >
        <p className="text-xs text-fgBody leading-relaxed">
          این کار بازگشت‌پذیر نیست. اگر هنوز خروجی رمزنگاری‌شده نگرفته‌اید، ابتدا یک پشتیبان تهیه کنید.
        </p>
      </Modal>
    </div>
  )
}
