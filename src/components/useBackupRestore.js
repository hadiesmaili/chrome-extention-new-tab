import { useCallback } from "react";
import { applyExtras } from "../lib/backupextras";
import { decryptBackup, isEncryptedBackup } from "../lib/crypto";
import { fromLegacyTasks } from "../lib/tasks";
import { useSchedules } from "../schedules";
import { useStore } from "../store";
import { useTasks } from "../tasks";

/**
 * Opens a backup file's text in either of the shapes DevTab has written.
 *
 * The local `.he-tlg` file is always sealed and holds the profile directly
 * (`{state, tasks, schedules, extras}`); the cloud envelope can be plain JSON
 * and nests the same profile under `data`. A file downloaded from Drive or a
 * Gist and picked here is the second kind, so both are accepted.
 *
 * Throws `{locked: true}` when the text is sealed and no password was given,
 * so the caller can ask for one rather than report an error.
 */
export async function openBackupText(text, password = "") {
	let parsed;
	if (isEncryptedBackup(text)) {
		if (!password) {
			const err = new Error("این پشتیبان رمزنگاری شده است — رمز عبور لازم است");
			err.locked = true;
			throw err;
		}
		parsed = await decryptBackup(text, password);
	} else {
		try {
			parsed = JSON.parse(text);
		} catch {
			throw new Error("فایل پشتیبان خوانده نشد — محتوای آن JSON معتبر نیست");
		}
	}
	if (!parsed || typeof parsed !== "object")
		throw new Error("این فایل یک پشتیبان DevTab نیست");
	const payload = parsed.data ?? parsed;
	if (!payload.state && !payload.settings)
		throw new Error("این فایل یک پشتیبان DevTab نیست");
	return { payload, extras: parsed.extras ?? payload.extras ?? null };
}

/**
 * Replaces the local profile with an opened backup.
 *
 * Settings — the display name with them — go first, then the two databases,
 * then the binaries, which only a newer backup carries. `onboarded` is forced
 * on when restoring from the first-run wizard: a backup taken before that
 * flag existed would otherwise reopen the wizard it was restored from.
 */
export function useBackupRestore() {
	const { replaceAll } = useStore();
	const { snapshot, replaceAll: replaceTasks } = useTasks();
	const { replaceAll: replaceSchedules } = useSchedules();

	return useCallback(
		async ({ payload, extras }, { onboarded } = {}) => {
			const incoming = payload.state ?? payload;
			replaceAll(
				onboarded
					? {
							...incoming,
							settings: { ...incoming.settings, onboarded: true },
						}
					: incoming,
			);

			if (payload.tasks) {
				await replaceTasks(payload.tasks);
			} else if (Array.isArray(incoming?.tasks) && incoming.tasks.length) {
				// A backup taken before the move: a flat checklist and no taxonomies,
				// so the labels and priorities already in this profile are kept.
				const current = snapshot();
				await replaceTasks({
					tasks: fromLegacyTasks(incoming.tasks),
					labels: current.labels,
					priorities: current.priorities,
				});
			}
			// Absent from a backup taken before «سررسید» existed, in which case the
			// schedules already in this profile are left untouched.
			if (payload.schedules) await replaceSchedules(payload.schedules);
			// Also absent from an older backup, in which case the clipboard and
			// the lock-screen photo already on this device are left alone.
			return applyExtras(extras);
		},
		[replaceAll, replaceTasks, replaceSchedules, snapshot],
	);
}
