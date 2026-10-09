import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MAX_HISTORY, useStore } from '../store'
import { Button, Card, Field, Icons, Input, Modal, Select, Switch, useToast } from './ui'
import { nanoId, copyToClipboard } from '../lib/tools'
import { pad2, toFa } from '../lib/datetime'
import {
  DEFAULT_ENDPOINT,
  DEFAULT_SYSTEM_PROMPT,
  errorMessage,
  HttpOllamaTransport,
  normalizeEndpoint,
  OllamaError,
  requestEndpointPermission,
} from '../lib/ollama'

/* --------------------------------------------------------- answer markup -- */

/**
 * Splits an answer into plain text and fenced code blocks. Mirrors the
 * prototype's renderAnswer, but returns data instead of mutating the DOM.
 */
export function splitAnswer(text) {
  const parts = []
  const re = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g
  let last = 0
  let m
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ type: 'text', value: text.slice(last, m.index) })
    parts.push({ type: 'code', lang: m[1].trim(), value: m[2] })
    last = re.lastIndex
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) })
  return parts.filter((p) => p.value !== '')
}

function CodeBlock({ lang, value }) {
  const toast = useToast()
  return (
    <div className="my-2 rounded-xl border border-borderDark bg-canvas overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-borderDark/70">
        <span className="text-[10px] font-mono text-fgSubtle">{lang || 'code'}</span>
        <button
          type="button"
          className="text-[10px] text-fgMuted hover:text-brand transition flex items-center gap-1"
          onClick={async () => {
            await copyToClipboard(value)
            toast('قطعه کد کپی شد')
          }}
        >
          <Icons.copy className="w-3 h-3" />
          کپی
        </button>
      </div>
      <pre className="code-font text-[11px] leading-relaxed p-3 overflow-x-auto text-fgBody">
        {value}
      </pre>
    </div>
  )
}

const Answer = ({ text }) => (
  <>
    {splitAnswer(text).map((part, i) =>
      part.type === 'code' ? (
        <CodeBlock key={i} lang={part.lang} value={part.value} />
      ) : (
        <span key={i} className="whitespace-pre-wrap break-words">
          {part.value}
        </span>
      ),
    )}
  </>
)

/* -------------------------------------------------------------- message -- */

function Message({ message, streaming, showThinking, userInitials }) {
  const isUser = message.role === 'user'
  const [open, setOpen] = useState(showThinking)

  useEffect(() => setOpen(showThinking), [showThinking])

  // RTL: a normal row starts on the right, so the user sits there and the
  // assistant row is reversed over to the left.
  return (
    <article className={`flex gap-2.5 ${isUser ? '' : 'flex-row-reverse'}`}>
      <div
        className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center text-xs font-bold ${
          isUser
            ? 'bg-elevated border border-borderDark text-fgBody'
            : 'bg-emerald-500/15 border border-emerald-500/30 text-brand'
        }`}
      >
        {isUser ? userInitials : '✳'}
      </div>

      <div className={`min-w-0 max-w-[85%] space-y-1.5 ${isUser ? 'items-end' : ''}`}>
        {message.thinking && (
          <details
            open={open}
            onToggle={(e) => setOpen(e.currentTarget.open)}
            className="rounded-xl border border-amber-500/25 bg-amber-500/5 overflow-hidden"
          >
            <summary className="cursor-pointer select-none px-3 py-1.5 text-[11px] text-warnSoft flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full bg-amber-400 ${streaming ? 'animate-pulse' : ''}`} />
              {streaming ? 'در حال فکر کردن…' : 'تفکر مدل'}
            </summary>
            <div className="px-3 pb-2.5 text-[11px] text-warnSoft/70 leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto">
              {message.thinking}
            </div>
          </details>
        )}

        <div
          dir="auto"
          className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
            isUser
              ? 'bg-emerald-500/10 border border-emerald-500/25 text-fgBody'
              : 'bg-canvas border border-borderDark text-fgBody'
          }`}
        >
          {message.content ? (
            <Answer text={message.content} />
          ) : streaming ? (
            <span className="inline-flex gap-1 py-1">
              {[0, 150, 300].map((d) => (
                <span
                  key={d}
                  className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-pulse"
                  style={{ animationDelay: `${d}ms` }}
                />
              ))}
            </span>
          ) : (
            <span className="text-fgSubtle">—</span>
          )}
        </div>

        {message.error && (
          <p className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-1.5">
            {message.error}
          </p>
        )}
      </div>
    </article>
  )
}

/* ------------------------------------------------------------------ tab -- */

const STATUS = {
  disconnected: { label: 'قطع', cls: 'bg-slate-500/15 text-fgMuted border-slate-500/30', dot: 'bg-slate-500' },
  connecting: { label: 'در حال اتصال', cls: 'bg-amber-500/15 text-warnSoft border-amber-500/30', dot: 'bg-amber-400 animate-pulse' },
  connected: { label: 'متصل', cls: 'bg-emerald-500/15 text-brandSoft border-emerald-500/30', dot: 'bg-emerald-400' },
  streaming: { label: 'در حال پاسخ', cls: 'bg-emerald-500/15 text-brandSoft border-emerald-500/30', dot: 'bg-emerald-400 animate-pulse' },
  error: { label: 'خطا', cls: 'bg-rose-500/15 text-dangerSoft border-rose-500/30', dot: 'bg-rose-500' },
}

export default function LocalAI() {
  const { state, update } = useStore()
  const toast = useToast()
  const cfg = state.ollama

  const [status, setStatus] = useState('disconnected')
  const [models, setModels] = useState([])
  const [draft, setDraft] = useState('')
  const [streamId, setStreamId] = useState(null)
  const [stage, setStage] = useState('')
  const [events, setEvents] = useState([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [form, setForm] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const abortRef = useRef(null)
  const scrollRef = useRef(null)
  const inputRef = useRef(null)
  const endpointRef = useRef(cfg.endpoint)
  endpointRef.current = cfg.endpoint

  // One transport for the component's lifetime; it reads the endpoint lazily so
  // a settings change takes effect without rebuilding it.
  const transport = useMemo(() => new HttpOllamaTransport(() => endpointRef.current), [])

  const setCfg = useCallback(
    (patch) => update((prev) => ({ ...prev, ollama: { ...prev.ollama, ...patch } })),
    [update],
  )

  const log = useCallback((message, isError = false) => {
    const now = new Date()
    setEvents((prev) =>
      [...prev, { id: nanoId(), time: `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`, message, isError }].slice(-120),
    )
  }, [])

  /* ------------------------------------------------------------ connect -- */

  const connect = useCallback(
    async (rawEndpoint) => {
      let endpoint
      try {
        endpoint = normalizeEndpoint(rawEndpoint ?? cfg.endpoint)
      } catch (err) {
        setStatus('error')
        setFeedback({ ok: false, text: errorMessage(err) })
        log(errorMessage(err), true)
        return false
      }
      setStatus('connecting')
      setFeedback({ ok: null, text: 'در حال آزمایش ارتباط با Ollama…' })
      log(`اتصال به ${endpoint}`)
      try {
        const allowed = await requestEndpointPermission(endpoint)
        if (!allowed)
          throw new OllamaError(
            'دسترسی شبکه برای این میزبان داده نشد. برای اتصال به یک سرور در شبکهٔ محلی، اجازه را تأیید کنید.',
            'PERMISSION_DENIED',
          )
        endpointRef.current = endpoint
        log('GET /api/tags')
        const list = await transport.models()
        setModels(list)
        const keep = list.some((m) => m.name === cfg.model) ? cfg.model : (list[0]?.name ?? '')
        setCfg({ endpoint, model: keep })
        setStatus('connected')
        setFeedback({
          ok: true,
          text: list.length
            ? `اتصال موفق بود؛ ${toFa(list.length)} مدل در دسترس است.`
            : 'اتصال برقرار شد، اما هیچ مدلی نصب نشده است.',
        })
        log(`متصل شد${list.length ? ` · ${list.length} مدل` : ''}`)
        return true
      } catch (err) {
        const text = errorMessage(err, endpoint)
        setStatus('error')
        setFeedback({ ok: false, text })
        log(`خطا ${err instanceof OllamaError ? err.code : 'CONNECTION'}: ${text}`, true)
        return false
      }
    },
    [cfg.endpoint, cfg.model, setCfg, log, transport],
  )

  // Verify the saved endpoint once when the tab first mounts.
  const bootstrapped = useRef(false)
  useEffect(() => {
    if (bootstrapped.current) return
    bootstrapped.current = true
    connect()
  }, [connect])

  /* --------------------------------------------------------------- send -- */

  const scrollToEnd = () => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }

  useEffect(scrollToEnd, [cfg.history.length, streamId])

  const send = async (text) => {
    const clean = text.trim()
    if (!clean || abortRef.current) return

    if (status !== 'connected' && status !== 'streaming') {
      const ok = await connect()
      if (!ok) {
        toast('ابتدا اتصال به Ollama را برقرار کنید', 'error')
        openSettings()
        return
      }
    }
    if (!cfg.model) {
      toast('یک مدل Ollama نصب و انتخاب کنید', 'error')
      return
    }

    const userMsg = { id: nanoId(), role: 'user', content: clean }
    const replyId = nanoId()
    const priorHistory = cfg.history

    update((prev) => ({
      ...prev,
      ollama: {
        ...prev.ollama,
        history: [...prev.ollama.history, userMsg, { id: replyId, role: 'assistant', content: '', thinking: '' }].slice(-MAX_HISTORY),
      },
    }))

    const controller = new AbortController()
    abortRef.current = controller
    setStreamId(replyId)
    setStage('در حال فکر کردن…')
    setStatus('streaming')
    log('POST /api/chat')

    const wire = [
      { role: 'system', content: cfg.systemPrompt || DEFAULT_SYSTEM_PROMPT },
      ...priorHistory.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: clean },
    ]

    // Buffers live in refs and are flushed on a timer: a token-per-render would
    // thrash React (and chrome.storage) on a fast local model.
    let thinking = ''
    let content = ''
    let dirty = false
    const flush = () => {
      if (!dirty) return
      dirty = false
      update((prev) => ({
        ...prev,
        ollama: {
          ...prev.ollama,
          history: prev.ollama.history.map((m) =>
            m.id === replyId ? { ...m, content, thinking } : m,
          ),
        },
      }))
    }
    const timer = setInterval(() => {
      flush()
      scrollToEnd()
    }, 80)

    let sawThinking = false
    let failure = null
    try {
      for await (const ev of transport.chat(
        cfg.model,
        wire,
        { temperature: cfg.temperature },
        controller.signal,
      )) {
        if (ev.type === 'thinking') {
          thinking += ev.text
          dirty = true
          if (!sawThinking) {
            sawThinking = true
            log('در حال تفکر…')
          }
        } else if (ev.type === 'content') {
          content += ev.text
          dirty = true
          setStage('در حال تولید پاسخ…')
        } else if (ev.type === 'complete') {
          const tokens = ev.evalCount ? ` · ${ev.evalCount} توکن` : ''
          log(`پاسخ کامل شد${tokens}`)
        } else if (ev.type === 'error') {
          throw new OllamaError(ev.message, 'CHAT_ERROR')
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        failure = errorMessage(err, endpointRef.current)
        log(`خطا: ${failure}`, true)
        setStatus('error')
      }
    } finally {
      clearInterval(timer)
      dirty = true
      flush()
      const aborted = controller.signal.aborted
      update((prev) => ({
        ...prev,
        ollama: {
          ...prev.ollama,
          history: prev.ollama.history.map((m) =>
            m.id === replyId
              ? {
                  ...m,
                  content,
                  thinking,
                  error: failure ?? undefined,
                  stopped: aborted || undefined,
                }
              : m,
          ),
        },
      }))
      abortRef.current = null
      setStreamId(null)
      setStage('')
      setStatus((s) => (s === 'error' ? 'error' : 'connected'))
      scrollToEnd()
      inputRef.current?.focus()
    }
  }

  const stop = () => {
    if (!abortRef.current) return
    abortRef.current.abort()
    log('تولید پاسخ توسط کاربر متوقف شد')
  }

  // Never leave a stream running when the tab unmounts.
  useEffect(() => () => abortRef.current?.abort(), [])

  const newChat = () => {
    stop()
    setCfg({ history: [] })
    log('گفت‌وگوی تازه آغاز شد')
  }

  /* ----------------------------------------------------------- settings -- */

  const openSettings = () => {
    setForm({
      endpoint: cfg.endpoint,
      systemPrompt: cfg.systemPrompt,
      showThinking: cfg.showThinking,
      temperature: cfg.temperature,
    })
    setFeedback(null)
    setSettingsOpen(true)
  }

  const saveSettings = async () => {
    try {
      const endpoint = normalizeEndpoint(form.endpoint)
      setCfg({
        endpoint,
        systemPrompt: form.systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT,
        showThinking: form.showThinking,
        temperature: form.temperature,
      })
      setSettingsOpen(false)
      toast('تنظیمات ذخیره شد')
      await connect(endpoint)
    } catch (err) {
      setFeedback({ ok: false, text: errorMessage(err) })
    }
  }

  const s = STATUS[status]
  const busy = Boolean(streamId)

  return (
    <div className="space-y-4 fade-in">
      <Card className="flex flex-col overflow-hidden h-[calc(100vh-11rem)] min-h-[520px]">
        {/* toolbar */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-borderDark/60 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-brand text-sm">
              ✳
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-fg truncate">هوش لوکال — Ollama</h2>
              <p className="text-[11px] text-fgMuted truncate" dir="ltr">
                {cfg.endpoint}
              </p>
            </div>
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded-full border flex items-center gap-1.5 shrink-0 ${s.cls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
              {s.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Select
              value={cfg.model}
              disabled={!models.length}
              onChange={(e) => {
                setCfg({ model: e.target.value })
                log(`مدل انتخاب شد: ${e.target.value}`)
              }}
              className="w-40 py-1.5"
            >
              {models.length ? (
                models.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))
              ) : (
                <option value="">مدلی در دسترس نیست</option>
              )}
            </Select>
            <Button className="px-2.5 py-1.5" onClick={() => connect()} disabled={status === 'connecting'} title="اتصال دوباره و بارگذاری مدل‌ها">
              <Icons.refresh className={`w-3.5 h-3.5 ${status === 'connecting' ? 'animate-spin' : ''}`} />
            </Button>
            <Button className="px-2.5 py-1.5" onClick={newChat} disabled={!cfg.history.length && !busy}>
              <Icons.plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">گفت‌وگوی تازه</span>
            </Button>
            <Button className="px-2.5 py-1.5" onClick={openSettings} title="تنظیمات Ollama">
              <Icons.gear className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        {/* transcript */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {cfg.history.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-3 py-10">
              <div className="w-14 h-14 rounded-3xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-2xl text-brand">
                ✳
              </div>
              <h3 className="text-base font-bold text-fg">یک گفت‌وگوی تازه شروع کنید</h3>
              <p className="text-xs text-fgMuted max-w-sm leading-relaxed">
                پیام‌ها مستقیماً به سرور Ollama روی دستگاه خودتان فرستاده می‌شوند؛ هیچ داده‌ای از
                مرورگر خارج نمی‌شود.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {[
                  'این تابع جاوااسکریپت را بازنویسی کن و بهینه‌اش کن.',
                  'تفاوت useMemo و useCallback را کوتاه توضیح بده.',
                  'یک رجکس برای اعتبارسنجی ایمیل بنویس.',
                ].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setDraft(p)
                      inputRef.current?.focus()
                    }}
                    className="text-[11px] text-fgBody bg-canvas border border-borderDark hover:border-emerald-500/40 hover:text-brandSoft rounded-xl px-3 py-1.5 transition"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            cfg.history.map((m) => (
              <Message
                key={m.id}
                message={m}
                streaming={m.id === streamId}
                showThinking={cfg.showThinking}
                userInitials={(state.settings.displayName || 'DV').slice(0, 2).toUpperCase()}
              />
            ))
          )}
        </div>

        {/* event log */}
        {cfg.showEvents && (
          <div className="border-t border-borderDark/60 bg-canvas/60 px-4 sm:px-5 py-2 max-h-32 overflow-y-auto">
            <div className="flex items-center justify-between pb-1">
              <span className="text-[11px] font-bold text-fgMuted">گزارش رویدادها</span>
              <button
                type="button"
                className="text-[11px] text-fgSubtle hover:text-danger transition"
                onClick={() => setEvents([])}
              >
                پاک‌کردن
              </button>
            </div>
            <ol className="space-y-0.5">
              {events.map((e) => (
                <li
                  key={e.id}
                  className={`text-[10px] font-mono ${e.isError ? 'text-danger' : 'text-fgSubtle'}`}
                >
                  <span className="text-fgSubtle">{e.time}</span> {e.message}
                </li>
              ))}
              {events.length === 0 && <li className="text-[10px] text-fgSubtle">رویدادی ثبت نشده.</li>}
            </ol>
          </div>
        )}

        {/* composer */}
        <div className="border-t border-borderDark/60 px-4 sm:px-5 py-3 space-y-2">
          {busy && (
            <div className="flex items-center gap-2 text-[11px] text-warnSoft">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
              <span>{stage}</span>
              <button
                type="button"
                onClick={stop}
                className="mr-auto px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-dangerSoft hover:bg-rose-500/20 transition"
              >
                توقف
              </button>
            </div>
          )}

          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const value = draft
              setDraft('')
              if (inputRef.current) inputRef.current.style.height = 'auto'
              send(value)
            }}
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              dir="auto"
              placeholder="پیام خود را بنویسید… (Enter ارسال، Shift+Enter خط جدید)"
              onChange={(e) => {
                setDraft(e.target.value)
                e.target.style.height = 'auto'
                e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  e.currentTarget.form.requestSubmit()
                }
              }}
              className="flex-1 resize-none bg-canvas border border-borderDark rounded-2xl text-xs text-fg px-3.5 py-3 leading-relaxed focus:outline-none focus:border-emerald-500 placeholder:text-fgSubtle transition max-h-44"
            />
            <Button
              variant="primary"
              type="submit"
              className="w-10 h-10 p-0 shrink-0 rounded-2xl"
              disabled={busy || !draft.trim()}
              title="ارسال"
            >
              <Icons.arrow className="w-4 h-4 rotate-90" />
            </Button>
          </form>

          <div className="flex items-center justify-between text-[10px] text-fgSubtle">
            <span>پردازش روی سرور Ollama شما انجام می‌شود — بدون ارسال به اینترنت</span>
            <button
              type="button"
              onClick={() => setCfg({ showEvents: !cfg.showEvents })}
              className="hover:text-fgBody transition"
            >
              {cfg.showEvents ? 'بستن گزارش' : 'گزارش رویدادها'}
            </button>
          </div>
        </div>
      </Card>

      <Modal
        open={settingsOpen}
        title="تنظیمات Ollama"
        onClose={() => setSettingsOpen(false)}
        footer={
          <>
            <Button onClick={() => connect(form?.endpoint)}>آزمایش اتصال</Button>
            <Button variant="primary" onClick={saveSettings}>
              ذخیره و اتصال
            </Button>
          </>
        }
      >
        {form && (
          <>
            <Field label="نشانی سرور Ollama" hint="نمونه: http://192.168.1.5:11434">
              <Input
                dir="ltr"
                className="code-font"
                autoFocus
                spellCheck={false}
                value={form.endpoint}
                onChange={(e) => setForm({ ...form, endpoint: e.target.value })}
                placeholder={DEFAULT_ENDPOINT}
              />
            </Field>

            {feedback && (
              <p
                className={`text-[11px] rounded-xl px-3 py-2 border ${
                  feedback.ok === false
                    ? 'text-dangerSoft bg-rose-500/10 border-rose-500/25'
                    : feedback.ok
                      ? 'text-brandSoft bg-emerald-500/10 border-emerald-500/25'
                      : 'text-fgMuted bg-surface border-borderDark'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <Field label={`دمای پاسخ: ${toFa(form.temperature.toFixed(1))}`} hint="کمتر = دقیق‌تر، بیشتر = خلاقانه‌تر">
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={form.temperature}
                onChange={(e) => setForm({ ...form, temperature: Number(e.target.value) })}
                className="w-full accent-emerald-500"
              />
            </Field>

            <Switch
              label="نمایش خودکار تفکر مدل"
              hint="متن تفکر جدا از پاسخ نهایی باز نمایش داده می‌شود."
              checked={form.showThinking}
              onChange={(v) => setForm({ ...form, showThinking: v })}
            />

            <Field label="دستور سیستمی" hint="همراه هر گفت‌وگو به مدل فرستاده می‌شود.">
              <textarea
                rows={6}
                value={form.systemPrompt}
                onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
                className="w-full bg-canvas border border-borderDark rounded-xl text-xs text-fgBody px-3 py-2.5 leading-relaxed focus:outline-none focus:border-emerald-500 resize-y"
              />
            </Field>

            <p className="text-[10px] text-fgSubtle leading-relaxed">
              اگر Ollama درخواست را با خطای CORS رد کرد، سرور را با{' '}
              <code className="font-mono text-fgMuted">OLLAMA_ORIGINS=chrome-extension://*</code>{' '}
              اجرا کنید.
            </p>
          </>
        )}
      </Modal>
    </div>
  )
}
