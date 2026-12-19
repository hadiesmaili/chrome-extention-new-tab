import { useCallback, useEffect, useMemo, useState } from "react";
import { getIntlLocale } from "../i18n/index.js";
import { useT } from "../i18n/react";
import {
	hasDueAlertPermission,
	isExtension,
	requestDueAlertPermission,
} from "../lib/browser";
import { toFa } from "../lib/datetime";
import {
	fromJalali,
	JALALI_WEEKDAYS,
	jalaliLabel,
	jalaliMonthGrid,
	jalaliMonthLabel,
	todayJalali,
} from "../lib/jalali";
import {
	activeFilterCount,
	CATEGORY_ICONS,
	COLORS,
	currencyLabel,
	DEFAULT_ALERT,
	daysOverdue,
	dueLabelFa,
	emptyAlert,
	emptyCategory,
	emptyPlan,
	filterInstalments,
	filterPlans,
	formatAmount,
	formatNumber,
	groupByJalaliDay,
	groupByTimeline,
	PERIODS,
	parseAmountInput,
	planProgress,
	STATUS_FILTERS,
	VIEWS,
} from "../lib/schedules";
import { useSchedules } from "../schedules";
import { useStore } from "../store";
import {
	accent,
	Button,
	Card,
	CardHead,
	Field,
	Icons,
	Input,
	JalaliDatePicker,
	Modal,
	Pill,
	Select,
	Switch,
	Textarea,
	useToast,
} from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

/** Category icons are chosen from a fixed set, so the lookup is a map. */
const CATEGORY_ICON_COMPONENTS = {
	wallet: Icons.wallet,
	receipt: Icons.receipt,
	repeat: Icons.repeat,
	shield: Icons.shield,
	home: Icons.home,
	bell: Icons.bell,
};

const categoryIcon = (name) =>
	CATEGORY_ICON_COMPONENTS[name] ?? CATEGORY_ICON_COMPONENTS.bell;

/* ------------------------------------------------------------- plan form -- */

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = [0, 15, 30, 45];

/**
 * Create/edit dialog for a plan.
 *
 * Tracks which of the schedule-shaping fields changed so it can tell the
 * provider whether to rebuild the instalment dates: renaming a plan must not
 * move dates the user has already adjusted, while changing the start date or
 * the period has to.
 */
function PlanDialog({
	open,
	plan,
	seed,
	categories,
	currency,
	fa,
	alertDefault,
	onClose,
	onSave,
}) {
	const t = useT();
	// A new plan starts with the alert rule configured in Settings, so the
	// common case needs no editing here at all. `seed` pre-fills fields of a
	// plan that does not exist yet (a calendar day's date); unlike `plan` it
	// leaves this a creation, so the dialog still says "New plan" and the save
	// still generates instalments.
	const blank = useCallback(
		() => emptyPlan({ alerts: [emptyAlert(alertDefault)], ...seed }),
		[alertDefault, seed],
	);
	const [draft, setDraft] = useState(() => plan ?? blank());

	useEffect(() => {
		if (open) setDraft(plan ?? blank());
	}, [open, plan, blank]);

	const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));

	const shapeChanged = useMemo(() => {
		if (!plan) return true;
		return (
			plan.startAt !== draft.startAt ||
			plan.period !== draft.period ||
			plan.count !== draft.count ||
			plan.openEnded !== draft.openEnded ||
			plan.amount !== draft.amount ||
			plan.total !== draft.total
		);
	}, [plan, draft]);

	const addAlert = () =>
		set({ alerts: [...(draft.alerts ?? []), emptyAlert()] });

	const setAlert = (id, patch) =>
		set({
			alerts: draft.alerts.map((alert) =>
				alert.id === id ? { ...alert, ...patch } : alert,
			),
		});

	const removeAlert = (id) =>
		set({ alerts: draft.alerts.filter((alert) => alert.id !== id) });

	const canSave = draft.title.trim() && draft.startAt;

	return (
		<Modal
			open={open}
			title={
				plan ? t("schedules.plan.editTitle") : t("schedules.plan.newTitle")
			}
			onClose={onClose}
			size="lg"
			footer={
				<>
					<Button variant="subtle" onClick={onClose}>
						{t("schedules.actions.cancel")}
					</Button>
					<Button
						variant="primary"
						disabled={!canSave}
						onClick={() => onSave(draft, { regenerate: shapeChanged })}
					>
						<Icons.check className="w-4 h-4" />
						{t("schedules.actions.save")}
					</Button>
				</>
			}
		>
			<Field label={t("schedules.plan.title")}>
				<Input
					value={draft.title}
					onChange={(e) => set({ title: e.target.value })}
					placeholder={t("schedules.plan.titlePlaceholder")}
					autoFocus
				/>
			</Field>

			<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
				<Field label={t("schedules.plan.category")}>
					<Select
						value={draft.categoryId ?? ""}
						onChange={(e) => set({ categoryId: e.target.value || null })}
					>
						<option value="">{t("schedules.plan.noCategory")}</option>
						{categories.map((category) => (
							<option key={category.id} value={category.id}>
								{category.name}
							</option>
						))}
					</Select>
				</Field>
				<Field label={t("schedules.plan.period")}>
					<Select
						value={draft.period}
						onChange={(e) => set({ period: e.target.value })}
					>
						{PERIODS.map((period) => (
							<option key={period.id} value={period.id}>
								{period.label}
							</option>
						))}
					</Select>
				</Field>
			</div>

			<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
				<Field
					label={t("schedules.plan.startDate")}
					hint={t("schedules.plan.startDateHint")}
				>
					<JalaliDatePicker
						value={draft.startAt}
						onChange={(ts) => set({ startAt: ts })}
						fa={fa}
						clearable={false}
					/>
				</Field>
				<Field
					label={t("schedules.plan.amountEach", {
						currency: currencyLabel(currency),
					})}
					hint={t("schedules.plan.amountHint")}
				>
					<Input
						value={draft.amount ? formatNumber(draft.amount, fa) : ""}
						onChange={(e) => set({ amount: parseAmountInput(e.target.value) })}
						placeholder={num(0, fa)}
						inputMode="numeric"
						dir="ltr"
						className="text-center"
					/>
				</Field>
			</div>

			<div className="rounded-2xl bg-canvas border border-borderDark p-3 space-y-3">
				<Switch
					checked={draft.openEnded}
					onChange={(v) => set({ openEnded: v })}
					label={t("schedules.plan.openEnded")}
					hint={t("schedules.plan.openEndedHint")}
				/>
				{!draft.openEnded && (
					<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<Field label={t("schedules.plan.count")}>
							<Input
								value={num(draft.count, fa)}
								onChange={(e) =>
									set({ count: parseAmountInput(e.target.value) })
								}
								inputMode="numeric"
								dir="ltr"
								className="text-center"
							/>
						</Field>
						<Field
							label={t("schedules.plan.total", {
								currency: currencyLabel(currency),
							})}
							hint={t("schedules.plan.totalHint")}
						>
							<Input
								value={draft.total ? formatNumber(draft.total, fa) : ""}
								onChange={(e) =>
									set({ total: parseAmountInput(e.target.value) })
								}
								placeholder={num(0, fa)}
								inputMode="numeric"
								dir="ltr"
								className="text-center"
							/>
						</Field>
					</div>
				)}
			</div>

			{/* Alert rules. Each is "N days before, at HH:MM". */}
			<div className="rounded-2xl bg-canvas border border-borderDark p-3 space-y-2.5">
				<div className="flex items-center justify-between gap-2">
					<span className="text-xs font-semibold text-fgBody flex items-center gap-1.5">
						<Icons.bell className="w-3.5 h-3.5" />
						{t("schedules.plan.alerts")}
					</span>
					<Button variant="subtle" onClick={addAlert}>
						<Icons.plus className="w-3.5 h-3.5" />
						{t("schedules.actions.add")}
					</Button>
				</div>
				{!draft.alerts?.length && (
					<p className="text-[11px] text-fgSubtle">
						{t("schedules.plan.noAlerts")}
					</p>
				)}
				{draft.alerts?.map((alert) => (
					<div key={alert.id} className="flex items-end gap-2">
						<div className="flex-1">
							<Field label={t("schedules.plan.daysBefore")}>
								<Input
									value={num(alert.days, fa)}
									onChange={(e) =>
										setAlert(alert.id, {
											days: parseAmountInput(e.target.value),
										})
									}
									inputMode="numeric"
									dir="ltr"
									className="text-center"
								/>
							</Field>
						</div>
						<div className="w-24">
							<Field label={t("schedules.plan.hour")}>
								<Select
									value={alert.hour}
									onChange={(e) =>
										setAlert(alert.id, { hour: Number(e.target.value) })
									}
								>
									{HOURS.map((hour) => (
										<option key={hour} value={hour}>
											{num(String(hour).padStart(2, "0"), fa)}
										</option>
									))}
								</Select>
							</Field>
						</div>
						<div className="w-24">
							<Field label={t("schedules.plan.minute")}>
								<Select
									value={alert.minute}
									onChange={(e) =>
										setAlert(alert.id, { minute: Number(e.target.value) })
									}
								>
									{MINUTES.map((minute) => (
										<option key={minute} value={minute}>
											{num(String(minute).padStart(2, "0"), fa)}
										</option>
									))}
								</Select>
							</Field>
						</div>
						<button
							type="button"
							onClick={() => removeAlert(alert.id)}
							className="w-10 h-10 shrink-0 rounded-xl bg-rose-500/10 border border-rose-500/30 text-dangerSoft hover:bg-rose-500/20 transition flex items-center justify-center"
							aria-label={t("schedules.plan.removeAlert")}
						>
							<Icons.trash className="w-4 h-4" />
						</button>
					</div>
				))}
			</div>

			<Field label={t("schedules.plan.note")}>
				<Textarea
					value={draft.note}
					onChange={(e) => set({ note: e.target.value })}
					rows={2}
					placeholder={t("schedules.plan.notePlaceholder")}
				/>
			</Field>

			{plan && shapeChanged && (
				<p className="text-[11px] text-warnSoft bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
					{t("schedules.plan.regenerateWarning")}
				</p>
			)}
		</Modal>
	);
}

/* ------------------------------------------------------- instalment edit -- */

function InstalmentDialog({ open, row, currency, fa, onClose, onSave }) {
	const t = useT();
	const [draft, setDraft] = useState(() => row);

	useEffect(() => {
		if (open) setDraft(row);
	}, [open, row]);

	if (!draft) return null;
	const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }));

	return (
		<Modal
			open={open}
			title={t("schedules.instalment.editTitle", { n: num(draft.index, fa) })}
			onClose={onClose}
			footer={
				<>
					<Button variant="subtle" onClick={onClose}>
						{t("schedules.actions.cancel")}
					</Button>
					<Button variant="primary" onClick={() => onSave(draft)}>
						<Icons.check className="w-4 h-4" />
						{t("schedules.actions.save")}
					</Button>
				</>
			}
		>
			<Field label={t("schedules.instalment.dueDate")}>
				<JalaliDatePicker
					value={draft.dueAt}
					onChange={(ts) => set({ dueAt: ts })}
					fa={fa}
					clearable={false}
				/>
			</Field>
			<Field
				label={t("schedules.instalment.amount", {
					currency: currencyLabel(currency),
				})}
			>
				<Input
					value={draft.amount ? formatNumber(draft.amount, fa) : ""}
					onChange={(e) => set({ amount: parseAmountInput(e.target.value) })}
					inputMode="numeric"
					dir="ltr"
					className="text-center"
				/>
			</Field>
			<Switch
				checked={draft.paid}
				onChange={(v) =>
					set({ paid: v, paidAt: v ? (draft.paidAt ?? Date.now()) : null })
				}
				label={t("schedules.instalment.paid")}
			/>
			{draft.paid && (
				<Field label={t("schedules.instalment.paidDate")}>
					<JalaliDatePicker
						value={draft.paidAt}
						onChange={(ts) => set({ paidAt: ts })}
						fa={fa}
						clearable={false}
					/>
				</Field>
			)}
			<Field label={t("schedules.plan.note")}>
				<Textarea
					value={draft.note}
					onChange={(e) => set({ note: e.target.value })}
					rows={2}
					placeholder={t("schedules.instalment.notePlaceholder")}
				/>
			</Field>
			{draft.originalDueAt && (
				<p className="text-[11px] text-fgSubtle">
					{t("schedules.instalment.originalDate", {
						date: jalaliLabel(draft.originalDueAt, fa),
					})}
				</p>
			)}
		</Modal>
	);
}

/* ---------------------------------------------------------- defer dialog -- */

function DeferDialog({ open, row, fa, onClose, onConfirm }) {
	const t = useT();
	const [target, setTarget] = useState(null);

	useEffect(() => {
		if (open && row) setTarget(row.dueAt);
	}, [open, row]);

	if (!row) return null;
	return (
		<Modal
			open={open}
			title={t("schedules.defer.title")}
			onClose={onClose}
			footer={
				<>
					<Button variant="subtle" onClick={onClose}>
						{t("schedules.actions.cancel")}
					</Button>
					<Button
						variant="amber"
						disabled={!target || target === row.dueAt}
						onClick={() => onConfirm(target)}
					>
						{t("schedules.defer.confirm")}
					</Button>
				</>
			}
		>
			<p className="text-xs text-fgMuted">
				{t("schedules.defer.current", { date: jalaliLabel(row.dueAt, fa) })}
			</p>
			<Field
				label={t("schedules.defer.newDate")}
				hint={t("schedules.defer.newDateHint")}
			>
				<JalaliDatePicker
					value={target}
					onChange={setTarget}
					fa={fa}
					clearable={false}
				/>
			</Field>
		</Modal>
	);
}

/* ------------------------------------------------------- category editor -- */

function CategoryDialog({ open, categories, onClose, onSave, onRemove }) {
	const t = useT();
	const [draft, setDraft] = useState(() => emptyCategory());

	return (
		<Modal
			open={open}
			title={t("schedules.categories.title")}
			onClose={onClose}
			footer={
				<Button variant="subtle" onClick={onClose}>
					{t("schedules.actions.close")}
				</Button>
			}
		>
			<div className="space-y-2">
				{categories.map((category) => {
					const Icon = categoryIcon(category.icon);
					const tone = accent(category.color);
					return (
						<div
							key={category.id}
							className="flex items-center gap-2 bg-canvas border border-borderDark rounded-xl px-2.5 py-2"
						>
							<Icon className={`w-4 h-4 shrink-0 ${tone.text}`} />
							<Input
								value={category.name}
								onChange={(e) => onSave({ ...category, name: e.target.value })}
								className="flex-1"
							/>
							<Select
								value={category.color}
								onChange={(e) => onSave({ ...category, color: e.target.value })}
								className="w-24"
							>
								{COLORS.map((color) => (
									<option key={color} value={color}>
										{t(`schedules.colors.${color}`)}
									</option>
								))}
							</Select>
							<Select
								value={category.icon}
								onChange={(e) => onSave({ ...category, icon: e.target.value })}
								className="w-24"
							>
								{CATEGORY_ICONS.map((icon) => (
									<option key={icon} value={icon}>
										{t(`schedules.icons.${icon}`)}
									</option>
								))}
							</Select>
							<button
								type="button"
								onClick={() => onRemove(category.id)}
								className="w-9 h-9 shrink-0 rounded-lg bg-rose-500/10 border border-rose-500/30 text-dangerSoft hover:bg-rose-500/20 transition flex items-center justify-center"
								aria-label={t("schedules.categories.remove", {
									name: category.name,
								})}
							>
								<Icons.trash className="w-3.5 h-3.5" />
							</button>
						</div>
					);
				})}
			</div>

			<div className="flex items-end gap-2 pt-2 border-t border-borderDark/60">
				<div className="flex-1">
					<Field label={t("schedules.categories.new")}>
						<Input
							value={draft.name}
							onChange={(e) => setDraft({ ...draft, name: e.target.value })}
							placeholder={t("schedules.categories.namePlaceholder")}
						/>
					</Field>
				</div>
				<Button
					variant="primary"
					disabled={!draft.name.trim()}
					onClick={() => {
						onSave(draft);
						setDraft(emptyCategory());
					}}
				>
					<Icons.plus className="w-4 h-4" />
					{t("schedules.actions.add")}
				</Button>
			</div>
			<p className="text-[11px] text-fgSubtle">
				{t("schedules.categories.removeNote")}
			</p>
		</Modal>
	);
}

/* -------------------------------------------------------------- row chip -- */

function StatusChip({ row, fa }) {
	const t = useT();
	const late = daysOverdue(row, Date.now());
	return (
		<Pill tone={row.status?.tone ?? "cyan"}>
			{late
				? t("schedules.due.late", { count: late, n: num(late, fa) })
				: row.status?.label}
		</Pill>
	);
}

/** One instalment row, shared by the timeline and table views. */
function InstalmentRow({
	row,
	currency,
	fa,
	compact = false,
	onToggle,
	onEdit,
	onDefer,
}) {
	const t = useT();
	const tone = accent(row.plan.categoryColor ?? "emerald");
	return (
		<div
			className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 transition ${
				row.paid
					? "bg-canvas/60 border-borderDark/60 opacity-70"
					: row.status?.id === "overdue"
						? "bg-rose-500/5 border-rose-500/30"
						: "bg-canvas border-borderDark hover:border-slate-500/50"
			}`}
		>
			<button
				type="button"
				onClick={() => onToggle(row.id)}
				className={`w-5 h-5 shrink-0 rounded-md border flex items-center justify-center transition ${
					row.paid
						? "bg-primary border-primary text-onPrimary"
						: "border-borderDark hover:border-emerald-500"
				}`}
				aria-label={
					row.paid ? t("schedules.row.markUnpaid") : t("schedules.row.markPaid")
				}
			>
				{row.paid && <Icons.check className="w-3.5 h-3.5" />}
			</button>

			<div className="min-w-0 flex-1">
				<div className="flex items-center gap-1.5 min-w-0">
					<span
						className={`text-xs truncate ${row.paid ? "text-fgMuted line-through" : "text-fg font-semibold"}`}
					>
						{row.plan.title}
					</span>
					{!compact && (
						<span className="text-[10px] text-fgSubtle shrink-0">
							{t("schedules.instalmentN", { n: num(row.index, fa) })}
						</span>
					)}
				</div>
				<div className="flex items-center gap-2 text-[11px] text-fgMuted">
					<span className={tone.text}>{jalaliLabel(row.dueAt, fa)}</span>
					{!row.paid && <span>· {dueLabelFa(row, Date.now(), fa)}</span>}
				</div>
			</div>

			{row.amount > 0 && (
				<span className="text-xs text-fgBody shrink-0 tabular-nums">
					{formatAmount(row.amount, { currency, fa })}
				</span>
			)}

			<div className="flex items-center gap-1 shrink-0">
				{!row.paid && row.status?.id === "overdue" && (
					<button
						type="button"
						onClick={() => onDefer(row)}
						className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 text-warnSoft hover:bg-amber-500/20 transition flex items-center justify-center"
						title={t("schedules.defer.title")}
						aria-label={t("schedules.defer.title")}
					>
						<Icons.timer className="w-3.5 h-3.5" />
					</button>
				)}
				<button
					type="button"
					onClick={() => onEdit(row)}
					className="w-8 h-8 rounded-lg bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
					title={t("schedules.row.edit")}
					aria-label={t("schedules.row.editInstalment")}
				>
					<Icons.pencil className="w-3.5 h-3.5" />
				</button>
			</div>
		</div>
	);
}

/* ----------------------------------------------------------------- views -- */

function CardsView({
	plans,
	instalments,
	categories,
	currency,
	fa,
	onEditPlan,
	onToggleArchived,
	onRemovePlan,
	onToggle,
	onEditRow,
	onDefer,
}) {
	const t = useT();
	const [expanded, setExpanded] = useState(null);
	const byId = useMemo(
		() => new Map(categories.map((c) => [c.id, c])),
		[categories],
	);

	if (!plans.length) {
		return (
			<p className="text-xs text-fgMuted text-center py-10">
				{t("schedules.cards.empty")}
			</p>
		);
	}

	return (
		<div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
			{plans.map((plan) => {
				const progress = planProgress(plan, instalments);
				const category = byId.get(plan.categoryId);
				const tone = accent(category?.color ?? "emerald");
				const Icon = categoryIcon(category?.icon);
				const open = expanded === plan.id;
				return (
					<div
						key={plan.id}
						className={`rounded-2xl border bg-canvas p-3.5 space-y-3 transition ${
							plan.archived
								? "border-borderDark/60 opacity-70"
								: progress.overdueCount
									? "border-rose-500/30"
									: "border-borderDark"
						}`}
					>
						<div className="flex items-start justify-between gap-2">
							<div className="flex items-start gap-2.5 min-w-0">
								<div
									className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center border ${tone.pill}`}
								>
									<Icon className="w-4 h-4" />
								</div>
								<div className="min-w-0">
									<h3 className="text-sm font-bold text-fg truncate">
										{plan.title}
									</h3>
									<div className="flex items-center gap-1.5 flex-wrap mt-0.5">
										{category && (
											<Pill tone={category.color}>{category.name}</Pill>
										)}
										{plan.openEnded ? (
											<span className="text-[10px] text-fgSubtle">
												{t("schedules.cards.recurring")}
											</span>
										) : (
											<span className="text-[10px] text-fgSubtle">
												{t("schedules.cards.instalmentCount", {
													paid: num(progress.paidCount, fa),
													total: num(progress.count, fa),
												})}
											</span>
										)}
										{plan.archived && (
											<Pill tone="rose">{t("schedules.cards.archived")}</Pill>
										)}
									</div>
								</div>
							</div>
							<div className="flex items-center gap-1 shrink-0">
								<button
									type="button"
									onClick={() => onEditPlan(plan)}
									className="w-8 h-8 rounded-lg bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
									aria-label={t("schedules.plan.editTitle")}
								>
									<Icons.pencil className="w-3.5 h-3.5" />
								</button>
								<button
									type="button"
									onClick={() => onToggleArchived(plan.id)}
									className="w-8 h-8 rounded-lg bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
									aria-label={
										plan.archived
											? t("schedules.cards.restore")
											: t("schedules.cards.archive")
									}
								>
									<Icons.archive className="w-3.5 h-3.5" />
								</button>
								<button
									type="button"
									onClick={() => onRemovePlan(plan)}
									className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/30 text-dangerSoft hover:bg-rose-500/20 transition flex items-center justify-center"
									aria-label={t("schedules.plan.delete")}
								>
									<Icons.trash className="w-3.5 h-3.5" />
								</button>
							</div>
						</div>

						{/* Progress is by amount when amounts exist, by count otherwise. */}
						<div className="space-y-1.5">
							<div className="h-2 rounded-full bg-elevated overflow-hidden">
								<div
									className={`h-full rounded-full transition-all ${
										progress.done ? "bg-primary" : tone.dot
									}`}
									style={{ width: `${progress.percent}%` }}
								/>
							</div>
							<div className="flex items-center justify-between text-[11px]">
								<span className="text-fgMuted">
									{progress.totalAmount > 0
										? t("schedules.cards.amountOf", {
												paid: formatAmount(progress.paidAmount, {
													currency,
													fa,
												}),
												total: formatAmount(progress.totalAmount, {
													currency,
													fa,
												}),
											})
										: t("schedules.cards.countOf", {
												paid: num(progress.paidCount, fa),
												total: num(progress.count, fa),
											})}
								</span>
								<span className={progress.done ? "text-brand" : tone.text}>
									{t("schedules.percent", { n: num(progress.percent, fa) })}
								</span>
							</div>
						</div>

						<div className="grid grid-cols-2 gap-2">
							<div className="rounded-xl bg-surface border border-borderDark/60 px-2.5 py-2">
								<p className="text-[10px] text-fgSubtle">
									{t("schedules.cards.nextDue")}
								</p>
								<p className="text-xs text-fgBody truncate">
									{progress.next
										? jalaliLabel(progress.next.dueAt, fa)
										: progress.done
											? t("schedules.cards.done")
											: "—"}
								</p>
							</div>
							<div className="rounded-xl bg-surface border border-borderDark/60 px-2.5 py-2">
								<p className="text-[10px] text-fgSubtle">
									{t("schedules.cards.remaining")}
								</p>
								<p className="text-xs text-fgBody truncate tabular-nums">
									{progress.remainingAmount > 0
										? formatAmount(progress.remainingAmount, { currency, fa })
										: "—"}
								</p>
							</div>
						</div>

						{progress.overdueCount > 0 && (
							<p className="text-[11px] text-dangerSoft bg-rose-500/10 border border-rose-500/30 rounded-xl px-2.5 py-1.5">
								{t("schedules.cards.overdueCount", {
									count: progress.overdueCount,
									n: num(progress.overdueCount, fa),
								})}
								{progress.overdueAmount > 0 &&
									` — ${formatAmount(progress.overdueAmount, { currency, fa })}`}
							</p>
						)}

						<button
							type="button"
							onClick={() => setExpanded(open ? null : plan.id)}
							className="w-full text-[11px] text-fgMuted hover:text-fg transition flex items-center justify-center gap-1 pt-1"
						>
							<Icons.chevron
								className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`}
							/>
							{open
								? t("schedules.cards.hideInstalments")
								: t("schedules.cards.showInstalments")}
						</button>

						{open && (
							<div className="space-y-1.5 pt-1">
								{progress.rows.map((row) => (
									<InstalmentRow
										key={row.id}
										row={{
											...row,
											plan: { ...plan, categoryColor: category?.color },
											status: undefined,
										}}
										currency={currency}
										fa={fa}
										onToggle={onToggle}
										onEdit={onEditRow}
										onDefer={onDefer}
									/>
								))}
								{!progress.rows.length && (
									<p className="text-[11px] text-fgSubtle text-center py-2">
										{t("schedules.cards.noInstalments")}
									</p>
								)}
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}

function TimelineView({ rows, currency, fa, onToggle, onEditRow, onDefer }) {
	const t = useT();
	const groups = useMemo(() => groupByTimeline(rows), [rows]);
	if (!groups.length) {
		return (
			<p className="text-xs text-fgMuted text-center py-10">
				{t("schedules.empty")}
			</p>
		);
	}
	return (
		<div className="space-y-4">
			{groups.map((group) => (
				<div key={group.id} className="space-y-2">
					<div className="flex items-center justify-between gap-2">
						<h3
							className={`text-xs font-bold ${
								group.id === "overdue"
									? "text-dangerSoft"
									: group.id === "today"
										? "text-warnSoft"
										: "text-fgBody"
							}`}
						>
							{t(`schedules.timeline.${group.id}`)}
							<span className="text-fgSubtle font-normal">
								{" "}
								({num(group.rows.length, fa)})
							</span>
						</h3>
						{group.amount > 0 && (
							<span className="text-[11px] text-fgMuted tabular-nums">
								{formatAmount(group.amount, { currency, fa })}
							</span>
						)}
					</div>
					<div className="space-y-1.5">
						{group.rows.map((row) => (
							<InstalmentRow
								key={row.id}
								row={row}
								currency={currency}
								fa={fa}
								onToggle={onToggle}
								onEdit={onEditRow}
								onDefer={onDefer}
							/>
						))}
					</div>
				</div>
			))}
		</div>
	);
}

function CalendarView({ rows, currency, fa, onEditRow, onAddOnDay }) {
	const t = useT();
	const [cursor, setCursor] = useState(() => {
		const today = todayJalali();
		return today
			? { year: today.year, month: today.month }
			: { year: 1404, month: 1 };
	});
	const byDay = useMemo(() => groupByJalaliDay(rows), [rows]);
	const cells = useMemo(
		() => jalaliMonthGrid(cursor.year, cursor.month),
		[cursor],
	);
	const today = todayJalali();

	const step = (months) => {
		const total = cursor.year * 12 + (cursor.month - 1) + months;
		setCursor({ year: Math.floor(total / 12), month: (total % 12) + 1 });
	};

	const monthTotal = useMemo(() => {
		let sum = 0;
		for (const cell of cells) {
			if (!cell.inMonth) continue;
			for (const row of byDay.get(`${cell.year}/${cell.month}/${cell.day}`) ??
				[]) {
				if (!row.paid) sum += row.amount;
			}
		}
		return sum;
	}, [cells, byDay]);

	return (
		<div className="space-y-3">
			<div className="flex items-center justify-between gap-2">
				<button
					type="button"
					onClick={() => step(-1)}
					className="w-9 h-9 rounded-xl bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
					aria-label={t("schedules.calendar.prev")}
				>
					<Icons.chevron className="w-4 h-4 rotate-90 rtl:-rotate-90" />
				</button>
				<div className="text-center">
					<p className="text-sm font-bold text-fg">
						{jalaliMonthLabel(cursor.year, cursor.month, fa)}
					</p>
					{monthTotal > 0 && (
						<p className="text-[11px] text-fgMuted tabular-nums">
							{t("schedules.calendar.unpaidTotal", {
								amount: formatAmount(monthTotal, { currency, fa }),
							})}
						</p>
					)}
				</div>
				<button
					type="button"
					onClick={() => step(1)}
					className="w-9 h-9 rounded-xl bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
					aria-label={t("schedules.calendar.next")}
				>
					<Icons.chevron className="w-4 h-4 -rotate-90 rtl:rotate-90" />
				</button>
			</div>

			{/* Same Saturday-first columns as the date picker. */}
			<div className="grid grid-cols-7 gap-1 text-center">
				{JALALI_WEEKDAYS.map((label, index) => (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed seven columns
						key={index}
						className="text-[10px] text-fgSubtle py-1"
					>
						{label}
					</div>
				))}
			</div>

			<div className="grid grid-cols-7 gap-1">
				{cells.map((cell) => {
					const dayRows =
						byDay.get(`${cell.year}/${cell.month}/${cell.day}`) ?? [];
					const unpaid = dayRows.filter((row) => !row.paid);
					const overdue = unpaid.some((row) => row.status?.id === "overdue");
					const isToday =
						today &&
						today.year === cell.year &&
						today.month === cell.month &&
						today.day === cell.day;
					const sum = unpaid.reduce((acc, row) => acc + row.amount, 0);
					return (
						<div
							key={`${cell.year}/${cell.month}/${cell.day}`}
							className={`group relative min-h-[4.5rem] rounded-xl border p-1.5 flex flex-col gap-1 ${
								cell.inMonth
									? "bg-canvas border-borderDark"
									: "bg-canvas/40 border-borderDark/40"
							} ${isToday ? "ring-1 ring-primary/60" : ""} ${
								overdue ? "border-rose-500/40" : ""
							}`}
						>
							{/* The empty part of the cell is itself an add button, sitting
							    behind the content so the row chips and the hover actions
							    keep their own clicks. The visible "+" carries the label. */}
							<button
								type="button"
								onClick={() => onAddOnDay(cell)}
								tabIndex={-1}
								aria-hidden="true"
								className="absolute inset-0 rounded-xl cursor-pointer"
							/>
							{/* Hover actions: "+" always, and a pencil for the day's first
							    row when it has one. They sit above the day's own chips so a
							    cell packed with rows still offers both. */}
							<div className="absolute top-1 start-1 z-10 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
								{dayRows.length > 0 && (
									<button
										type="button"
										onClick={() => onEditRow(dayRows[0])}
										title={t("schedules.calendar.editDue")}
										aria-label={t("schedules.calendar.editDueDay", {
											n: num(cell.day, fa),
										})}
										className="w-5 h-5 rounded-md bg-elevated border border-borderDark text-fgSubtle hover:text-brand transition flex items-center justify-center"
									>
										<Icons.pencil className="w-3 h-3" />
									</button>
								)}
								<button
									type="button"
									onClick={() => onAddOnDay(cell)}
									title={t("schedules.calendar.addDue")}
									aria-label={t("schedules.calendar.addDueDay", {
										n: num(cell.day, fa),
									})}
									className="w-5 h-5 rounded-md bg-elevated border border-borderDark text-fgSubtle hover:text-brand transition flex items-center justify-center"
								>
									<Icons.plus className="w-3 h-3" />
								</button>
							</div>
							<span
								className={`relative text-[10px] ${cell.inMonth ? "text-fgBody" : "text-fgSubtle/60"}`}
							>
								{num(cell.day, fa)}
							</span>
							{dayRows.slice(0, 2).map((row) => (
								<button
									key={row.id}
									type="button"
									onClick={() => onEditRow(row)}
									className={`relative z-10 text-[9px] leading-tight text-start rounded px-1 py-0.5 truncate transition ${
										row.paid
											? "bg-emerald-500/10 text-brandSoft line-through"
											: row.status?.id === "overdue"
												? "bg-rose-500/15 text-dangerSoft"
												: "bg-elevated text-fgBody hover:brightness-125"
									}`}
									title={`${row.plan.title} — ${formatAmount(row.amount, { currency, fa })}`}
								>
									{row.plan.title}
								</button>
							))}
							{dayRows.length > 2 && (
								<span className="text-[9px] text-fgSubtle px-1">
									{t("schedules.calendar.more", {
										n: num(dayRows.length - 2, fa),
									})}
								</span>
							)}
							{sum > 0 && dayRows.length <= 2 && (
								<span className="text-[9px] text-fgSubtle px-1 tabular-nums mt-auto">
									{formatNumber(sum, fa)}
								</span>
							)}
						</div>
					);
				})}
			</div>
		</div>
	);
}

const TABLE_SORTS = [
	{ id: "due", labelKey: "schedules.table.date" },
	{ id: "amount", labelKey: "schedules.table.amount" },
	{ id: "plan", labelKey: "schedules.table.plan" },
	{ id: "status", labelKey: "schedules.table.status" },
];

function TableView({ rows, currency, fa, onToggle, onEditRow }) {
	const t = useT();
	const [sort, setSort] = useState("due");
	const [desc, setDesc] = useState(false);

	const sorted = useMemo(() => {
		const copy = [...rows];
		copy.sort((a, b) => {
			switch (sort) {
				case "amount":
					return a.amount - b.amount;
				case "plan":
					return a.plan.title.localeCompare(b.plan.title, getIntlLocale());
				case "status":
					return (a.status?.id ?? "").localeCompare(b.status?.id ?? "");
				default:
					return (a.dueAt ?? 0) - (b.dueAt ?? 0);
			}
		});
		return desc ? copy.reverse() : copy;
	}, [rows, sort, desc]);

	if (!rows.length) {
		return (
			<p className="text-xs text-fgMuted text-center py-10">
				{t("schedules.empty")}
			</p>
		);
	}

	return (
		// The table scrolls inside its own container so the page never scrolls
		// sideways on a narrow window.
		<div className="overflow-x-auto -mx-1 px-1">
			<table className="w-full min-w-[34rem] text-xs border-collapse">
				<thead>
					<tr className="text-fgMuted">
						<th className="w-8 py-2" />
						{TABLE_SORTS.map((column) => (
							<th key={column.id} className="text-start font-medium py-2 px-2">
								<button
									type="button"
									onClick={() => {
										if (sort === column.id) setDesc((v) => !v);
										else {
											setSort(column.id);
											setDesc(false);
										}
									}}
									className={`flex items-center gap-1 transition ${
										sort === column.id ? "text-fg font-bold" : "hover:text-fg"
									}`}
								>
									{t(column.labelKey)}
									{sort === column.id && (
										<Icons.chevron
											className={`w-3 h-3 ${desc ? "" : "rotate-180"}`}
										/>
									)}
								</button>
							</th>
						))}
						<th className="w-10 py-2" />
					</tr>
				</thead>
				<tbody>
					{sorted.map((row) => (
						<tr
							key={row.id}
							className={`border-t border-borderDark/60 ${
								row.paid ? "opacity-70" : ""
							}`}
						>
							<td className="py-2">
								<button
									type="button"
									onClick={() => onToggle(row.id)}
									className={`w-5 h-5 rounded-md border flex items-center justify-center transition ${
										row.paid
											? "bg-primary border-primary text-onPrimary"
											: "border-borderDark hover:border-emerald-500"
									}`}
									aria-label={
										row.paid
											? t("schedules.row.undo")
											: t("schedules.row.markPaid")
									}
								>
									{row.paid && <Icons.check className="w-3.5 h-3.5" />}
								</button>
							</td>
							<td className="py-2 px-2 text-fgBody whitespace-nowrap">
								{jalaliLabel(row.dueAt, fa)}
							</td>
							<td className="py-2 px-2 text-fgBody tabular-nums whitespace-nowrap">
								{row.amount > 0
									? formatAmount(row.amount, { currency, fa })
									: "—"}
							</td>
							<td className="py-2 px-2 min-w-0">
								<span
									className={`block truncate max-w-[12rem] ${row.paid ? "text-fgMuted line-through" : "text-fg"}`}
								>
									{row.plan.title}
								</span>
								<span className="text-[10px] text-fgSubtle">
									{t("schedules.instalmentN", { n: num(row.index, fa) })}
								</span>
							</td>
							<td className="py-2 px-2">
								<StatusChip row={row} fa={fa} />
							</td>
							<td className="py-2">
								<button
									type="button"
									onClick={() => onEditRow(row)}
									className="w-8 h-8 rounded-lg bg-elevated border border-borderDark text-fgBody hover:text-fg transition flex items-center justify-center"
									aria-label={t("schedules.row.edit")}
								>
									<Icons.pencil className="w-3.5 h-3.5" />
								</button>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/* ----------------------------------------------------------------- panel -- */

export default function Schedules() {
	const t = useT();
	const { state, setSettings } = useStore();
	const {
		ready,
		plans,
		instalments,
		categories,
		stats,
		savePlan,
		removePlan,
		toggleArchived,
		saveInstalment,
		togglePaid,
		deferInstalment,
		saveCategory,
		removeCategory,
	} = useSchedules();
	const toast = useToast();

	const fa = state.settings.faDigits;
	const currency = state.settings.currency ?? "toman";
	const view = state.settings.schedulesView ?? "cards";
	// `||` rather than `??`: a backup predating this setting can carry a null.
	const alertDefault = state.settings.dueAlertDefault || DEFAULT_ALERT();

	const [filters, setFilters] = useState(() => ({
		query: "",
		status: "all",
		categoryId: null,
		planId: null,
		showArchived: false,
	}));
	const [planDialog, setPlanDialog] = useState({
		open: false,
		plan: null,
		seed: null,
	});
	const [rowDialog, setRowDialog] = useState({ open: false, row: null });
	const [deferDialog, setDeferDialog] = useState({ open: false, row: null });
	const [categoryDialog, setCategoryDialog] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(null);
	const [alertsAllowed, setAlertsAllowed] = useState(false);

	useEffect(() => {
		let active = true;
		hasDueAlertPermission().then((granted) => {
			if (active) setAlertsAllowed(granted);
		});
		return () => {
			active = false;
		};
	}, []);

	const setView = useCallback(
		(id) => setSettings({ schedulesView: id }),
		[setSettings],
	);

	const visiblePlans = useMemo(
		() => filterPlans(plans, filters),
		[plans, filters],
	);
	const rows = useMemo(
		() => filterInstalments(plans, instalments, filters),
		[plans, instalments, filters],
	);

	// The card view needs each plan's category colour on the row, so the
	// instalment rows it renders are decorated there rather than here.
	const decorated = useMemo(() => {
		const byId = new Map(categories.map((c) => [c.id, c]));
		return rows.map((row) => ({
			...row,
			plan: {
				...row.plan,
				categoryColor: byId.get(row.plan.categoryId)?.color ?? "emerald",
			},
		}));
	}, [rows, categories]);

	const enableAlerts = useCallback(async () => {
		const granted = await requestDueAlertPermission();
		setAlertsAllowed(granted);
		toast(
			granted
				? t("schedules.toast.alertsOn")
				: t("schedules.toast.alertsDenied"),
			granted ? "ok" : "error",
		);
	}, [toast, t]);

	/* A click on a calendar day opens the plan dialog with that day already
	   filled in, so the common case — "something is due on this date" — needs
	   no date entry at all. The rest of the plan is still the dialog's job. */
	const addPlanOnDay = useCallback(
		(cell) =>
			setPlanDialog({
				open: true,
				plan: null,
				seed: { startAt: fromJalali(cell.year, cell.month, cell.day) },
			}),
		[],
	);

	const handleSavePlan = useCallback(
		async (draft, options) => {
			await savePlan(draft, options);
			setPlanDialog({ open: false, plan: null, seed: null });
			toast(t("schedules.toast.planSaved"));
		},
		[savePlan, toast, t],
	);

	const handleSaveRow = useCallback(
		async (draft) => {
			await saveInstalment(draft);
			setRowDialog({ open: false, row: null });
			toast(t("schedules.toast.instalmentSaved"));
		},
		[saveInstalment, toast, t],
	);

	const handleDefer = useCallback(
		async (target) => {
			await deferInstalment(deferDialog.row.id, target);
			setDeferDialog({ open: false, row: null });
			toast(t("schedules.toast.moved"));
		},
		[deferInstalment, deferDialog.row, toast, t],
	);

	const handleRemovePlan = useCallback(async () => {
		await removePlan(confirmDelete.id);
		setConfirmDelete(null);
		toast(t("schedules.toast.planDeleted"));
	}, [removePlan, confirmDelete, toast, t]);

	const filterCount = activeFilterCount(filters);

	if (!ready) {
		return (
			<Card className="p-5">
				<p className="text-xs text-fgMuted">{t("schedules.loading")}</p>
			</Card>
		);
	}

	return (
		<div className="space-y-4">
			{/* Summary strip: the same four numbers the dashboard widget shows. */}
			<div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
				{[
					{
						label: t("schedules.stats.overdue"),
						value: num(stats.overdueCount, fa),
						hint: stats.overdueAmount
							? formatAmount(stats.overdueAmount, { currency, fa })
							: "—",
						tone: stats.overdueCount ? "rose" : "emerald",
					},
					{
						label: t("schedules.stats.soon"),
						value: num(stats.soonCount, fa),
						hint: stats.soonAmount
							? formatAmount(stats.soonAmount, { currency, fa })
							: "—",
						tone: "amber",
					},
					{
						label: t("schedules.stats.month"),
						value: num(stats.monthCount, fa),
						hint: stats.monthAmount
							? formatAmount(stats.monthAmount, { currency, fa })
							: "—",
						tone: "cyan",
					},
					{
						label: t("schedules.stats.remaining"),
						value: stats.remainingAmount
							? formatNumber(stats.remainingAmount, fa)
							: num(0, fa),
						hint: currencyLabel(currency),
						tone: "purple",
					},
				].map((tile) => (
					<Card key={tile.label} className="p-3.5">
						<p className="text-[11px] text-fgMuted">{tile.label}</p>
						<p className={`text-xl font-black ${accent(tile.tone).text}`}>
							{tile.value}
						</p>
						<p className="text-[10px] text-fgSubtle truncate">{tile.hint}</p>
					</Card>
				))}
			</div>

			<Card className="p-4 sm:p-5 space-y-4">
				<CardHead
					icon={<Icons.calendar className="w-4 h-4" />}
					title={t("schedules.title")}
					subtitle={t("schedules.subtitle", {
						plans: num(visiblePlans.length, fa),
						dues: num(rows.length, fa),
					})}
					aside={
						<div className="flex items-center gap-2">
							<Button variant="subtle" onClick={() => setCategoryDialog(true)}>
								<Icons.tag className="w-3.5 h-3.5" />
								<span className="hidden sm:inline">
									{t("schedules.categories.title")}
								</span>
							</Button>
							<Button
								variant="primary"
								onClick={() =>
									setPlanDialog({ open: true, plan: null, seed: null })
								}
							>
								<Icons.plus className="w-4 h-4" />
								<span className="hidden sm:inline">
									{t("schedules.plan.newTitle")}
								</span>
							</Button>
						</div>
					}
				/>

				{/* Chrome only grants notifications on a user gesture, so this is a
				    prompt rather than something done at boot. */}
				{isExtension && !alertsAllowed && (
					<div className="flex items-center justify-between gap-3 rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2.5">
						<p className="text-[11px] text-warnSoft">
							{t("schedules.alertsPrompt")}
						</p>
						<Button variant="amber" onClick={enableAlerts}>
							<Icons.bell className="w-3.5 h-3.5" />
							{t("schedules.enable")}
						</Button>
					</div>
				)}

				{/* View switch + filters */}
				<div className="flex flex-wrap items-center gap-2">
					<div className="flex items-center bg-canvas border border-borderDark rounded-full p-1 text-[11px]">
						{VIEWS.map((item) => (
							<button
								key={item.id}
								type="button"
								onClick={() => setView(item.id)}
								aria-current={view === item.id ? "true" : undefined}
								className={`px-3 py-1.5 rounded-full transition ${
									view === item.id
										? "bg-primary text-onPrimary font-bold"
										: "text-fgMuted hover:text-fg"
								}`}
							>
								{item.label}
							</button>
						))}
					</div>

					<div className="flex-1 min-w-[8rem]">
						<Input
							value={filters.query}
							onChange={(e) =>
								setFilters((prev) => ({ ...prev, query: e.target.value }))
							}
							placeholder={t("schedules.searchPlaceholder")}
						/>
					</div>

					<Select
						value={filters.status}
						onChange={(e) =>
							setFilters((prev) => ({ ...prev, status: e.target.value }))
						}
						className="w-auto min-w-[7rem]"
					>
						{STATUS_FILTERS.map((item) => (
							<option key={item.id} value={item.id}>
								{item.label}
							</option>
						))}
					</Select>

					<Select
						value={filters.categoryId ?? ""}
						onChange={(e) =>
							setFilters((prev) => ({
								...prev,
								categoryId: e.target.value || null,
							}))
						}
						className="w-auto min-w-[7rem]"
					>
						<option value="">{t("schedules.allCategories")}</option>
						{categories.map((category) => (
							<option key={category.id} value={category.id}>
								{category.name}
							</option>
						))}
					</Select>

					{filterCount > 0 && (
						<Button
							variant="subtle"
							onClick={() =>
								setFilters({
									query: "",
									status: "all",
									categoryId: null,
									planId: null,
									showArchived: false,
								})
							}
						>
							<Icons.close className="w-3.5 h-3.5" />
							{t("schedules.clearFilters", { n: num(filterCount, fa) })}
						</Button>
					)}
				</div>

				{view === "cards" && (
					<CardsView
						plans={visiblePlans}
						instalments={instalments}
						categories={categories}
						currency={currency}
						fa={fa}
						onEditPlan={(plan) =>
							setPlanDialog({ open: true, plan, seed: null })
						}
						onToggleArchived={toggleArchived}
						onRemovePlan={setConfirmDelete}
						onToggle={togglePaid}
						onEditRow={(row) => setRowDialog({ open: true, row })}
						onDefer={(row) => setDeferDialog({ open: true, row })}
					/>
				)}
				{view === "timeline" && (
					<TimelineView
						rows={decorated}
						currency={currency}
						fa={fa}
						onToggle={togglePaid}
						onEditRow={(row) => setRowDialog({ open: true, row })}
						onDefer={(row) => setDeferDialog({ open: true, row })}
					/>
				)}
				{view === "calendar" && (
					<CalendarView
						rows={decorated}
						currency={currency}
						fa={fa}
						onEditRow={(row) => setRowDialog({ open: true, row })}
						onAddOnDay={addPlanOnDay}
					/>
				)}
				{view === "table" && (
					<TableView
						rows={decorated}
						currency={currency}
						fa={fa}
						onToggle={togglePaid}
						onEditRow={(row) => setRowDialog({ open: true, row })}
					/>
				)}

				<label className="flex items-center gap-2 text-[11px] text-fgMuted cursor-pointer">
					<input
						type="checkbox"
						checked={filters.showArchived}
						onChange={(e) =>
							setFilters((prev) => ({
								...prev,
								showArchived: e.target.checked,
							}))
						}
						className="accent-emerald-500"
					/>
					{t("schedules.showArchived")}
				</label>
			</Card>

			<PlanDialog
				open={planDialog.open}
				plan={planDialog.plan}
				seed={planDialog.seed}
				categories={categories}
				currency={currency}
				fa={fa}
				alertDefault={alertDefault}
				onClose={() => setPlanDialog({ open: false, plan: null, seed: null })}
				onSave={handleSavePlan}
			/>
			<InstalmentDialog
				open={rowDialog.open}
				row={rowDialog.row}
				currency={currency}
				fa={fa}
				onClose={() => setRowDialog({ open: false, row: null })}
				onSave={handleSaveRow}
			/>
			<DeferDialog
				open={deferDialog.open}
				row={deferDialog.row}
				fa={fa}
				onClose={() => setDeferDialog({ open: false, row: null })}
				onConfirm={handleDefer}
			/>
			<CategoryDialog
				open={categoryDialog}
				categories={categories}
				onClose={() => setCategoryDialog(false)}
				onSave={saveCategory}
				onRemove={removeCategory}
			/>

			<Modal
				open={Boolean(confirmDelete)}
				title={t("schedules.plan.delete")}
				onClose={() => setConfirmDelete(null)}
				footer={
					<>
						<Button variant="subtle" onClick={() => setConfirmDelete(null)}>
							{t("schedules.actions.cancel")}
						</Button>
						<Button variant="danger" onClick={handleRemovePlan}>
							<Icons.trash className="w-4 h-4" />
							{t("schedules.actions.delete")}
						</Button>
					</>
				}
			>
				<p className="text-xs text-fgBody">
					{t("schedules.deleteConfirm", { title: confirmDelete?.title ?? "" })}
				</p>
				<p className="text-[11px] text-fgSubtle">{t("schedules.deleteHint")}</p>
			</Modal>
		</div>
	);
}
