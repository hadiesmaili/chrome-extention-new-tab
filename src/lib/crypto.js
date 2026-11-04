// Password-protected backup files (.he-tlg).
//
// Key derivation: PBKDF2-SHA256, 310k iterations, 16-byte random salt.
// Encryption:     AES-256-GCM with a 12-byte random IV (GCM tag authenticates
//                 the payload, so a wrong password fails loudly instead of
//                 producing garbage).
// Container:      a small JSON envelope — self-describing, so a future version
//                 can change parameters without guessing.

export const FILE_EXT = "he-tlg";
const MAGIC = "HE-TLG";
const VERSION = 1;
const ITERATIONS = 310000;

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64(bytes) {
	let s = "";
	const arr = new Uint8Array(bytes);
	for (let i = 0; i < arr.length; i += 0x8000) {
		s += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
	}
	return btoa(s);
}

export function fromB64(b64) {
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

async function deriveKey(password, salt, iterations) {
	const base = await crypto.subtle.importKey(
		"raw",
		enc.encode(password),
		"PBKDF2",
		false,
		["deriveKey"],
	);
	return crypto.subtle.deriveKey(
		{ name: "PBKDF2", salt, iterations, hash: "SHA-256" },
		base,
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
}

/** Encrypts `data` (any JSON-serialisable value) into .he-tlg file text. */
export async function encryptBackup(data, password) {
	if (!password || password.length < 4)
		throw new Error("رمز عبور باید حداقل ۴ کاراکتر باشد.");
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const key = await deriveKey(password, salt, ITERATIONS);
	const plaintext = enc.encode(JSON.stringify(data));
	const ct = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv },
		key,
		plaintext,
	);

	return JSON.stringify(
		{
			magic: MAGIC,
			v: VERSION,
			app: "DevTab",
			createdAt: new Date().toISOString(),
			kdf: {
				name: "PBKDF2",
				hash: "SHA-256",
				iterations: ITERATIONS,
				salt: toB64(salt),
			},
			cipher: "AES-GCM",
			iv: toB64(iv),
			data: toB64(ct),
		},
		null,
		2,
	);
}

/** Reverses `encryptBackup`. Throws a Persian message on bad file/password. */
export async function decryptBackup(fileText, password) {
	let env;
	try {
		env = JSON.parse(fileText);
	} catch {
		throw new Error("فایل پشتیبان خوانا نیست یا خراب شده است.");
	}
	if (env?.magic !== MAGIC)
		throw new Error("این فایل یک پشتیبان معتبر DevTab نیست.");
	if (env.v > VERSION)
		throw new Error("این فایل با نسخه جدیدتری از DevTab ساخته شده است.");

	const salt = fromB64(env.kdf.salt);
	const iv = fromB64(env.iv);
	const key = await deriveKey(password, salt, env.kdf.iterations ?? ITERATIONS);
	let plain;
	try {
		plain = await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv },
			key,
			fromB64(env.data),
		);
	} catch {
		throw new Error("رمز عبور نادرست است یا فایل دستکاری شده.");
	}
	return JSON.parse(dec.decode(plain));
}

/**
 * Whether a backup file's text is one of the encrypted containers above.
 *
 * A cloud backend holds whichever of the two shapes the machine that pushed it
 * chose, so a restore has to look before it parses: the plain envelope is JSON
 * with a `data` object, the encrypted one carries the magic and a base64
 * string. Anything unparseable answers `false` and is left to the plain parser
 * to reject with its own message.
 */
export function isEncryptedBackup(text) {
	if (typeof text !== "string") return text?.magic === MAGIC;
	try {
		return JSON.parse(text)?.magic === MAGIC;
	} catch {
		return false;
	}
}

/** export-2026-10-09_17-42-05.he-tlg */
export function backupFileName(date = new Date()) {
	const p = (n) => String(n).padStart(2, "0");
	const stamp =
		`${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}` +
		`_${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
	return `export-${stamp}.${FILE_EXT}`;
}

export function downloadText(filename, text) {
	const url = URL.createObjectURL(
		new Blob([text], { type: "application/octet-stream" }),
	);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
