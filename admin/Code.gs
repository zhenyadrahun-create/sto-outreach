/**
 * Бекенд клініки (Google Apps Script). Зберігає заявки, ціни, лікарів і фото.
 * Налаштування: змініть значення нижче, потім дивіться ІНСТРУКЦІЯ.md
 */
const ADMIN_PASSWORD = "ЗМІНИ_МЕНЕ";   // 1) ОБОВ’ЯЗКОВО: придумайте свій пароль для адмін-панелі
const NOTIFY_EMAIL   = "";             // 2) (необов’язково) email, на який приходитимуть сповіщення про заявки
const TG_TOKEN       = "";             // 3) (необов’язково) токен Telegram-бота для сповіщень
const TG_CHAT        = "";             //    і id чату, куди писати
const PHOTO_FOLDER   = "Clinic photos";

const DEFAULT_CONTENT = {
  v: 1,
  settings: { name: "", city: "", tel: "", addr: "", hours: "", accent: "2c4bff" },
  services: [
    { t: "Лікування карієсу", d: "Сучасні матеріали, місцева анестезія, зазвичай одне-два відвідування.", p: "від 1 200 грн" },
    { t: "Професійна гігієна", d: "Ультразвук, Air Flow, полірування та поради з догляду вдома.", p: "від 1 500 грн" },
    { t: "Відбілювання", d: "Безпечна процедура після огляду та консультації лікаря.", p: "від 4 500 грн" },
    { t: "Імплантація", d: "3D-знімок, чіткий план лікування та гарантія на роботу.", p: "від 18 000 грн" }
  ],
  prices: [
    { c: "Терапія", items: [{ n: "Консультація", d: "огляд і план лікування", p: "безкоштовно" }, { n: "Лікування карієсу", d: "одна поверхня", p: "від 1 200 грн" }] },
    { c: "Гігієна", items: [{ n: "Професійна гігієна", d: "ультразвук і Air Flow", p: "від 1 500 грн" }] }
  ],
  doctors: [
    { n: "Ім’я Прізвище", r: "Терапевт", e: "Стаж 12 років", photo: "" },
    { n: "Ім’я Прізвище", r: "Хірург-імплантолог", e: "Стаж 15 років", photo: "" },
    { n: "Ім’я Прізвище", r: "Ортодонт", e: "Стаж 9 років", photo: "" }
  ],
  photos: { about: "", g1: "", g2: "", g3: "", g4: "" }
};

/* ---------- службові функції ---------- */
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function sheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); if (headers) s.appendRow(headers); }
  return s;
}
function bookings_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName("bookings");
  if (!s) {
    s = ss.insertSheet("bookings");
    s.getRange("A:H").setNumberFormat("@");                  // звичайний текст: формули не виконуються, "+380…" не перетворюється на число
    s.appendRow(["id", "created", "name", "phone", "date", "time", "status", "note"]);
  }
  return s;
}
function safe_(v) { return String(v == null ? "" : v).slice(0, 300); }
function counter_(key, limit, seconds) {
  const c = CacheService.getScriptCache(); const n = Number(c.get(key) || 0);
  if (n >= limit) return false; c.put(key, String(n + 1), seconds); return true;
}
function auth_(p) {
  if (ADMIN_PASSWORD === "ЗМІНИ_МЕНЕ" || !ADMIN_PASSWORD) return "setup";
  if (!counter_("fail", 20, 600)) return "locked";
  if (String(p.pass || "") !== ADMIN_PASSWORD) return "bad";
  CacheService.getScriptCache().remove("fail"); return "ok";
}

/* ---------- контент ---------- */
function getContent_() {
  const s = sheet_("content", ["json"]);
  const raw = s.getLastRow() >= 2 ? s.getRange(2, 1).getValue() : "";
  if (!raw) return DEFAULT_CONTENT;
  try { return JSON.parse(raw); } catch (e) { return DEFAULT_CONTENT; }
}
function str_(v, n) { return String(v == null ? "" : v).slice(0, n); }
function cleanContent_(c) {
  const url = u => { u = str_(u, 500); return /^https:\/\//.test(u) || u === "" ? u : ""; };
  const out = { v: 1, settings: {}, services: [], prices: [], doctors: [], photos: {} };
  const s = c.settings || {};
  out.settings = { name: str_(s.name, 80), city: str_(s.city, 60), tel: str_(s.tel, 30), addr: str_(s.addr, 160), hours: str_(s.hours, 160), accent: /^[0-9a-fA-F]{6}$/.test(s.accent || "") ? s.accent : "2c4bff" };
  (c.services || []).slice(0, 20).forEach(x => out.services.push({ t: str_(x.t, 80), d: str_(x.d, 240), p: str_(x.p, 40) }));
  (c.prices || []).slice(0, 12).forEach(g => out.prices.push({ c: str_(g.c, 50), items: (g.items || []).slice(0, 40).map(i => ({ n: str_(i.n, 90), d: str_(i.d, 120), p: str_(i.p, 40) })) }));
  (c.doctors || []).slice(0, 18).forEach(d => out.doctors.push({ n: str_(d.n, 80), r: str_(d.r, 100), e: str_(d.e, 60), photo: url(d.photo) }));
  const ph = c.photos || {}; ["about", "g1", "g2", "g3", "g4"].forEach(k => out.photos[k] = url(ph[k]));
  return out;
}

/* ---------- заявки ---------- */
function notify_(b) {
  const text = "Нова заявка: " + b.name + ", " + b.phone + ", " + b.date + " " + b.time;
  try { if (NOTIFY_EMAIL) MailApp.sendEmail(NOTIFY_EMAIL, "Нова заявка на прийом", text); } catch (e) {}
  try { if (TG_TOKEN && TG_CHAT) UrlFetchApp.fetch("https://api.telegram.org/bot" + TG_TOKEN + "/sendMessage", { method: "post", payload: { chat_id: TG_CHAT, text: text }, muteHttpExceptions: true }); } catch (e) {}
}
function book_(p) {
  if (p.hp) return { ok: true };                                 // пастка для ботів
  const name = str_(p.name, 80).trim(), phone = str_(p.phone, 30).trim();
  if (!name || phone.replace(/\D/g, "").length < 10 || !p.consent) return { ok: false, error: "invalid" };
  if (!counter_("book", 40, 3600)) return { ok: false, error: "busy" };
  const b = { id: Utilities.getUuid(), created: new Date().toISOString(), name: safe_(name), phone: safe_(phone), date: safe_(p.date), time: safe_(p.time), status: "new", note: "" };
  bookings_().appendRow([b.id, b.created, b.name, b.phone, b.date, b.time, b.status, b.note]);
  notify_(b); return { ok: true };
}
function listBookings_() {
  const s = bookings_(); const n = s.getLastRow(); if (n < 2) return [];
  return s.getRange(2, 1, n - 1, 8).getValues().map(r => ({ id: r[0], created: r[1], name: r[2], phone: r[3], date: r[4], time: r[5], status: r[6], note: r[7] })).reverse();
}
function findRow_(id) {
  const s = bookings_(); const n = s.getLastRow(); if (n < 2) return 0;
  const ids = s.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) return i + 2; return 0;
}

/* ---------- фото ---------- */
function upload_(p) {
  const mime = String(p.mime || ""); if (!/^image\/(jpeg|png|webp)$/.test(mime)) return { ok: false, error: "type" };
  const data = String(p.data || ""); if (!data || data.length > 6000000) return { ok: false, error: "size" };
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(data), mime, "photo-" + Date.now() + "." + ext));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { ok: true, url: "https://lh3.googleusercontent.com/d/" + file.getId() };
}

/* ---------- точки входу ---------- */
function doGet(e) {
  const a = e && e.parameter && e.parameter.action;
  if (a === "content") return json_({ ok: true, content: getContent_() });
  return json_({ ok: true, service: "clinic-backend" });
}
function doPost(e) {
  let p; try { p = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: "json" }); }
  const a = p.action;
  if (a === "book") return json_(book_(p));
  const au = auth_(p); if (au !== "ok") return json_({ ok: false, error: au });
  if (a === "login") return json_({ ok: true });
  if (a === "bookings") return json_({ ok: true, bookings: listBookings_() });
  if (a === "status") {
    const row = findRow_(p.id); if (!row) return json_({ ok: false, error: "notfound" });
    if (["new", "confirmed", "done", "cancelled"].indexOf(p.status) < 0) return json_({ ok: false, error: "status" });
    bookings_().getRange(row, 7).setValue(p.status); return json_({ ok: true });
  }
  if (a === "note") { const row = findRow_(p.id); if (!row) return json_({ ok: false, error: "notfound" }); bookings_().getRange(row, 8).setValue(safe_(p.note)); return json_({ ok: true }); }
  if (a === "delete") { const row = findRow_(p.id); if (!row) return json_({ ok: false, error: "notfound" }); bookings_().deleteRow(row); return json_({ ok: true }); }
  if (a === "save") {
    const c = cleanContent_(p.content || {}); const raw = JSON.stringify(c);
    if (raw.length > 45000) return json_({ ok: false, error: "toolarge" });
    sheet_("content", ["json"]).getRange(2, 1).setValue(raw); return json_({ ok: true, content: c });
  }
  if (a === "upload") return json_(upload_(p));
  return json_({ ok: false, error: "action" });
}

/** Запустіть один раз вручну, щоб створити таблиці та надати дозволи. */
function setup() { bookings_(); sheet_("content", ["json"]); DriveApp.getFoldersByName(PHOTO_FOLDER); Logger.log("Готово. Тепер Deploy → New deployment → Web app."); }
