// HTTP transport for a local Ollama server.
//
// Ported from the ollama-chrome-agent prototype: same NDJSON streaming contract
// and the same endpoint hardening, with messages translated to Persian to match
// the rest of DevTab.

export const DEFAULT_ENDPOINT = 'http://localhost:11434'

export const DEFAULT_SYSTEM_PROMPT = `تو یک دستیار برنامه‌نویسی محلی و دقیق هستی.
همیشه به همان زبانی پاسخ بده که کاربر نوشته است؛ اگر فارسی نوشت، فارسی روان و طبیعی بنویس.
کوتاه و دقیق باش مگر اینکه کاربر توضیح بیشتری بخواهد.
قطعه‌کدها را همیشه داخل بلوک \`\`\` قرار بده.`

export class OllamaError extends Error {
  constructor(message, code, options) {
    super(message, options)
    this.name = 'OllamaError'
    this.code = code
  }
}

/** Accepts "host:port" shorthand and rejects anything that isn't a plain http(s) origin. */
export function normalizeEndpoint(input) {
  const raw = String(input ?? '').trim()
  if (!raw) throw new OllamaError('نشانی سرور Ollama را وارد کنید.', 'INVALID_ENDPOINT')
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`
  let url
  try {
    url = new URL(candidate)
  } catch (cause) {
    throw new OllamaError('نشانی واردشده معتبر نیست.', 'INVALID_ENDPOINT', { cause })
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new OllamaError(
      'از یک نشانی http:// یا https:// بدون نام کاربری، رمز یا پارامتر استفاده کنید.',
      'INVALID_ENDPOINT',
    )
  }
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.origin}${path === '/' ? '' : path}`
}

export function errorMessage(error, endpoint = DEFAULT_ENDPOINT) {
  if (error instanceof OllamaError) return error.message
  if (error instanceof DOMException && error.name === 'AbortError') return 'درخواست متوقف شد.'
  if (error instanceof TypeError)
    return `اتصال به Ollama روی ${endpoint} برقرار نشد. بررسی کنید که سرور در حال اجرا و در دسترس باشد.`
  if (error instanceof Error && error.name === 'TimeoutError')
    return 'Ollama در زمان مورد انتظار پاسخ نداد.'
  return 'Ollama در دسترس نیست. نشانی و وضعیت سرور را بررسی کنید.'
}

async function request(url, init = {}, timeoutMs = 15_000) {
  const controller = new AbortController()
  const external = init.signal
  const abort = () => controller.abort(external?.reason)
  external?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(
    () => controller.abort(new DOMException('Timed out', 'TimeoutError')),
    timeoutMs,
  )
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) {
      const detail =
        response.status === 403
          ? 'Ollama درخواست را رد کرد. مقدار OLLAMA_ORIGINS و دسترسی نشانی را بررسی کنید.'
          : response.status === 404
            ? 'نشانی Ollama پیدا نشد. آدرس سرور را بررسی کنید.'
            : `Ollama کد HTTP ${response.status} برگرداند.`
      throw new OllamaError(detail, `HTTP_${response.status}`)
    }
    return response
  } catch (error) {
    if (
      controller.signal.reason instanceof DOMException &&
      controller.signal.reason.name === 'TimeoutError'
    ) {
      throw new OllamaError('Ollama در زمان مورد انتظار پاسخ نداد.', 'TIMEOUT', { cause: error })
    }
    if (external?.aborted) throw error
    if (error instanceof OllamaError) throw error
    if (error instanceof TypeError) {
      throw new OllamaError(
        `اتصال به Ollama روی ${new URL(url).origin} برقرار نشد. اگر مرورگر خطای CORS می‌دهد، متغیر OLLAMA_ORIGINS را تنظیم کنید.`,
        'CONNECTION',
        { cause: error },
      )
    }
    throw error
  } finally {
    clearTimeout(timer)
    external?.removeEventListener('abort', abort)
  }
}

/**
 * Yields each JSON object from an NDJSON stream. A network chunk can hold many
 * lines or split one object in half, and the last object may arrive without a
 * trailing newline — all three cases are handled here.
 */
export async function* parseNdjson(body, signal) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completed = false

  const parseLine = (line) => {
    if (!line.trim()) return undefined
    try {
      return JSON.parse(line)
    } catch (cause) {
      throw new OllamaError('پاسخ استریم Ollama معتبر نیست.', 'INVALID_STREAM', { cause })
    }
  }

  const abort = () => {
    void reader.cancel(signal?.reason).catch(() => undefined)
  }
  signal?.addEventListener('abort', abort, { once: true })

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        completed = true
        break
      }
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const parsed = parseLine(line)
        if (parsed !== undefined) yield parsed
      }
    }
    buffer += decoder.decode()
    const final = parseLine(buffer)
    if (final !== undefined) yield final
  } finally {
    signal?.removeEventListener('abort', abort)
    if (!completed) void reader.cancel().catch(() => undefined)
    try {
      reader.releaseLock()
    } catch {
      /* A canceled reader may already be released. */
    }
  }
}

export class HttpOllamaTransport {
  constructor(endpoint) {
    this.endpoint = endpoint
  }

  async models(signal) {
    const base = this.endpoint()
    const response = await request(`${base}/api/tags`, { signal })
    const data = await response.json()
    if (!Array.isArray(data.models))
      throw new OllamaError('فهرست مدل‌های Ollama قابل خواندن نیست.', 'INVALID_RESPONSE')
    return data.models
  }

  /** Emits {type: 'thinking'|'content'|'complete'|'error'} as the answer streams in. */
  async *chat(model, messages, options = { temperature: 0.3 }, signal) {
    const base = this.endpoint()
    let response
    try {
      response = await request(
        `${base}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages, stream: true, options }),
          signal,
        },
        30_000,
      )
    } catch (error) {
      yield { type: 'error', message: errorMessage(error, base) }
      return
    }
    if (!response.body) {
      yield { type: 'error', message: 'Ollama هیچ استریمی برنگرداند.' }
      return
    }
    try {
      for await (const raw of parseNdjson(response.body, signal)) {
        if (!raw || typeof raw !== 'object')
          throw new OllamaError('پاسخ استریم Ollama معتبر نیست.', 'INVALID_STREAM')
        if (typeof raw.error === 'string') throw new OllamaError(raw.error, 'OLLAMA_ERROR')
        if (typeof raw.message?.thinking === 'string' && raw.message.thinking)
          yield { type: 'thinking', text: raw.message.thinking }
        if (typeof raw.message?.content === 'string' && raw.message.content)
          yield { type: 'content', text: raw.message.content }
        if (raw.done === true) {
          // Token counts are optional — only attach them when Ollama reports them.
          const complete = { type: 'complete' }
          if (typeof raw.prompt_eval_count === 'number') complete.promptEvalCount = raw.prompt_eval_count
          if (typeof raw.eval_count === 'number') complete.evalCount = raw.eval_count
          if (typeof raw.total_duration === 'number') complete.totalDuration = raw.total_duration
          yield complete
        }
      }
    } catch (error) {
      if (!signal?.aborted) yield { type: 'error', message: errorMessage(error, base) }
    }
  }
}

/** localhost is already covered by the manifest; a LAN host needs explicit consent. */
export async function requestEndpointPermission(endpoint) {
  const url = new URL(endpoint)
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true
  if (typeof chrome === 'undefined' || !chrome.permissions) return true
  try {
    return await chrome.permissions.request({ origins: [`${url.protocol}//${url.host}/*`] })
  } catch {
    return false
  }
}
