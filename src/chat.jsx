import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useStore } from './store'
import { nanoId } from './lib/tools'
import { pad2 } from './lib/datetime'
import { vault } from './lib/vault'
import {
  DEFAULT_SYSTEM_PROMPT,
  errorMessage,
  HttpOllamaTransport,
  normalizeEndpoint,
  OllamaError,
  requestEndpointPermission,
} from './lib/ollama'

/**
 * Owns the Ollama connection and the running stream.
 *
 * This provider is mounted in the app shell, above the tab switch, precisely
 * so that leaving the chat tab does not unmount it: the panel is just a view
 * over this state, and an answer keeps streaming (and keeps being saved) while
 * the user is on the dashboard. Only closing the page aborts.
 */

export const MAX_HISTORY = 80

const ChatContext = createContext(null)

export const useChat = () => {
  const ctx = useContext(ChatContext)
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider>')
  return ctx
}

export function ChatProvider({ children }) {
  const { state, update } = useStore()
  const cfg = state.ollama

  const [status, setStatus] = useState('disconnected')
  const [models, setModels] = useState([])
  const [streamId, setStreamId] = useState(null)
  const [stage, setStage] = useState('')
  const [events, setEvents] = useState([])
  const [feedback, setFeedback] = useState(null)

  // Transcript lives in the encrypted vault, not in chrome.storage.
  const [history, setHistory] = useState([])
  const [locked, setLocked] = useState(false)
  const [keyMode, setKeyMode] = useState('device')
  const [ready, setReady] = useState(false)

  const abortRef = useRef(null)
  const endpointRef = useRef(cfg.endpoint)
  endpointRef.current = cfg.endpoint

  const transport = useMemo(() => new HttpOllamaTransport(() => endpointRef.current), [])

  const setCfg = useCallback(
    (patch) => update((prev) => ({ ...prev, ollama: { ...prev.ollama, ...patch } })),
    [update],
  )

  const log = useCallback((message, isError = false) => {
    const now = new Date()
    const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`
    setEvents((prev) => [...prev, { id: nanoId(), time, message, isError }].slice(-120))
  }, [])

  /* ------------------------------------------------------------- vault -- */

  const refreshVault = useCallback(async () => {
    const [mode, isLocked] = await Promise.all([vault.mode(), vault.isLocked()])
    setKeyMode(mode)
    setLocked(isLocked)
    setHistory(isLocked ? [] : await vault.loadHistory())
    setReady(true)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const mode = await vault.mode()
      const isLocked = await vault.isLocked()
      let loaded = isLocked ? [] : await vault.loadHistory()

      // One-time migration: earlier builds kept the transcript in
      // chrome.storage in the clear.
      const legacy = state.ollama.history
      if (!isLocked && Array.isArray(legacy) && legacy.length && loaded.length === 0) {
        loaded = legacy.slice(-MAX_HISTORY)
        await vault.saveHistory(loaded)
      }
      if (Array.isArray(legacy) && legacy.length) {
        update((prev) => ({ ...prev, ollama: { ...prev.ollama, history: [] } }))
      }

      if (cancelled) return
      setKeyMode(mode)
      setLocked(isLocked)
      setHistory(loaded)
      setReady(true)
    })()
    return () => {
      cancelled = true
    }
    // Runs once; `state.ollama.history` is only read for the migration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Persist whatever the transcript currently is, debounced so streaming
  // tokens do not trigger an encrypt per frame.
  const saveTimer = useRef(null)
  const persist = useCallback((next) => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      vault.saveHistory(next).catch(() => {})
    }, 300)
  }, [])

  // Mirrors `history` so the send loop can read the transcript synchronously
  // without threading it through a setState callback.
  const historyRef = useRef([])
  useEffect(() => {
    historyRef.current = history
  }, [history])

  const commit = useCallback(
    (updater) => {
      setHistory((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater
        historyRef.current = next
        persist(next)
        return next
      })
    },
    [persist],
  )

  const unlock = useCallback(
    async (passphrase) => {
      const ok = await vault.unlock(passphrase)
      if (ok) await refreshVault()
      return ok
    },
    [refreshVault],
  )

  const lockNow = useCallback(async () => {
    await vault.lock()
    setHistory([])
    setLocked(true)
  }, [])

  const enablePassphrase = useCallback(
    async (passphrase) => {
      await vault.enablePassphrase(passphrase)
      await refreshVault()
    },
    [refreshVault],
  )

  const disablePassphrase = useCallback(async () => {
    await vault.disablePassphrase()
    await refreshVault()
  }, [refreshVault])

  /* ----------------------------------------------------------- connect -- */

  const connect = useCallback(
    async (rawEndpoint) => {
      let endpoint
      try {
        endpoint = normalizeEndpoint(rawEndpoint ?? endpointRef.current)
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
        if (!allowed) {
          throw new OllamaError(
            'دسترسی شبکه برای این میزبان داده نشد. برای اتصال به یک سرور در شبکهٔ محلی، اجازه را تأیید کنید.',
            'PERMISSION_DENIED',
          )
        }
        endpointRef.current = endpoint
        log('GET /api/tags')
        const list = await transport.models()
        setModels(list)
        const keep = list.some((m) => m.name === cfg.model) ? cfg.model : (list[0]?.name ?? '')
        setCfg({ endpoint: endpointRef.current, model: keep })
        setStatus('connected')
        setFeedback({
          ok: true,
          text: list.length
            ? `اتصال موفق بود؛ ${list.length} مدل در دسترس است.`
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
    [cfg.model, setCfg, log, transport],
  )

  // Verify the saved endpoint once per page load.
  const bootstrapped = useRef(false)
  useEffect(() => {
    if (bootstrapped.current) return
    bootstrapped.current = true
    connect()
  }, [connect])

  /* -------------------------------------------------------------- send -- */

  const send = useCallback(
    async (text) => {
      const clean = text.trim()
      if (!clean || abortRef.current) return { ok: false, reason: 'busy' }

      if (status !== 'connected' && status !== 'streaming') {
        const ok = await connect()
        if (!ok) return { ok: false, reason: 'disconnected' }
      }
      if (!cfg.model) return { ok: false, reason: 'no-model' }

      const replyId = nanoId()
      const priorHistory = historyRef.current

      commit((prev) =>
        [
          ...prev,
          { id: nanoId(), role: 'user', content: clean },
          { id: replyId, role: 'assistant', content: '', thinking: '' },
        ].slice(-MAX_HISTORY),
      )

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

      // Buffers live here and are flushed on a timer: a render per token would
      // thrash React, and an encrypt per token would thrash the vault.
      let thinking = ''
      let content = ''
      let dirty = false
      let lastSave = Date.now()
      const flush = () => {
        if (!dirty) return
        dirty = false
        const apply = (prev) =>
          prev.map((m) => (m.id === replyId ? { ...m, content, thinking } : m))
        // Render at 80ms, but only checkpoint to the vault every few seconds —
        // enough that closing the browser mid-answer does not lose a long
        // reply, without an encrypt per frame.
        if (Date.now() - lastSave > 2500) {
          lastSave = Date.now()
          commit(apply)
        } else {
          setHistory(apply)
        }
      }
      const timer = setInterval(flush, 80)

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
            log(`پاسخ کامل شد${ev.evalCount ? ` · ${ev.evalCount} توکن` : ''}`)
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
        const aborted = controller.signal.aborted
        commit((prev) =>
          prev.map((m) =>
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
        )
        abortRef.current = null
        setStreamId(null)
        setStage('')
        setStatus((s) => (s === 'error' ? 'error' : 'connected'))
      }
      return { ok: true }
    },
    [status, connect, cfg.model, cfg.systemPrompt, cfg.temperature, commit, log, transport],
  )

  const stop = useCallback(() => {
    if (!abortRef.current) return
    abortRef.current.abort()
    log('تولید پاسخ توسط کاربر متوقف شد')
  }, [log])

  const newChat = useCallback(() => {
    stop()
    commit([])
    log('گفت‌وگوی تازه آغاز شد')
  }, [stop, commit, log])

  // Abort only when the page itself goes away — not when the chat tab is left.
  useEffect(() => () => abortRef.current?.abort(), [])

  const value = {
    status,
    models,
    streamId,
    stage,
    events,
    feedback,
    history,
    ready,
    locked,
    keyMode,
    streaming: Boolean(streamId),
    connect,
    send,
    stop,
    newChat,
    setModels,
    setFeedback,
    clearEvents: () => setEvents([]),
    log,
    unlock,
    lockNow,
    enablePassphrase,
    disablePassphrase,
  }

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}
