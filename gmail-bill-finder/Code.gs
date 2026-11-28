/**
 * Paycheck Planner: Gmail bill finder
 *
 * Runs inside your own Google account (Google Apps Script). Every few hours it
 * looks through recent Gmail for bill notices, pulls out the company, amount
 * and due date, and sends ONLY those details to your Paycheck Planner, where
 * they wait for you to approve or dismiss them. Your password is never stored,
 * and the full email never leaves Google.
 *
 * Setup: see "Part 4" in SETUP.md.
 */

// ===================== YOUR SETTINGS =====================
const CONFIG = {
  // Your Firebase project ID (already filled in).
  FIREBASE_PROJECT_ID: "paycheck-planner-61b75",

  // Paste from the planner: Settings → Email bill finder → "Your account ID".
  PLANNER_USER_ID: "",

  // People who forward you bills. Every email from them is checked.
  // Example: ["family.member@gmail.com", "roommate@outlook.com"]
  FORWARDERS: [],

  // How far back to look. 14 days catches anything missed while offline.
  LOOKBACK_DAYS: 14,

  // Gmail label added to emails that have been checked, so they're only read once.
  LABEL: "Paycheck Planner/Checked"
};
// =========================================================


/** Run this once by hand: it checks your settings, schedules the finder every 3 hours, and runs it now. */
function setup() {
  if (!CONFIG.PLANNER_USER_ID) throw new Error("Paste your account ID into PLANNER_USER_ID first (Planner → Settings → Email bill finder).");
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "checkBills")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("checkBills").timeBased().everyHours(3).create();
  const n = checkBills();
  Logger.log("All set. Found " + n + " bill(s) on the first run. It will check again every 3 hours.");
}

/** Remove the schedule (stop checking). */
function stop() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "checkBills")
    .forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log("Stopped. The finder will no longer run on a schedule.");
}

/** Main job: find, read, and send bill notices to the planner. Returns how many were sent. */
function checkBills() {
  const label = GmailApp.getUserLabelByName(CONFIG.LABEL) || GmailApp.createLabel(CONFIG.LABEL);
  const items = fsList_("budget");
  const knownSenders = new Set();
  items.forEach(it => (it.senders || []).forEach(s => knownSenders.add(String(s).toLowerCase())));

  const threads = GmailApp.search(buildQuery_(knownSenders), 0, 100);
  let sent = 0, checked = 0;
  threads.forEach(thread => {
    thread.getMessages().forEach(msg => {
      if (msg.getDate() < new Date(Date.now() - CONFIG.LOOKBACK_DAYS * 864e5)) return;
      checked++;
      const bill = extractBill_(msg, knownSenders);
      if (!bill) return;
      if (fsCreate_("inbox", "m" + msg.getId(), bill)) sent++;
    });
    thread.addLabel(label);
  });

  fsSet_("meta", "mail", { lastRun: new Date().toISOString(), lastChecked: checked, lastFound: sent });
  Logger.log("Checked " + checked + " email(s), sent " + sent + " new bill(s).");
  return sent;
}

// --------------------------- Finding ---------------------------

function buildQuery_(knownSenders) {
  const words = ['"amount due"', '"payment due"', '"due date"', '"balance due"', '"total due"', '"minimum payment"',
                 '"statement is ready"', '"statement is available"', '"bill is ready"', '"bill is available"', '"your bill"', '"new bill"', 'invoice'];
  const froms = CONFIG.FORWARDERS.concat([...knownSenders]).filter(Boolean).map(a => "from:" + a);
  const parts = ["(" + words.join(" OR ") + ")"].concat(froms);
  return "newer_than:" + CONFIG.LOOKBACK_DAYS + "d -label:\"" + CONFIG.LABEL + "\" -in:sent -in:drafts -in:spam -in:trash {" + parts.join(" ") + "}";
}

// --------------------------- Reading ---------------------------

const NOT_A_BILL_ = /(payment (has been |was )?(received|processed|posted|successful|confirmed)|thank you for (your|the) payment|we('ve| have)? received your payment|payment confirmation|receipt for your payment|your receipt|order (confirmation|#)|has shipped|out for delivery|autopay (was )?(processed|completed))/i;
const BILL_WORDS_ = /(amount due|total (amount )?due|balance due|payment due|due date|due on|due by|pay by|minimum (payment )?due|new balance|statement balance|statement (is )?(ready|available)|bill (is )?(ready|available)|your [\w& -]{0,30}bill|new bill|invoice)/i;
const MONTHS_ = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];

function extractBill_(msg, knownSenders) {
  const subject = msg.getSubject() || "";
  let body = msg.getPlainBody() || stripHtml_(msg.getBody() || "");
  body = body.replace(/\r/g, "").slice(0, 30000);
  let fromRaw = msg.getFrom() || "";
  let fromEmail = emailOf_(fromRaw);
  let forwardedBy = "";

  // Unwrap forwards (from your listed forwarders, or any "Fwd:" email).
  const isForwarder = CONFIG.FORWARDERS.map(s => s.toLowerCase()).includes(fromEmail);
  if (isForwarder || /^\s*(fwd?|fw):/i.test(subject)) {
    const orig = forwardedFrom_(body);
    if (orig) { forwardedBy = fromEmail; fromRaw = orig; fromEmail = emailOf_(orig); }
    else if (isForwarder) forwardedBy = fromEmail;
  }

  const cleanSubject = subject.replace(/^\s*((fwd?|fw|re):\s*)+/i, "");
  const text = cleanSubject + "\n" + body;
  if (NOT_A_BILL_.test(cleanSubject) || NOT_A_BILL_.test(body.slice(0, 600))) return null;
  const known = knownSenders.has(fromEmail);
  if (!known && !BILL_WORDS_.test(text)) return null;

  const amount = findAmount_(text);
  if (amount == null) return null;
  const due = findDueDate_(text, msg.getDate());

  return {
    status: "new",
    biller: billerName_(fromRaw, fromEmail),
    fromEmail: fromEmail,
    domain: (fromEmail.split("@")[1] || ""),
    forwardedBy: forwardedBy,
    subject: cleanSubject.slice(0, 200),
    snippet: body.replace(/\s+/g, " ").trim().slice(0, 240),
    amount: amount,
    due: due || "",
    confidence: (due ? 1 : 0) + (known ? 1 : 0) + (/amount due|total due|balance due|payment due|minimum/i.test(text) ? 1 : 0),
    threadId: msg.getThread().getId(),
    receivedAt: msg.getDate().toISOString(),
    foundAt: new Date().toISOString()
  };
}

function findAmount_(text) {
  const money = "\\$\\s?([0-9]{1,3}(?:,[0-9]{3})*(?:\\.[0-9]{2})|[0-9]+\\.[0-9]{2})";
  const labeled = [
    // Credit cards: prefer the full statement balance over the minimum payment.
    "total amount due", "amount due", "total due", "balance due", "statement balance", "new balance",
    "payment due", "minimum payment due", "minimum payment", "current balance", "bill amount", "amount of", "your bill", "total", "balance"
  ];
  for (const lab of labeled) {
    const re = new RegExp(lab.replace(/ /g, "\\s+") + "[^$\\n]{0,60}?" + money, "i");
    const m = text.match(re);
    if (m) return toNumber_(m[1]);
  }
  const anyM = text.match(new RegExp(money));
  return anyM ? toNumber_(anyM[1]) : null;
}

function findDueDate_(text, received) {
  const mon = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  const dateRe = "(" + mon + "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})?|(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?|(\\d{4})-(\\d{2})-(\\d{2}))";
  const re = new RegExp("(due(?:\\s+date)?|due\\s+on|due\\s+by|pay\\s+by|payment\\s+due(?:\\s+date)?|will\\s+be\\s+(?:drafted|deducted|charged)\\s+on)[^A-Za-z0-9\\n]{0,20}(?:[A-Za-z]+,?\\s+)?" + dateRe, "i");
  const m = text.match(re);
  if (!m) return "";
  let y, mo, d;
  if (m[3]) { mo = MONTHS_.indexOf(m[3].slice(0, 3).toLowerCase()); d = +m[4]; y = m[5] ? +m[5] : null; }
  else if (m[6]) { mo = +m[6] - 1; d = +m[7]; y = m[8] ? (+m[8] < 100 ? 2000 + +m[8] : +m[8]) : null; }
  else { y = +m[9]; mo = +m[10] - 1; d = +m[11]; }
  if (mo < 0 || mo > 11 || d < 1 || d > 31) return "";
  if (!y) { // no year written: use the next such date on or after the email
    y = received.getFullYear();
    if (new Date(y, mo, d) < new Date(received.getFullYear(), received.getMonth(), received.getDate() - 7)) y++;
  }
  return y + "-" + ("0" + (mo + 1)).slice(-2) + "-" + ("0" + d).slice(-2);
}

function forwardedFrom_(body) {
  const m = body.match(/(?:-{3,}\s*Forwarded message\s*-{3,}|Begin forwarded message:|-----Original Message-----)[\s\S]{0,400}?From:\s*([^\n]+)/i);
  return m ? m[1].trim() : "";
}
function emailOf_(s) { const m = String(s).match(/<([^>]+)>/) || String(s).match(/([\w.+-]+@[\w.-]+)/); return m ? m[1].trim().toLowerCase() : String(s).trim().toLowerCase(); }
function billerName_(fromRaw, email) {
  let name = String(fromRaw).replace(/<[^>]*>/, "").replace(/["*]/g, "").trim();
  name = name.replace(/\b(no-?reply|do-?not-?reply|billing|bills|notifications?|alerts?|customer service|e-?bill|statements?|team)\b/gi, "").replace(/\s{2,}/g, " ").replace(/^[\s|,-]+|[\s|,-]+$/g, "");
  if (!name || name.includes("@")) {
    const dom = (email.split("@")[1] || "").split(".");
    name = dom.length >= 2 ? dom[dom.length - 2] : email;
    name = name.charAt(0).toUpperCase() + name.slice(1);
  }
  return name.slice(0, 60);
}
function stripHtml_(h) { return h.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|td|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#36;|&dollar;/g, "$").replace(/[ \t]+/g, " "); }
function toNumber_(s) { return Math.round(parseFloat(String(s).replace(/,/g, "")) * 100) / 100; }

// --------------------------- Firestore (your own database) ---------------------------
// Uses your Google sign-in (you own the Firebase project), so no passwords or keys are stored.

function fsBase_() { return "https://firestore.googleapis.com/v1/projects/" + CONFIG.FIREBASE_PROJECT_ID + "/databases/(default)/documents/users/" + encodeURIComponent(CONFIG.PLANNER_USER_ID); }
function fsHeaders_() { return { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "x-goog-user-project": CONFIG.FIREBASE_PROJECT_ID }; }
function fsCall_(method, url, payload) {
  const res = UrlFetchApp.fetch(url, { method: method, headers: fsHeaders_(), contentType: "application/json", payload: payload ? JSON.stringify(payload) : undefined, muteHttpExceptions: true });
  return { code: res.getResponseCode(), body: res.getContentText() };
}
function fsList_(coll) {
  const out = []; let token = "";
  do {
    const r = fsCall_("get", fsBase_() + "/" + coll + "?pageSize=300" + (token ? "&pageToken=" + encodeURIComponent(token) : ""));
    if (r.code !== 200) throw new Error("Couldn't read your planner (" + r.code + "): " + r.body.slice(0, 300));
    const j = JSON.parse(r.body);
    (j.documents || []).forEach(d => out.push(decode_({ mapValue: { fields: d.fields || {} } })));
    token = j.nextPageToken || "";
  } while (token);
  return out;
}
/** Create only if it doesn't exist yet (so a bill you dismissed never comes back). */
function fsCreate_(coll, id, obj) {
  const r = fsCall_("patch", fsBase_() + "/" + coll + "/" + encodeURIComponent(id) + "?currentDocument.exists=false", { fields: encode_(obj).mapValue.fields });
  if (r.code === 200) return true;
  if (r.code === 400 || r.code === 409 || /FAILED_PRECONDITION|ALREADY_EXISTS/.test(r.body)) return false;
  throw new Error("Couldn't save to your planner (" + r.code + "): " + r.body.slice(0, 300));
}
function fsSet_(coll, id, obj) {
  const r = fsCall_("patch", fsBase_() + "/" + coll + "/" + encodeURIComponent(id), { fields: encode_(obj).mapValue.fields });
  if (r.code !== 200) Logger.log("Status update failed (" + r.code + "): " + r.body.slice(0, 200));
}
function encode_(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode_) } };
  const fields = {}; Object.keys(v).forEach(k => fields[k] = encode_(v[k]));
  return { mapValue: { fields: fields } };
}
function decode_(v) {
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode_);
  if ("mapValue" in v) { const o = {}; const f = v.mapValue.fields || {}; Object.keys(f).forEach(k => o[k] = decode_(f[k])); return o; }
  return null;
}
