import { useCallback, useEffect, useRef, useState } from "react";
import { useChat } from "../chat";
import { useT } from "../i18n/react";
import { toFa } from "../lib/datetime";
import {
	DEFAULT_ENDPOINT,
	DEFAULT_SYSTEM_PROMPT,
	errorMessage,
	normalizeEndpoint,
} from "../lib/ollama";
import { copyToClipboard } from "../lib/tools";
import { useStore } from "../store";
import {
	Button,
	Card,
	Field,
	Icons,
	Input,
	Modal,
	Select,
	Switch,
	useToast,
} from "./ui";

/* --------------------------------------------------------- answer markup -- */

/**
 * Splits an answer into plain text and fenced code blocks. Mirrors the
 * prototype's renderAnswer, but returns data instead of mutating the DOM.
 */
export function splitAnswer(text) {
	const parts = [];
	const re = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g;
	let last = 0;
	let m = re.exec(text);
	for (; m !== null; m = re.exec(text)) {
		if (m.index > last)
			parts.push({ type: "text", value: text.slice(last, m.index) });
		parts.push({ type: "code", lang: m[1].trim(), value: m[2] });
		last = re.lastIndex;
	}
	if (last < text.length) parts.push({ type: "text", value: text.slice(last) });
	return parts.filter((p) => p.value !== "");
}

function CodeBlock({ lang, value }) {
	const t = useT();
	const toast = useToast();
	return (
		<div className="my-2 rounded-xl border border-borderDark bg-canvas overflow-hidden">
			<div className="flex items-center justify-between px-3 py-1.5 border-b border-borderDark/70">
				<span className="text-[10px]  text-fgSubtle">{lang || "code"}</span>
				<button
					type="button"
					className="text-[10px] text-fgMuted hover:text-brand transition flex items-center gap-1"
					onClick={async () => {
						await copyToClipboard(value);
						toast(t("ai.local.codeCopied"));
					}}
				>
					<Icons.copy className="w-3 h-3" />
					{t("ai.local.copy")}
				</button>
			</div>
			<pre className="code-font text-[11px] leading-relaxed p-3 overflow-x-auto text-fgBody">
				{value}
			</pre>
		</div>
	);
}

const Answer = ({ text }) => (
	<>
		{/* Parts carry no identity of their own, and while an answer streams the
		    earlier ones stay put while only the last grows — so position is
		    exactly the right key here. */}
		{splitAnswer(text).map((part, i) =>
			part.type === "code" ? (
				// biome-ignore lint/suspicious/noArrayIndexKey: see above
				<CodeBlock key={i} lang={part.lang} value={part.value} />
			) : (
				// biome-ignore lint/suspicious/noArrayIndexKey: see above
				<span key={i} className="whitespace-pre-wrap break-words">
					{part.value}
				</span>
			),
		)}
	</>
);

/* -------------------------------------------------------------- message -- */

function Message({ message, streaming, showThinking, userInitials }) {
	const t = useT();
	const isUser = message.role === "user";
	const [open, setOpen] = useState(showThinking);

	useEffect(() => setOpen(showThinking), [showThinking]);

	// A normal row starts at the reading-start edge, so the user sits there and
	// the assistant row is reversed over to the opposite side.
	return (
		<article className={`flex gap-2.5 ${isUser ? "" : "flex-row-reverse"}`}>
			<div
				className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center text-xs font-bold ${
					isUser
						? "bg-elevated border border-borderDark text-fgBody"
						: "bg-emerald-500/15 border border-emerald-500/30 text-brand"
				}`}
			>
				{isUser ? userInitials : "✳"}
			</div>

			<div
				className={`min-w-0 max-w-[85%] space-y-1.5 ${isUser ? "items-end" : ""}`}
			>
				{message.thinking && (
					<details
						open={open}
						onToggle={(e) => setOpen(e.currentTarget.open)}
						className="rounded-xl border border-amber-500/25 bg-amber-500/5 overflow-hidden"
					>
						<summary className="cursor-pointer select-none px-3 py-1.5 text-[11px] text-warnSoft flex items-center gap-1.5">
							<span
								className={`w-1.5 h-1.5 rounded-full bg-amber-400 ${streaming ? "animate-pulse" : ""}`}
							/>
							{streaming
								? t("ai.local.thinkingNow")
								: t("ai.local.modelThinking")}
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
							? "bg-emerald-500/10 border border-emerald-500/25 text-fgBody"
							: "bg-canvas border border-borderDark text-fgBody"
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
	);
}

/* ------------------------------------------------------------------ tab -- */

const STATUS = {
	disconnected: {
		labelKey: "ai.local.status.disconnected",
		cls: "bg-slate-500/15 text-fgMuted border-slate-500/30",
		dot: "bg-slate-500",
	},
	connecting: {
		labelKey: "ai.local.status.connecting",
		cls: "bg-amber-500/15 text-warnSoft border-amber-500/30",
		dot: "bg-amber-400 animate-pulse",
	},
	connected: {
		labelKey: "ai.local.status.connected",
		cls: "bg-emerald-500/15 text-brandSoft border-emerald-500/30",
		dot: "bg-emerald-400",
	},
	streaming: {
		labelKey: "ai.local.status.streaming",
		cls: "bg-emerald-500/15 text-brandSoft border-emerald-500/30",
		dot: "bg-emerald-400 animate-pulse",
	},
	error: {
		labelKey: "ai.local.status.error",
		cls: "bg-rose-500/15 text-dangerSoft border-rose-500/30",
		dot: "bg-rose-500",
	},
};

/* ----------------------------------------------------------- lock screen -- */

function LockScreen({ onUnlock, toast }) {
	const t = useT();
	const [value, setValue] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);

	const tryUnlock = async () => {
		if (!value) return;
		setBusy(true);
		setError(null);
		const ok = await onUnlock(value);
		setBusy(false);
		if (ok) {
			setValue("");
			toast(t("ai.local.unlocked"));
		} else {
			setError(t("ai.local.wrongPassword"));
		}
	};

	return (
		<div className="fade-in">
			<Card className="max-w-md mx-auto mt-10 p-7 space-y-4 text-center">
				<div className="w-14 h-14 mx-auto rounded-3xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-brand">
					<Icons.lock className="w-6 h-6" />
				</div>
				<h2 className="text-base font-bold text-fg">
					{t("ai.local.lockedTitle")}
				</h2>
				<p className="text-xs text-fgMuted leading-relaxed">
					{t("ai.local.lockedBody")}
				</p>
				<Input
					type="password"
					dir="ltr"
					autoFocus
					value={value}
					onChange={(e) => setValue(e.target.value)}
					onKeyDown={(e) => e.key === "Enter" && tryUnlock()}
					placeholder={t("ai.local.password")}
				/>
				{error && (
					<p className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
						{error}
					</p>
				)}
				<Button
					variant="primary"
					className="w-full py-2.5"
					onClick={tryUnlock}
					disabled={busy || !value}
				>
					{busy ? t("ai.local.unlocking") : t("ai.local.unlock")}
				</Button>
				<p className="text-[10px] text-fgSubtle">{t("ai.local.onceHint")}</p>
			</Card>
		</div>
	);
}

/* ------------------------------------------------------------------ tab -- */

export default function LocalAI() {
	const t = useT();
	const { state, update } = useStore();
	const toast = useToast();
	const cfg = state.ollama;

	// Connection and streaming live in <ChatProvider>, mounted above the tab
	// switch, so leaving this tab no longer unmounts (and aborts) the answer.
	const {
		status,
		models,
		stage,
		events,
		feedback,
		history,
		ready,
		locked,
		keyMode,
		streaming,
		streamId,
		connect,
		send,
		stop,
		newChat,
		clearEvents,
		log,
		unlock,
		lockNow,
		enablePassphrase,
		disablePassphrase,
		setFeedback,
	} = useChat();

	const [draft, setDraft] = useState("");
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [form, setForm] = useState(null);
	const [pass, setPass] = useState("");
	const [passBusy, setPassBusy] = useState(false);
	const [passError, setPassError] = useState(null);

	const scrollRef = useRef(null);
	const inputRef = useRef(null);

	const setCfg = useCallback(
		(patch) =>
			update((prev) => ({ ...prev, ollama: { ...prev.ollama, ...patch } })),
		[update],
	);

	const scrollToEnd = () => {
		const el = scrollRef.current;
		if (el) el.scrollTop = el.scrollHeight;
	};

	// Re-pins to the bottom on each streamed chunk and when the tab is re-entered
	// mid-answer.
	// `scrollToEnd` reads neither value, so they are triggers rather than real
	// dependencies — they are exactly what should re-pin the view.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(scrollToEnd, [history, streamId]);

	const submit = async (value) => {
		const res = await send(value);
		if (res?.ok === false) {
			if (res.reason === "disconnected") {
				toast(t("ai.local.connectFirst"), "error");
				openSettings();
			} else if (res.reason === "no-model") {
				toast(t("ai.local.pickModel"), "error");
			}
			return;
		}
		inputRef.current?.focus();
	};

	/* ----------------------------------------------------------- settings -- */

	const openSettings = () => {
		setForm({
			endpoint: cfg.endpoint,
			systemPrompt: cfg.systemPrompt,
			showThinking: cfg.showThinking,
			temperature: cfg.temperature,
		});
		setFeedback(null);
		setPass("");
		setPassError(null);
		setSettingsOpen(true);
	};

	const togglePassphrase = async (wantPassphrase) => {
		setPassBusy(true);
		setPassError(null);
		try {
			if (wantPassphrase) {
				await enablePassphrase(pass);
				toast(t("ai.local.passphraseOn"));
			} else {
				await disablePassphrase();
				toast(t("ai.local.passphraseOff"));
			}
			setPass("");
		} catch (err) {
			setPassError(err.message);
		} finally {
			setPassBusy(false);
		}
	};

	const saveSettings = async () => {
		try {
			const endpoint = normalizeEndpoint(form.endpoint);
			setCfg({
				endpoint,
				systemPrompt: form.systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT,
				showThinking: form.showThinking,
				temperature: form.temperature,
			});
			setSettingsOpen(false);
			toast(t("ai.local.saved"));
			await connect(endpoint);
		} catch (err) {
			setFeedback({ ok: false, text: errorMessage(err) });
		}
	};

	const s = STATUS[status];
	const busy = streaming;

	if (!ready) return null;

	if (locked) return <LockScreen onUnlock={unlock} toast={toast} />;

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
							<h2 className="text-sm font-bold text-fg truncate">
								{t("ai.local.title")}
							</h2>
							<p className="text-[11px] text-fgMuted truncate" dir="ltr">
								{cfg.endpoint}
							</p>
						</div>
						<span
							className={`text-[10px]  px-2 py-0.5 rounded-full border flex items-center gap-1.5 shrink-0 ${s.cls}`}
						>
							<span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
							{t(s.labelKey)}
						</span>
					</div>

					<div className="flex items-center gap-2 shrink-0">
						<Select
							value={cfg.model}
							disabled={!models.length}
							onChange={(e) => {
								setCfg({ model: e.target.value });
								log(t("ai.local.modelSelected", { model: e.target.value }));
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
								<option value="">{t("ai.local.noModels")}</option>
							)}
						</Select>
						<Button
							className="px-2.5 py-1.5"
							onClick={() => connect()}
							disabled={status === "connecting"}
							title={t("ai.local.reconnect")}
						>
							<Icons.refresh
								className={`w-3.5 h-3.5 ${status === "connecting" ? "animate-spin" : ""}`}
							/>
						</Button>
						<Button
							className="px-2.5 py-1.5"
							onClick={newChat}
							disabled={!history.length && !busy}
						>
							<Icons.plus className="w-3.5 h-3.5" />
							<span className="hidden sm:inline">{t("ai.local.new")}</span>
						</Button>
						<Button
							className="px-2.5 py-1.5"
							onClick={openSettings}
							title={t("ai.local.settingsTitle")}
						>
							<Icons.gear className="w-3.5 h-3.5" />
						</Button>
					</div>
				</div>

				{/* transcript */}
				<div
					ref={scrollRef}
					className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4"
				>
					{history.length === 0 ? (
						<div className="h-full flex flex-col items-center justify-center text-center gap-3 py-10">
							<div className="w-14 h-14 rounded-3xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-2xl text-brand">
								✳
							</div>
							<h3 className="text-base font-bold text-fg">
								{t("ai.local.emptyTitle")}
							</h3>
							<p className="text-xs text-fgMuted max-w-sm leading-relaxed">
								{t("ai.local.emptyBody")}
							</p>
							<div className="flex flex-wrap items-center justify-center gap-2 pt-1">
								{[
									t("ai.local.suggestion1"),
									t("ai.local.suggestion2"),
									t("ai.local.suggestion3"),
								].map((p) => (
									<button
										key={p}
										type="button"
										onClick={() => {
											setDraft(p);
											inputRef.current?.focus();
										}}
										className="text-[11px] text-fgBody bg-canvas border border-borderDark hover:border-emerald-500/40 hover:text-brandSoft rounded-xl px-3 py-1.5 transition"
									>
										{p}
									</button>
								))}
							</div>
						</div>
					) : (
						history.map((m) => (
							<Message
								key={m.id}
								message={m}
								streaming={m.id === streamId}
								showThinking={cfg.showThinking}
								userInitials={(state.settings.displayName || "DV")
									.slice(0, 2)
									.toUpperCase()}
							/>
						))
					)}
				</div>

				{/* event log */}
				{cfg.showEvents && (
					<div className="border-t border-borderDark/60 bg-canvas/60 px-4 sm:px-5 py-2 max-h-32 overflow-y-auto">
						<div className="flex items-center justify-between pb-1">
							<span className="text-[11px] font-bold text-fgMuted">
								{t("ai.local.eventLog")}
							</span>
							<button
								type="button"
								className="text-[11px] text-fgSubtle hover:text-danger transition"
								onClick={clearEvents}
							>
								{t("ai.local.clear")}
							</button>
						</div>
						<ol className="space-y-0.5">
							{events.map((e) => (
								<li
									key={e.id}
									className={`text-[10px]  ${e.isError ? "text-danger" : "text-fgSubtle"}`}
								>
									<span className="text-fgSubtle">{e.time}</span> {e.message}
								</li>
							))}
							{events.length === 0 && (
								<li className="text-[10px] text-fgSubtle">
									{t("ai.local.noEvents")}
								</li>
							)}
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
								className="ms-auto px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-dangerSoft hover:bg-rose-500/20 transition"
							>
								{t("ai.local.stop")}
							</button>
						</div>
					)}

					<form
						className="flex items-end gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							const value = draft;
							setDraft("");
							if (inputRef.current) inputRef.current.style.height = "auto";
							submit(value);
						}}
					>
						<textarea
							ref={inputRef}
							rows={1}
							value={draft}
							dir="auto"
							placeholder={t("ai.local.composerPlaceholder")}
							onChange={(e) => {
								setDraft(e.target.value);
								e.target.style.height = "auto";
								e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
							}}
							onKeyDown={(e) => {
								if (
									e.key === "Enter" &&
									!e.shiftKey &&
									!e.nativeEvent.isComposing
								) {
									e.preventDefault();
									e.currentTarget.form.requestSubmit();
								}
							}}
							className="flex-1 resize-none bg-canvas border border-borderDark rounded-2xl text-xs text-fg px-3.5 py-3 leading-relaxed focus:outline-none focus:border-primary placeholder:text-fgSubtle transition max-h-44"
						/>
						<Button
							variant="primary"
							type="submit"
							className="w-10 h-10 p-0 shrink-0 rounded-2xl"
							disabled={busy || !draft.trim()}
							title={t("ai.local.send")}
						>
							<Icons.arrow className="w-4 h-4 rotate-90" />
						</Button>
					</form>

					<div className="flex items-center justify-between text-[10px] text-fgSubtle">
						<span>{t("ai.local.privacyNote")}</span>
						<button
							type="button"
							onClick={() => setCfg({ showEvents: !cfg.showEvents })}
							className="hover:text-fgBody transition"
						>
							{cfg.showEvents ? t("ai.local.hideLog") : t("ai.local.eventLog")}
						</button>
					</div>
				</div>
			</Card>

			<Modal
				open={settingsOpen}
				title={t("ai.local.settingsTitle")}
				onClose={() => setSettingsOpen(false)}
				footer={
					<>
						<Button onClick={() => connect(form?.endpoint)}>
							{t("ai.local.testConnection")}
						</Button>
						<Button variant="primary" onClick={saveSettings}>
							{t("ai.local.saveConnect")}
						</Button>
					</>
				}
			>
				{form && (
					<>
						<Field
							label={t("ai.local.endpointLabel")}
							hint={t("ai.local.endpointHint")}
						>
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
										? "text-dangerSoft bg-rose-500/10 border-rose-500/25"
										: feedback.ok
											? "text-brandSoft bg-emerald-500/10 border-emerald-500/25"
											: "text-fgMuted bg-surface border-borderDark"
								}`}
							>
								{feedback.text}
							</p>
						)}

						<Field
							label={t("ai.local.temperature", {
								value: toFa(form.temperature.toFixed(1)),
							})}
							hint={t("ai.local.temperatureHint")}
						>
							<input
								type="range"
								min={0}
								max={1}
								step={0.1}
								value={form.temperature}
								onChange={(e) =>
									setForm({ ...form, temperature: Number(e.target.value) })
								}
								className="w-full accent-emerald-500"
							/>
						</Field>

						<Switch
							label={t("ai.local.autoThinking")}
							hint={t("ai.local.autoThinkingHint")}
							checked={form.showThinking}
							onChange={(v) => setForm({ ...form, showThinking: v })}
						/>

						<Field
							label={t("ai.local.systemPrompt")}
							hint={t("ai.local.systemPromptHint")}
						>
							<textarea
								rows={6}
								value={form.systemPrompt}
								onChange={(e) =>
									setForm({ ...form, systemPrompt: e.target.value })
								}
								className="w-full bg-canvas border border-borderDark rounded-xl text-xs text-fgBody px-3 py-2.5 leading-relaxed focus:outline-none focus:border-primary resize-y"
							/>
						</Field>

						<p className="text-[10px] text-fgSubtle leading-relaxed">
							{t("ai.local.corsPre")}{" "}
							<code className="  text-fgMuted">
								OLLAMA_ORIGINS=chrome-extension://*
							</code>{" "}
							{t("ai.local.corsPost")}
						</p>

						<div className="pt-3 mt-1 border-t border-borderDark/60 space-y-2.5">
							<h4 className="text-xs font-bold text-fg flex items-center gap-1.5">
								<Icons.lock className="w-3.5 h-3.5 text-brand" />
								{t("ai.local.privacyTitle")}
							</h4>

							{keyMode === "device" ? (
								<>
									<p className="text-[11px] text-fgMuted leading-relaxed">
										{t("ai.local.deviceKeyBody", { algo: "AES-256-GCM" })}
									</p>
									<p className="text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2 leading-relaxed">
										{t("ai.local.setPassPre")}{" "}
										<b>{t("ai.local.setPassBold")}</b>{" "}
										{t("ai.local.setPassPost")}
									</p>
									<Input
										type="password"
										dir="ltr"
										value={pass}
										onChange={(e) => setPass(e.target.value)}
										placeholder={t("ai.local.newPassword")}
									/>
									<Button
										className="w-full"
										onClick={() => togglePassphrase(true)}
										disabled={passBusy || pass.length < 4}
									>
										{passBusy
											? t("ai.local.encrypting")
											: t("ai.local.enableLock")}
									</Button>
								</>
							) : (
								<>
									<p className="text-[11px] text-fgMuted leading-relaxed">
										{t("ai.local.passKeyBody", { algo: "PBKDF2-SHA256" })}
									</p>
									<div className="grid grid-cols-2 gap-2">
										<Button onClick={lockNow} disabled={passBusy}>
											{t("ai.local.lockNow")}
										</Button>
										<Button
											variant="danger"
											onClick={() => togglePassphrase(false)}
											disabled={passBusy}
										>
											{t("ai.local.removeLock")}
										</Button>
									</div>
								</>
							)}

							{passError && (
								<p className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
									{passError}
								</p>
							)}
						</div>
					</>
				)}
			</Modal>
		</div>
	);
}
