/* Lock-screen weather, from Open-Meteo. The service needs no API key and no
   account, so nothing secret lives here; the only thing sent out is the city
   name the user typed in settings, and then its coordinates.

   Results are cached in localStorage for CACHE_MS, because a new tab mounts
   this screen often and the weather does not change by the minute. */

import { getLocale, t } from "../i18n/index.js";

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const CACHE_KEY = "devtab.weather.v2";
const CACHE_MS = 30 * 60 * 1000;

/* Cities are stored by their Persian name (that is what the settings hold, so
   existing installs keep working); `cityLabel` is what to show. */
export const DEFAULT_CITY = "تهران"; // stored id, not UI text

/* The main Iranian cities, with coordinates baked in so picking one from the
   list skips the geocoding request entirely — only the forecast call goes
   out. Province capitals plus the larger metros, ordered by population. */
// `name` is the stored id (Persian); show it through `cityLabel`.
export const CITIES = [
	{ name: "تهران", key: "tehran", lat: 35.6892, lon: 51.389 },
	{ name: "مشهد", key: "mashhad", lat: 36.2605, lon: 59.6168 },
	{ name: "اصفهان", key: "isfahan", lat: 32.6539, lon: 51.666 },
	{ name: "کرج", key: "karaj", lat: 35.8355, lon: 50.9915 },
	{ name: "شیراز", key: "shiraz", lat: 29.5918, lon: 52.5837 },
	{ name: "تبریز", key: "tabriz", lat: 38.0962, lon: 46.2738 },
	{ name: "قم", key: "qom", lat: 34.6416, lon: 50.8746 },
	{ name: "اهواز", key: "ahvaz", lat: 31.3183, lon: 48.6706 },
	{ name: "کرمانشاه", key: "kermanshah", lat: 34.3142, lon: 47.065 },
	{ name: "ارومیه", key: "urmia", lat: 37.5527, lon: 45.0761 },
	{ name: "رشت", key: "rasht", lat: 37.2808, lon: 49.5832 },
	{ name: "زاهدان", key: "zahedan", lat: 29.4963, lon: 60.8629 },
	{ name: "همدان", key: "hamadan", lat: 34.7992, lon: 48.5146 },
	{ name: "کرمان", key: "kerman", lat: 30.2839, lon: 57.0834 },
	{ name: "یزد", key: "yazd", lat: 31.8974, lon: 54.3569 },
	{ name: "اردبیل", key: "ardabil", lat: 38.2498, lon: 48.2933 },
	{ name: "بندرعباس", key: "bandarAbbas", lat: 27.1865, lon: 56.2808 },
	{ name: "اراک", key: "arak", lat: 34.0917, lon: 49.6892 },
	{ name: "زنجان", key: "zanjan", lat: 36.6736, lon: 48.4787 },
	{ name: "ساری", key: "sari", lat: 36.5633, lon: 53.0601 },
	{ name: "قزوین", key: "qazvin", lat: 36.2688, lon: 50.0041 },
	{ name: "خرم‌آباد", key: "khorramabad", lat: 33.4878, lon: 48.3558 },
	{ name: "گرگان", key: "gorgan", lat: 36.8427, lon: 54.4436 },
	{ name: "سنندج", key: "sanandaj", lat: 35.3119, lon: 46.9862 },
	{ name: "بیرجند", key: "birjand", lat: 32.8663, lon: 59.2211 },
	{ name: "بوشهر", key: "bushehr", lat: 28.9234, lon: 50.8203 },
	{ name: "بجنورد", key: "bojnord", lat: 37.4747, lon: 57.329 },
	{ name: "ایلام", key: "ilam", lat: 33.6374, lon: 46.4227 },
	{ name: "شهرکرد", key: "shahrekord", lat: 32.3256, lon: 50.8644 },
	{ name: "یاسوج", key: "yasuj", lat: 30.6682, lon: 51.588 },
	{ name: "سمنان", key: "semnan", lat: 35.5769, lon: 53.3954 },
	{ name: "کیش", key: "kish", lat: 26.5578, lon: 53.9809 },
];

/** The display name of a city given its stored name; a free-typed or
    geolocated name that is not in CITIES is shown as is. */
export function cityLabel(name) {
	const preset = CITIES.find((city) => city.name === name);
	return preset ? t(`weather.cities.${preset.key}`) : name;
}

/* WMO weather codes, grouped to the handful of conditions worth naming in a
   one-line chip. `icon` picks the glyph the lock screen draws. */
const WMO = [
	{ codes: [0], key: "clear", icon: "sun" },
	{ codes: [1, 2], key: "partlyCloudy", icon: "cloudSun" },
	{ codes: [3], key: "cloudy", icon: "cloud" },
	{ codes: [45, 48], key: "fog", icon: "fog" },
	{ codes: [51, 53, 55, 56, 57], key: "drizzle", icon: "drizzle" },
	{ codes: [61, 63, 65, 66, 67, 80, 81, 82], key: "rain", icon: "rain" },
	{ codes: [71, 73, 75, 77, 85, 86], key: "snow", icon: "snow" },
	{ codes: [95, 96, 99], key: "storm", icon: "storm" },
];

export function describeWeather(code) {
	const match = WMO.find((entry) => entry.codes.includes(code));
	return {
		label: t(`weather.conditions.${match?.key ?? "unknown"}`),
		icon: match?.icon ?? "cloud",
	};
}

/* Labels are words in the language that was active when the forecast was
   fetched, so the cache keeps codes and they are re-described on the way out. */
const relabel = (result) => ({
	...result,
	label: describeWeather(result.code).label,
	days: Array.isArray(result.days)
		? result.days.map((day) => ({
				...day,
				label: describeWeather(day.code).label,
			}))
		: result.days,
});

const readCache = (city) => {
	try {
		const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
		if (!cached || cached.city !== city) return null;
		if (Date.now() - cached.fetchedAt > CACHE_MS) return null;
		return relabel(cached);
	} catch {
		return null;
	}
};

const writeCache = (value) => {
	try {
		localStorage.setItem(CACHE_KEY, JSON.stringify(value));
	} catch {
		/* A full or blocked storage only costs us the cache, not the feature. */
	}
};

async function getJson(url, signal) {
	const response = await fetch(url, { signal });
	if (!response.ok) throw new Error(`Open-Meteo responded ${response.status}`);
	return response.json();
}

/** The nearest city in CITIES, used to name a coordinate pair from the
    browser's geolocation. Flat-earth distance is plenty at this scale. */
export function nearestCity(lat, lon) {
	let best = CITIES[0];
	let bestDistance = Number.POSITIVE_INFINITY;
	for (const city of CITIES) {
		const dLat = city.lat - lat;
		// Longitude degrees narrow towards the poles; without this, cities due
		// east would look closer than they are.
		const dLon = (city.lon - lon) * Math.cos((lat * Math.PI) / 180);
		const distance = dLat * dLat + dLon * dLon;
		if (distance < bestDistance) {
			bestDistance = distance;
			best = city;
		}
	}
	return best;
}

/**
 * The device's coordinates, named with the nearest city in CITIES.
 *
 * Prompts for the browser's location permission, so call it from a user
 * gesture. Resolves to `{ name, lat, lon }`.
 */
export function locateCity({ timeout = 10000 } = {}) {
	return new Promise((resolve, reject) => {
		if (!navigator.geolocation)
			return reject(new Error("Geolocation is unavailable"));
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				const near = nearestCity(coords.latitude, coords.longitude);
				// The user's own coordinates are kept, not the city's: the name is
				// only a label, and the forecast should be for where they are.
				resolve({
					name: near.name,
					lat: coords.latitude,
					lon: coords.longitude,
				});
			},
			reject,
			{ timeout, maximumAge: 10 * 60 * 1000 },
		);
	});
}

/* The daily strip the dashboard hero draws: yesterday, today and the next
   three days. Yesterday is there for comparison — "colder than yesterday" is
   the thing a glance at a forecast is usually after. */
const PAST_DAYS = 1;
const FORECAST_DAYS = 4;

/** `new Date("2026-10-31")` is parsed as UTC midnight, which lands on the day
    before in western time zones; the parts are read out instead. */
const parseDay = (iso) => {
	const [year, month, day] = String(iso).split("-").map(Number);
	return new Date(year, (month || 1) - 1, day || 1);
};

/**
 * Open-Meteo's parallel `daily` arrays folded into one row per day.
 *
 * Which row is today is taken from the index rather than from the date: with
 * `past_days=PAST_DAYS` the API always puts today at that offset, so this holds
 * even when the city sits in a different time zone than the browser.
 */
function dailyStrip(daily) {
	if (!daily?.time) return [];
	return daily.time.map((iso, i) => {
		const described = describeWeather(daily.weather_code?.[i]);
		return {
			date: parseDay(iso).getTime(),
			min: Math.round(daily.temperature_2m_min?.[i]),
			max: Math.round(daily.temperature_2m_max?.[i]),
			code: daily.weather_code?.[i],
			label: described.label,
			icon: described.icon,
			isToday: i === PAST_DAYS,
			isPast: i < PAST_DAYS,
		};
	});
}

/**
 * Current temperature and condition for a place, plus a five-day strip.
 *
 * `place` is either a city name or a `{ name, lat, lon }` object; with
 * coordinates the geocoding request is skipped. Returns
 * `{ city, temperature, code, label, icon, days, fetchedAt }`, where `days`
 * runs from yesterday to three days out, each entry
 * `{ date, min, max, code, label, icon, isToday, isPast }`. Served from the
 * cache when it is fresh. Throws when the city cannot be found.
 */
export async function fetchWeather(place = DEFAULT_CITY, { signal } = {}) {
	const input = typeof place === "string" ? { name: place } : (place ?? {});
	const name = String(input.name ?? "").trim() || DEFAULT_CITY;
	const cached = readCache(name);
	if (cached) return cached;

	let { lat, lon } = input;
	if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
		const preset = CITIES.find((city) => city.name === name);
		if (preset) {
			lat = preset.lat;
			lon = preset.lon;
		} else {
			const geo = await getJson(
				`${GEOCODE_URL}?name=${encodeURIComponent(name)}&count=1&language=${getLocale()}&format=json`,
				signal,
			);
			const found = geo.results?.[0];
			if (!found) throw new Error(`No coordinates for "${name}"`);
			lat = found.latitude;
			lon = found.longitude;
		}
	}

	const forecast = await getJson(
		`${FORECAST_URL}?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code` +
			`&daily=weather_code,temperature_2m_max,temperature_2m_min` +
			`&past_days=${PAST_DAYS}&forecast_days=${FORECAST_DAYS}&timezone=auto`,
		signal,
	);
	const current = forecast.current;
	if (!current) throw new Error("Open-Meteo returned no current conditions");

	const described = describeWeather(current.weather_code);
	const result = {
		city: name,
		temperature: Math.round(current.temperature_2m),
		code: current.weather_code,
		label: described.label,
		icon: described.icon,
		days: dailyStrip(forecast.daily),
		fetchedAt: Date.now(),
	};
	writeCache(result);
	return result;
}
