import { InterviewDevices, prepareTranscription } from "./devices.js";
import {
  offline,
  queueAnswer,
  flushAnswers,
  clearLocalData,
  registerOffline,
  pendingAnswers,
  saveDraft,
  readDraft,
} from "./offline.js";
import { downloadReport, downloadTranscript } from "./report.js";

import {
  choices,
  hasBank,
  languageName,
  resolveLanguage,
  sessionLanguages,
  voiceLocale,
} from "./languages.js";

const $ = (selector, parent = document) => parent.querySelector(selector);
const main = $("#main");
const demo =
  location.hostname.endsWith(".github.io") ||
  document.querySelector('meta[name="interviewos-mode"]')?.content ===
    "device-only";
const cloudflareStage = document.querySelector('meta[name="interviewos-mode"]')?.content === "cloudflare-stage";
const sourceUrl =
  "https://github.com/ydvharish/interviewos-ai/tree/feature/interviewos-ai-platform";
function localSetupLink() {
  return anchor(
    "Local setup and source",
    sourceUrl + "#readme",
    "ghost tiny",
    "out",
  );
}
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const uid = () => crypto.randomUUID();
const icons = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  folder: '<path d="M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11H3z"/>',
  doc: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6"/>',
  chart: '<path d="M3 4v16h18M7 16v-4m5 4V9m5 7V6"/>',
  settings:
    '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  shield:
    '<path d="M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6z"/><path d="m8 12 3 3 5-6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  out: '<path d="M6 18 18 6M8 6h10v10"/>',
  record:
    '<rect x="8" y="3" width="8" height="12" rx="4"/><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5zm0 5 9 5 9-5M3 17l9 5 9-5"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  book: '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zm0 0v14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-7 8-7s8 2 8 7"/>',
  volume: '<path d="m4 9 5 0 5-5v16l-5-5H4zM17 8q4 4 0 8"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  note: '<path d="M4 5h16v12H9l-5 4zM8 9h8m-8 4h5"/>',
  camera:
    '<rect x="2" y="6" width="13" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',
};
function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ""}</svg>`;
}
function anchor(text, href, cl = "btn", glyph = "") {
  return `<a class="${cl}" href="${esc(href)}">${glyph ? icon(glyph) : ""}${esc(text)}</a>`;
}
function btn(text, action, cl = "btn", glyph = "") {
  if (demo && action === "remote-voice") return "";
  return `<button type="button" class="${cl}" data-action="${action}">${glyph ? icon(glyph) : ""}${esc(text)}</button>`;
}
function heading(label, title, description = "", action = "") {
  return `<div class="pagehead"><div><span class="eyebrow">${esc(label)}</span><h1>${esc(title)}</h1>${description ? `<p>${esc(description)}</p>` : ""}</div>${action}</div>`;
}
function date(value) {
  if (!value) return "—";
  const d = new Date(
    typeof value === "number" && value < 1e12 ? value * 1000 : value,
  );
  return Number.isNaN(d.valueOf())
    ? "—"
    : d.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}
function values(items, selected) {
  return items
    .map((item) => {
      let [v, t] = Array.isArray(item) ? item : [item, item];
      return `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(t)}</option>`;
    })
    .join("");
}
function field(label, control, wide = false) {
  return `<label class="field ${wide ? "wide" : ""}"><span>${esc(label)}</span>${control}</label>`;
}
function checked(label, name, on = false) {
  return `<label class="check"><input type="checkbox" name="${name}" ${on ? "checked" : ""}><span>${esc(label)}</span></label>`;
}
function empty(title, text) {
  return `<div class="empty"><span class="tile">${icon("folder")}</span><div><strong>${esc(title)}</strong><p>${esc(text)}</p></div></div>`;
}
function badge(text, warm = false) {
  return `<span class="badge ${warm ? "warm" : ""}">${esc(text)}</span>`;
}
let noticeTimer;
function notify(msg) {
  const n = $("#notice");
  n.textContent = String(msg);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    n.textContent = "";
  }, 6500);
}
async function api(path, method = "GET", body) {
  if (demo) throw new Error("The public demo runs entirely on this device.");
  let init = {
    method,
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const r = await fetch("/api" + path, init);
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    const detail =
      typeof data.detail === "string"
        ? data.detail
        : Array.isArray(data.detail)
          ? data.detail.map((i) => i.msg).join(" · ")
          : `Request failed (${r.status})`;
    throw Object.assign(new Error(detail), { status: r.status });
  }
  return r.status === 204 ? null : r.json();
}
const app = {
  user: null,
  history: [],
  view: 0,
  route: "",
  providerOnline: false,
  config: null,
  live: null,
  devices: null,
  local: false,
  timer: null,
  mode: "auto",
  epoch: 0,
  inflight: false,
  recovered: null,
  voice: false,
  camera: null,
  queue: 0,
  authenticatedError: null,
  submitPending: false,
  flushJob: null,
};
// This tab-scoped owner is for device storage only. Server routes authenticate the session cookie.
function deviceProfile(value) {
  try {
    if (value === null) sessionStorage.removeItem("interviewos-device-owner");
    else if (value !== undefined)
      sessionStorage.setItem("interviewos-device-owner", value);
    return sessionStorage.getItem("interviewos-device-owner");
  } catch {
    return null;
  }
}
const guest = () =>
  demo ? "guest" : app.user?.id || deviceProfile() || "guest";
const localAPI = () => offline.forOwner(guest());
const go = (hash) => {
  if (location.hash === `#${hash}`) void route();
  else location.hash = hash;
};
const isFinal = (s) => ["completed", "terminated"].includes(s.status);
const sourceKey = (s) =>
  `${s._local ? "device" : "account"}/${encodeURIComponent(s.id)}`;
const routeToSession = (s) =>
  `#${isFinal(s) ? "report" : "room"}/${sourceKey(s)}`;
const titleOf = (s) =>
  s.config?.title || s.config?.role || "Practice interview";
function nav(view) {
  const sections = [
    [
      "Workspace",
      [
        ["dashboard", "Overview", "home"],
        ["setup", "New interview", "plus"],
        ["history", "Interview history", "clock"],
        ["analytics", "Performance", "chart"],
      ],
    ],
    [
      "Library",
      [
        ["resumes", "Resumes", "doc"],
        ["bank", "Question library", "book"],
      ],
    ],
    [
      "Preferences",
      [
        ["settings", "Settings", "settings"],
        ["privacy", "Privacy", "shield"],
      ],
    ],
  ];
  $("#nav").innerHTML = sections
    .filter(([name]) => !(demo || cloudflareStage) || name !== "Library")
    .map(
      ([title, list]) =>
        `<div class="navgroup"><span class="sect-label">${title}</span>${list.map(([key, text, glyph]) => `<a class="navlink ${view === key ? "on" : ""}" ${view === key ? 'aria-current="page"' : ""} href="${key === "bank" ? "./manage.html" : "#" + key}">${icon(glyph)}${text}</a>`).join("")}</div>`,
    )
    .join("");
  const name =
    app.user?.name ||
    app.user?.login ||
    app.user?.username ||
    app.user?.email ||
    (deviceProfile() ? "Offline profile" : "Guest workspace");
  $("#identity").innerHTML =
    `<a class="identity" href="#${app.user || demo ? "settings" : "login"}"><span class="avatar">${esc(name.slice(0, 1).toUpperCase())}</span><span><strong>${esc(name)}</strong><small>${app.user ? "Personal account" : "On this device"}</small></span></a>`;
  $("#top-actions").innerHTML =
    `<div class="top-actions">${!navigator.onLine ? badge("Network offline", true) : ""}${demo ? localSetupLink() : app.user ? anchor("Account", "#settings", "ghost tiny", "user") : anchor("Sign in", "#login", "btn secondary tiny", "user")}</div>`;
  if (cloudflareStage) $(".top>span").textContent = 'Cloudflare workspace';
  if (demo)
    $(".top>span").innerHTML = '<i class="status-dot"></i> Device-only demo';
  $(".rail").classList.remove("open");
  $("#menu").setAttribute("aria-expanded", "false");
}
function getWave() {
  const heights = [
    12, 17, 22, 28, 21, 17, 24, 31, 38, 47, 45, 37, 28, 22, 29, 39, 51, 66, 72,
    65, 51, 38, 31, 41, 57, 71, 87, 92, 80, 61, 47, 41, 52, 66, 80, 85, 74, 60,
    47, 35, 42, 54, 66, 65, 53, 40,
  ];
  return `<div class="signal" aria-hidden="true"><div class="wave">${heights.map((v) => `<i style="height:${v}%"></i>`).join("")}</div></div>`;
}
async function loadHistory() {
  const local = (await localAPI().list()).map((s) => ({ ...s, _local: true }));
  let remote = [];
  app.authenticatedError = null;
  if (app.user) {
    try {
      remote = await api("/sessions");
    } catch (e) {
      app.authenticatedError = e.message;
    }
  }
  return [...remote, ...local].sort((a, b) => b.created_at - a.created_at);
}
function historyRows(rows) {
  return rows.length
    ? rows
        .map(
          (s) =>
            `<div class="historyrow"><div><strong><a href="${routeToSession(s)}">${esc(titleOf(s))}</a></strong><small>${esc(date(s.created_at))} · ${s._local ? "On this device" : "Account"} · ${esc(s.config?.difficulty || "Practice")}</small></div>${badge(s.status, !isFinal(s))}${anchor(isFinal(s) ? "View report" : "Resume", routeToSession(s), "ghost tiny", "arrow")}</div>`,
        )
        .join("")
    : empty(
        "Your first session starts here",
        "Completed and active interviews will appear here.",
      );
}
async function dashboard(id) {
  const rows = await loadHistory();
  if (id !== app.view) return;
  app.history = rows;
  const active = rows.find((s) => !isFinal(s));
  main.innerHTML =
    heading(
      "Overview",
      app.user?.name
        ? `Welcome back, ${app.user.name.split(" ")[0]}.`
        : "Practice dashboard",
      demo
        ? "Practise in your browser. Your questions, answers and reports stay on this device."
        : "Build interview confidence, one session at a time.",
    ) +
    `<section class="hero"><div class="hero-copy"><span class="eyebrow">Interview studio</span><h2>${active ? "Pick up where<br>you left off." : "Your next interview<br>starts here."}</h2><p>${active ? esc(titleOf(active)) : "Choose a role, practise your answers and review feedback at your own pace."}</p>${anchor(active ? "Resume interview" : "Start an interview", active ? routeToSession(active) : "#setup", "btn lime", "play")}</div>${getWave()}</section>
<section class="section"><div class="sectionhead"><h2>Practice modes</h2>${anchor("How it works", "#guide", "ghost tiny", "book")}</div><div class="grid cards">${[
      [
        "auto",
        "doc",
        "Resume interview",
        "Use your skills and target role to shape the questions.",
        "",
      ],
      [
        "custom",
        "note",
        "Custom questions",
        "Bring a question list and practise it in order.",
        "peach",
      ],
      [
        "hybrid",
        "layers",
        "Hybrid interview",
        "Mix your own prompts with role-based questions.",
        "lilac",
      ],
    ]
      .map(
        ([mode, glyph, title, copy, color]) =>
          `<a class="card" href="#setup/${mode}"><span class="tile ${color}">${icon(glyph)}</span><span class="corner">${icon("out")}</span><h3>${title}</h3><p>${copy}</p></a>`,
      )
      .join("")}</div></section>
<section class="section"><div class="sectionhead"><h2>Recent interviews</h2>${anchor("View all", "#history", "ghost tiny", "arrow")}</div>${app.authenticatedError ? `<p class="info">Account history unavailable. ${esc(app.authenticatedError)}</p>` : ""}${historyRows(rows.slice(0, 3))}</section>`;
}
async function login(register) {
  let options = { google: false, local_registration: true };
  try {
    options = await api("/auth/options");
  } catch {}
  if (register && options.local_registration === false) {
    main.innerHTML =
      heading(
        "Account",
        "Registration",
        "Local registration is disabled on this deployment.",
      ) +
      (options.google
        ? anchor("Continue with Google", "/api/auth/google", "btn")
        : "") +
      anchor("Sign in", "#login", "ghost");
    return;
  }
  main.innerHTML =
    heading(
      "Account",
      register ? "Create your workspace" : "Welcome back",
      register
        ? "Save interviews, resumes and reports to your account."
        : "Sign in to continue your practice.",
    ) +
    `<section class="panel authbox"><h2>${register ? "Create account" : "Sign in"}</h2>${options.google ? anchor("Continue with Google", "/api/auth/google", "btn secondary") : ""}<form class="stack" id="authform">${register ? field("Your name", '<input required name="name" maxlength="80" autocomplete="name">') : ""}${!register ? field("Username or email", '<input type="text" name="login" autocomplete="username" required>') : options.registration_identifier === "username" ? field("Username", '<input name="username" type="text" autocomplete="username" minlength="3" maxlength="32" pattern="[A-Za-z](?:[A-Za-z0-9_]|-){2,31}" required><small>Use this username and password to sign in. Email recovery is unavailable.</small>') : field("Email", '<input type="email" required name="email" autocomplete="email">')}${field("Password", `<input type="password" required ${register ? 'minlength="10"' : ""} name="password" autocomplete="${register ? "new-password" : "current-password"}">${register ? "<small>Use at least 10 characters.</small>" : ""}`)}<div class="form-status" role="alert"></div><button class="btn">${register ? "Create account" : "Sign in"}</button></form><div class="forms-actions">${anchor(register ? "Already registered? Sign in" : "Create an account", register ? "#login" : "#register", "link")} ${anchor("Continue on this device", "#dashboard", "link")}</div></section>`;
  $("#authform").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    await formTask(f, async () => {
      const v = Object.fromEntries(new FormData(f));
      await api("/auth/" + (register ? "register" : "login"), "POST", v);
      const me = await api("/auth/me");
      app.user = me.user;
      deviceProfile(me.user.id);
      app.providerOnline = true;
      await syncOutbox();
      go("dashboard");
    });
  };
}
async function formTask(form, task) {
  const b = form.querySelector("[type=submit],button:not([type])"),
    msg = form.querySelector(".form-status");
  if (b?.disabled) return;
  if (b) b.disabled = true;
  if (msg) msg.textContent = "";
  try {
    await task();
  } catch (e) {
    if (msg) {
      msg.className = "error form-status";
      msg.textContent = e.message;
    } else notify(e.message);
  } finally {
    if (b) b.disabled = false;
  }
}
async function syncOutbox() {
  if (!app.user) return null;
  if (app.flushJob) return app.flushJob;
  const owner = app.user.id;
  app.flushJob = (async () => {
    const r = await flushAnswers(owner, (sid, payload) =>
      api(`/sessions/${encodeURIComponent(sid)}/answers`, "POST", payload),
    );
    if (owner === app.user?.id) app.queue = r.remaining;
    return r;
  })().finally(() => {
    app.flushJob = null;
  });
  return app.flushJob;
}
function localResumePanel() {
  return `<div id="local-resume" class="wide stack">
    <p class="muted">Read a resume on this device or enter skills below. Only the skills you confirm are saved with this interview.</p>
    <div class="fieldrow">${field("Resume file", '<input id="local-resume-file" type="file" accept=".pdf,.docx,.txt"><small>Up to 4 MiB. PDFs need selectable text and can contain up to 25 pages.</small>')}
    <button type="button" class="btn secondary" id="read-resume-file">Extract skills from file</button></div>
    <details><summary>Paste resume text</summary><div class="stack">${field("Resume text", '<textarea id="local-resume-text" maxlength="96000" placeholder="Paste your skills and experience."></textarea>')}
    <div><button type="button" class="btn secondary" id="read-resume-text">Extract skills from text</button></div></div></details>
    <div id="resume-review" role="status" aria-live="polite"></div>
  </div>`;
}
function bindLocalResume(form) {
  const box = form.querySelector("#local-resume");
  if (!box) return;
  const status = box.querySelector("#resume-review");
  const fields = form.elements;
  let pending = false;
  async function extract(source) {
    if (pending) return;
    const file = box.querySelector("#local-resume-file");
    const paste = box.querySelector("#local-resume-text");
    if (
      (source === "file" && !file.files.length) ||
      (source === "text" && !paste.value.trim())
    ) {
      status.className = "info";
      status.textContent =
        source === "file"
          ? "Choose a resume file first."
          : "Paste your resume text first.";
      return;
    }
    pending = true;
    const buttons = box.querySelectorAll("button");
    const next = form.querySelector(".form-footer button");
    buttons.forEach((b) => (b.disabled = true));
    next.disabled = true;
    status.className = "info";
    status.textContent = "Reading the resume on this device…";
    try {
      const { parseResumeFile, parseResumeText } =
        await import("./resume-local.js");
      const profile =
        source === "file"
          ? await parseResumeFile(file.files[0])
          : await parseResumeText(paste.value);
      if (!box.isConnected) return;
      const skills = profile.skills || [];
      status.textContent = skills.length
        ? `Extracted ${skills.length} skills. Review and edit the list below before continuing.`
        : "No recognized skills found. Enter your skills below.";
      if (skills.length) fields.skills.value = skills.join(", ");
      if (profile.warnings?.length)
        status.textContent += " " + profile.warnings.join(" ");
      if (source === "text") paste.value = "";
      else file.value = "";
      fields.skills.focus();
    } catch (e) {
      status.className = "error";
      status.textContent =
        e.message ||
        "The resume could not be read. Enter your skills manually.";
    } finally {
      pending = false;
      buttons.forEach((b) => (b.disabled = false));
      next.disabled = false;
    }
  }
  box.querySelector("#read-resume-file").onclick = () => void extract("file");
  box.querySelector("#read-resume-text").onclick = () => void extract("text");
}
function modeFields(form) {
  const m = form.elements.mode.value;
  $("#custom-fields").hidden = m === "auto";
  $("#resume-fields").hidden = m === "custom";
  $("#ratio-field").hidden = m !== "hybrid";
  $("#strict-custom-field").hidden = m !== "custom";
  $("#consent-cloud").hidden = form.elements.provider_mode.value !== "cloud";
  form.elements.strict.disabled = !form.elements.proctoring.checked;
  if (form.elements.strict.disabled) form.elements.strict.checked = false;
  const device = form.elements.provider_mode.value === "device";
  $("#local-resume").hidden = !device && !cloudflareStage;
  const strictCustom = m === "custom" && form.elements.strict_custom.checked;
  form.elements.followups.disabled = device || strictCustom;
  if (form.elements.followups.disabled) form.elements.followups.checked = false;
  if (form.elements.provider_mode.value !== "cloud") {
    form.elements.cloud_consent.checked = false;
    form.elements.secondary_consent.checked = false;
  }
}
function bindLanguages(form, initial) {
  const mode = form.elements.language_mode;
  const rows = form.querySelector("#language-rows");
  const add = form.querySelector("#add-language");
  const help = form.querySelector("#language-help");
  const label = (code) => (choices.includes(code) ? code : "other");
  let selected = [...initial];
  const options = [
    ...choices.map((code) => [code, languageName(code)]),
    ["other", "Other language…"],
  ];
  mode.value =
    initial.length > 1 ? "multi" : initial[0] === "en" ? "english" : "single";

  function readRows() {
    return [...rows.children].map((row) => {
      const code = row.querySelector("select").value;
      return code === "other" ? row.querySelector("input").value.trim() : code;
    });
  }

  function describe() {
    if (mode.value === "english") {
      help.textContent =
        "Questions and voice input default to English. Enter custom questions in English to practise them in their original wording.";
      return;
    }
    let extra = false;
    try {
      extra = readRows().some((code) => !hasBank(resolveLanguage(code)));
    } catch {
      extra = true;
    }
    help.textContent =
      (mode.value === "multi"
        ? "Generated questions rotate through your languages. You can answer in any of them or mix them. "
        : "") +
      "Custom questions keep their original wording." +
      (extra
        ? " For other languages, use your own questions, a configured AI interviewer, or on-device translation when supported by your browser. A browser language pack may need a download."
        : "");
  }

  function render() {
    const multi = mode.value === "multi";
    const active =
      mode.value === "english" ? [] : multi ? selected : selected.slice(0, 1);
    rows.hidden = !active.length;
    rows.innerHTML = active
      .map((code, i) => {
        const select =
          '<select aria-label="Interview language ' +
          (i + 1) +
          '">' +
          values(options, label(code)) +
          "</select>";
        const custom =
          '<input aria-label="Language code ' +
          (i + 1) +
          '" placeholder="Language code, e.g. fr-CA" maxlength="35" value="' +
          esc(label(code) === "other" ? code : "") +
          '"' +
          (label(code) === "other" ? " required" : " hidden disabled") +
          ">";
        return (
          '<div class="stack">' +
          field(multi ? "Language " + (i + 1) : "Interview language", select) +
          custom +
          (multi && active.length > 2
            ? '<button type="button" class="ghost tiny" data-remove="' +
              i +
              '">Remove language ' +
              (i + 1) +
              "</button>"
            : "") +
          "</div>"
        );
      })
      .join("");
    add.hidden = !multi || active.length >= 25;
    describe();
  }

  mode.addEventListener("change", () => {
    const active = readRows();
    if (active.length)
      selected =
        active.length === 1 ? [...active, ...selected.slice(1)] : active;
    if (mode.value === "single" && selected[0] === "en")
      selected = [selected.find((code) => code !== "en") || "hi"];
    if (mode.value === "multi" && selected.length === 1)
      selected.push(selected[0] === "hi" ? "en" : "hi");
    render();
  });
  rows.addEventListener("change", (event) => {
    if (event.target.tagName === "SELECT") {
      const input = event.target.closest(".stack").querySelector("input");
      input.hidden = input.disabled = event.target.value !== "other";
      input.required = !input.disabled;
      if (input.required) input.focus();
    }
    describe();
  });
  add.addEventListener("click", () => {
    selected = readRows();
    selected.push(choices.find((code) => !selected.includes(code)) || "");
    render();
    rows.lastElementChild.querySelector("select").focus();
  });
  rows.addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove]");
    if (!remove) return;
    selected = readRows();
    selected.splice(Number(remove.dataset.remove), 1);
    render();
  });
  render();
  return () => {
    if (mode.value === "english") return ["en"];
    const result = readRows().map(resolveLanguage);
    if (new Set(result).size !== result.length)
      throw Error("Choose a different language for each selection.");
    return result;
  };
}

async function setup(mode, id) {
  let resumes = [];
  if (app.user) {
    try {
      resumes = await api("/resumes");
    } catch {}
  }
  if (id !== app.view) return;
  const current = app.config || {};
  const m = ["custom", "auto", "hybrid"].includes(mode)
    ? mode
    : current.mode || "auto";
  let bank = current.custom_questions || [];
  try {
    const s = sessionStorage.getItem("ios-bank-import");
    if (s) {
      const v = JSON.parse(s);
      if (Array.isArray(v)) {
        bank = v;
        sessionStorage.removeItem("ios-bank-import");
      }
    }
  } catch {}
  const select = (name, items, initial) =>
    `<select name="${name}">${values(items, current[name] ?? initial)}</select>`;
  main.innerHTML =
    heading(
      "Interview studio",
      "Set up an interview",
      "Choose your questions, difficulty and practice format.",
    ) +
    `<form id="setupform" class="panel"><h2>Interview details</h2><div class="formgrid form-block">
 <div class="wide"><span class="sect-label" style="margin-left:0">Question source</span><div class="mode-list">${[
   ["auto", "Resume / role"],
   ["custom", "Custom questions"],
   ["hybrid", "Hybrid"],
 ]
   .map(
     ([v, t]) =>
       `<label class="mode-option"><input type="radio" name="mode" value="${v}" ${m === v ? "checked" : ""}>${t}</label>`,
   )
   .join("")}</div></div>
 ${field("Interview title", `<input name="title" maxlength="100" value="${esc(current.title || "")}" placeholder="e.g. Backend interview prep">`)}
 ${field("Target role", `<input required name="role" maxlength="100" value="${esc(current.role || "Software engineer")}">`)}
 ${field("Experience level", select("experience", ["entry level", "early career", "mid level", "senior"], "early career"))}
 ${field(
   "Difficulty",
   select(
     "difficulty",
     [
       ["beginner", "Beginner"],
       ["intermediate", "Intermediate"],
       ["advanced", "Advanced"],
     ],
     "intermediate",
   ),
 )}
 ${field("Category", select("category", ["technical", "behavioral", "hr", "project-based", "resume-based", "scenario-based", "mixed"], "technical"))}
 ${field("Maximum questions", `<input type="number" name="max_questions" required min="1" max="25" value="${esc(current.max_questions || 10)}">`)}
 ${field("Duration in minutes", `<input type="number" name="duration_minutes" required min="1" max="120" value="${esc(current.duration_minutes || 30)}">`)}
 </div>
 <div class="form-block"><h3>Interview languages</h3>
 ${field("Language mode", '<select name="language_mode"><option value="english">English only (default)</option><option value="single">Choose a single language</option><option value="multi">Multiple languages</option></select>')}
 <div class="formgrid" id="language-rows"></div>
 <button type="button" id="add-language" class="btn secondary tiny" hidden>Add another language</button>
 <p class="help" id="language-help" aria-live="polite"></p></div>
 <div id="resume-fields" class="form-block"><h3>Role and resume</h3><div class="formgrid">
 ${app.user && !cloudflareStage ? field("Saved resume", `<select name="resume_id"><option value="">Use my skills below</option>${resumes.map((r) => `<option value="${esc(r.id)}" ${r.id === current.resume_id ? "selected" : ""}>${esc(r.filename)}</option>`).join("")}</select><small><a class="link" href="#resumes">Manage resumes</a></small>`) : ""}
 ${localResumePanel()}
 ${field("Confirmed skills", `<input name="skills" value="${esc((current.skills || []).join(", "))}" maxlength="500" placeholder="Python, SQL, Docker"><small>Separate skills with commas.</small>`)}
 ${field("Job description (optional)", `<textarea name="job_description" maxlength="6000" placeholder="Paste the responsibilities you want to practise.">${esc(current.job_description || "")}</textarea>`, true)}
 </div></div>
 <div id="custom-fields" class="form-block"><h3>Your questions</h3>${field("One question per line", `<textarea name="custom_questions" maxlength="40000" rows="5" placeholder="How would you investigate a slow SQL query?">${esc(bank.map((q) => (typeof q === "string" ? q : q.text)).join("\n"))}</textarea><small>${demo ? "Paste your questions in the order you want to practise." : "Use the question library to save, import, reorder and reuse questions."}</small>`)}
 <div class="formgrid" style="margin-top:12px"><div id="strict-custom-field">${checked("Strict custom mode · keep exact questions and order", "strict_custom", current.strict_custom !== false)}</div><div id="ratio-field">${field("Custom share (%)", `<input type="number" min="1" max="99" name="custom_percent" value="${esc(current.custom_percent || 50)}">`)}</div></div></div>
 <div class="form-block"><h3>Practice settings</h3><div class="formgrid">
 ${field(
   "Practice engine",
   select(
     "provider_mode",
     app.user
       ? [
           ["offline", "Account · built-in questions"],
           ["device", "Device only · offline"],
           ["local", "Local AI · Ollama"],
           ["cloud", "Cloud AI · configured providers"],
         ].filter(([id]) => !cloudflareStage || ["offline","device"].includes(id))
       : [["device", "Device only · offline"]],
     app.user ? "offline" : "device",
   ),
 )}
 ${field(
   "Question order",
   select(
     "ordering",
     [
       ["sequential", "Sequential"],
       ["random", "Randomized"],
     ],
     "sequential",
   ),
 )}
 ${field(
   "Hands-free pause before submit",
   select(
     "voice_silence_ms",
     [
       [1500, "1.5 seconds"],
       [2500, "2.5 seconds"],
       [4000, "4 seconds"],
       [6000, "6 seconds"],
     ],
     2500,
   ),
 )}
 ${field(
   "Hands-free answer time limit",
   select(
     "voice_answer_seconds",
     [
       [30, "30 seconds"],
       [60, "60 seconds"],
       [90, "90 seconds"],
       [120, "120 seconds"],
     ],
     90,
   ),
 )}
 ${checked("Allow adaptive follow-up questions within the total limit", "followups", current.followups === true)}
 ${checked("Monitor browser events and enabled camera checks", "proctoring", current.proctoring !== false)}
 ${checked("Strict practice · five countable warnings end the session", "strict", current.strict !== false)}
 <div class="wide" id="consent-cloud">${checked("Send selected skills, job context and submitted answers to the configured cloud AI provider for question generation and feedback.", "cloud_consent", false)}${checked("Also allow the configured secondary provider if the primary service fails.", "secondary_consent", false)}</div>
 </div></div><div class="form-status" role="alert"></div><div class="form-footer"><button class="btn">Continue to device check ${icon("arrow")}</button></div></form>`;
  const form = $("#setupform");
  const readLanguages = bindLanguages(form, sessionLanguages(current));
  bindLocalResume(form);
  modeFields(form);
  form.addEventListener("change", (e) => {
    modeFields(form);
    if (e.target.name === "resume_id") {
      const r = resumes.find((x) => x.id === e.target.value);
      if (r) {
        form.elements.skills.value = (r.skills || []).join(", ");
      }
    }
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    void formTask(form, async () => {
      const data = new FormData(form);
      const v = Object.fromEntries(data);
      const mode = v.mode;
      const q = v.custom_questions
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean)
        .map(
          (x) =>
            bank.find((item) => typeof item === "object" && item.text === x) ||
            x,
        );
      if (mode !== "auto" && !q.length)
        throw new Error("Add at least one custom question.");
      if (
        mode === "hybrid" &&
        q.length <
          Math.round((Number(v.max_questions) * Number(v.custom_percent)) / 100)
      )
        throw new Error("Add more custom questions or lower the custom share.");
      if (v.provider_mode === "cloud" && !data.has("cloud_consent"))
        throw new Error(
          "Cloud processing requires your consent. Select another engine to keep this practice local.",
        );
      if (v.strict && !v.proctoring)
        throw new Error("Enable monitoring to use strict practice.");
      app.config = {
        title: v.title.trim() || `${v.role.trim()} practice`,
        role: v.role.trim(),
        mode,
        experience: v.experience,
        difficulty: v.difficulty,
        languages: readLanguages(),
        category: v.category,
        max_questions: Number(v.max_questions),
        duration_minutes: Number(v.duration_minutes),
        skills: v.skills
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        job_description: v.job_description.trim(),
        resume_id: v.resume_id || null,
        custom_questions: mode === "auto" ? [] : q,
        custom_percent: Number(v.custom_percent),
        strict_custom: mode === "custom" && data.has("strict_custom"),
        ordering: v.ordering,
        followups:
          data.has("followups") &&
          !(mode === "custom" && data.has("strict_custom")),
        monitoring_version: 2,
        voice_silence_ms: Number(v.voice_silence_ms),
        voice_answer_seconds: Number(v.voice_answer_seconds),
        consent_camera: data.has("proctoring"),
        proctoring: data.has("proctoring"),
        strict: data.has("strict"),
        provider_mode: v.provider_mode,
        cloud_consent: data.has("cloud_consent"),
        consent_cloud: data.has("cloud_consent"),
        secondary_consent: data.has("secondary_consent"),
        consent_secondary: data.has("secondary_consent"),
      };
      if (mode === "custom" && app.config.strict_custom)
        app.config.max_questions = Math.min(q.length, app.config.max_questions);
      go("devices");
    });
  };
}
const voiceRun = {
  sid: null,
  qid: null,
  seq: 0,
  active: false,
  engine: "local",
  readAloud: true,
  recognizer: null,
  cancelPlayback: null,
  stage: "off",
  deadline: 0,
  message: "Choose a speech service, then start when you are ready.",
};
let ambientMonitor = null,
  ambientGeneration = 0;
const eventLabels = {
  tab_hidden: "Interview tab hidden",
  fullscreen_exit: "Exited fullscreen",
  focus_lost: "Window lost focus",
  focus_loss: "Window lost focus",
  face_absent: "Face outside the camera view",
  multiple_faces: "Multiple faces in view",
  head_side: "Sustained sideways head turn",
  head_down: "Sustained downward head position",
  head_pose: "Sustained head movement",
  head_turn: "Sustained head movement",
  phone_detected: "Possible phone in camera view",
  speech_during_quiet_interval:
    "Possible speech during declared quiet interval",
  background_audio: "Sustained background sound",
  camera_disconnected: "Camera disconnected",
  microphone_disconnected: "Microphone disconnected",
  low_light: "Low camera lighting",
  tracking_uncertain: "Tracking uncertain",
};
function monitoringPolicy(cfg) {
  if (!cfg?.proctoring) return "Monitoring is off for this session.";
  if (cfg.monitoring_version !== 2)
    return cfg.strict
      ? "Five countable browser warnings end this session. Camera observations are advisory."
      : "Browser and camera observations are advisory in this session.";
  return `Tab changes, fullscreen exits, loss of focus and sustained camera observations can produce warnings. Camera checks need an enabled camera and available models. Background sound is advisory. ${cfg.strict ? "Five countable warnings end this practice." : "Warnings are logged without ending practice."}`;
}
function showWarning(session, latest = session.events?.at(-1)) {
  const panel = $("#warning-banner");
  if (!panel) return;
  const count = Number(session.warning_count) || 0,
    strict = !!session.config?.strict;
  panel.className = count >= 4 && strict ? "error" : "info";
  panel.replaceChildren();
  const label = document.createElement("strong");
  label.textContent =
    count >= 4 && strict
      ? "Final warning · "
      : strict
        ? "Strict monitoring · "
        : "Practice monitoring · ";
  panel.append(
    label,
    document.createTextNode(
      `${count}${strict ? " / 5" : ""} countable warning${count === 1 ? "" : "s"}.`,
    ),
  );
  if (latest) {
    const detail = document.createElement("div");
    detail.textContent = `${(latest.counted ?? latest.countable) ? "Warning" : "Observation"}: ${eventLabels[latest.kind] || String(latest.kind || "Activity").replaceAll("_", " ")}. ${strict && count === 4 ? "One more countable warning ends this session." : ""}`;
    panel.append(detail);
  }
}
function refreshMonitorHealth(state) {
  const target = $("#monitor-health");
  if (!target) return;
  const h = state || app.devices?.monitoringHealth?.() || {};
  target.textContent = `Camera: ${h.camera || (app.devices?.stream ? "on" : "off")} · Face: ${h.face || "inactive"} · Phone: ${h.phone || "inactive"} · Background mic: ${ambientMonitor ? "enabled" : "off"}`;
}
function stopAmbient() {
  ambientGeneration++;
  const monitor = ambientMonitor;
  ambientMonitor = null;
  monitor?.stop();
  refreshMonitorHealth();
}
async function toggleAmbient() {
  if (ambientMonitor) {
    stopAmbient();
    updateVoiceControls();
    deviceStatus("Background sound monitoring stopped.");
    return;
  }
  if (
    !app.live?.config?.proctoring ||
    app.route !== "room" ||
    app.live.status !== "active"
  )
    return;
  const generation = ++ambientGeneration,
    sid = app.live.id;
  const { BackgroundAudioMonitor } = await import("./handsfree.js");
  if (
    generation !== ambientGeneration ||
    app.live?.id !== sid ||
    app.route !== "room"
  )
    return;
  const monitor = new BackgroundAudioMonitor({
    isSuppressed: () =>
      !$("#quiet-interval")?.checked ||
      app.route !== "room" ||
      app.live?.id !== sid ||
      app.live?.status !== "active" ||
      app.submitPending ||
      !!(
        document.hidden ||
        voiceRun.active ||
        recording ||
        audioFile ||
        app.devices?.utterance ||
        app.devices?.recorder ||
        app.devices?.recognition ||
        document.activeElement === $("#answer")
      ),
    onWarning: (eventId, details) => {
      if (generation === ambientGeneration)
        logEvent(
          details?.kind === "speech_during_quiet_interval"
            ? details.kind
            : "background_audio",
          eventId,
          details,
        );
    },
    onStatus: (message) => {
      if (generation === ambientGeneration) deviceStatus(message);
    },
  });
  ambientMonitor = monitor;
  refreshMonitorHealth();
  try {
    await monitor.start({ classifySpeech: true });
    if (generation !== ambientGeneration) {
      monitor.stop();
      return;
    }
    updateVoiceControls();
  } catch (e) {
    if (ambientMonitor === monitor) stopAmbient();
    throw e;
  }
}
function handsFreePanel() {
  return `<section class="info stack" aria-labelledby="spoken-title"><h3 id="spoken-title">Hands-free interview</h3><p>Hear each question, then answer aloud. A pause or the answer time limit submits a finished transcript and advances to the next question. Stop at any time to edit the draft.</p>
 ${field(
   "Speech service",
   `<select id="speech-engine">${values(
     [
       ["local", "On this device"],
       ["browser", "Browser speech service"],
     ],
     voiceRun.engine,
   )}</select>`,
 )}
 <p class="help" id="speech-disclosure"></p>
 <label class="check"><input id="read-questions" type="checkbox" ${voiceRun.readAloud ? "checked" : ""}>Read each question aloud with a local voice</label>
 <div class="controls">${btn("Start hands-free", "handsfree", "btn", "record")}</div><div id="speech-status" role="status" aria-live="polite"></div><small id="speech-clock"></small></section>`;
}
function updateVoiceControls() {
  const active = voiceRun.active,
    start = main.querySelector('[data-action="handsfree"]'),
    engine = $("#speech-engine"),
    read = $("#read-questions");
  if (start) {
    start.textContent = active ? "Stop hands-free" : "Start hands-free";
    start.disabled = !!$("#answer")?.readOnly;
  }
  if (engine) {
    engine.disabled = active;
    engine.value = voiceRun.engine;
  }
  if (read) {
    read.disabled = active;
    read.checked = voiceRun.readAloud;
  }
  if ($("#speech-disclosure"))
    $("#speech-disclosure").textContent =
      voiceRun.engine === "local"
        ? "Starting permits on-device microphone transcription. English may download a local speech model (about 40–50 MB) on first use."
        : "Starting permits the browser vendor’s speech service to process microphone audio for each answer in this session.";
  if (
    $("#speech-status") &&
    $("#speech-status").textContent !== voiceRun.message
  )
    $("#speech-status").textContent = voiceRun.message;
  if ($("#speech-clock"))
    $("#speech-clock").textContent =
      active && voiceRun.stage === "listening" && voiceRun.deadline
        ? `${Math.max(0, Math.ceil((voiceRun.deadline - Date.now()) / 1000))}s remaining for this answer`
        : "";
  const ambient = main.querySelector('[data-action="ambient"]');
  if (ambient)
    ambient.textContent = ambientMonitor
      ? "Stop background sound check"
      : "Enable background sound check";
}
function stopHandsFree(
  message = "Hands-free is off. Your draft is available to edit.",
) {
  const v = voiceRun;
  v.seq++;
  v.active = false;
  v.qid = null;
  v.sid = null;
  v.stage = "off";
  v.deadline = 0;
  v.message = message;
  const cancel = v.cancelPlayback;
  v.cancelPlayback = null;
  cancel?.();
  const recognizer = v.recognizer;
  v.recognizer = null;
  recognizer?.stop();
  updateVoiceControls();
}
function readQuestionForVoice(text, lang) {
  const voice = getDevices()
    .localVoices()
    .find(
      (v) =>
        v.lang?.toLowerCase().split("-")[0] ===
        lang.toLowerCase().split("-")[0],
    );
  if (!voice)
    throw new Error(
      "No local reading voice is available for this language. Uncheck ‘Read each question aloud’ to read on screen, or enable a system voice.",
    );
  return new Promise((resolve, reject) => {
    const synth = globalThis.speechSynthesis,
      u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      voiceRun.cancelPlayback = null;
      u.onend = u.onerror = null;
      if (err) {
        synth.cancel();
        reject(err);
      } else resolve();
    };
    const timer = setTimeout(
      () =>
        finish(
          new Error(
            "Question playback timed out. Check your speaker or read the question on screen.",
          ),
        ),
      Math.min(120000, Math.max(20000, text.length * 160)),
    );
    voiceRun.cancelPlayback = () =>
      finish(new Error("Question playback stopped."));
    u.onend = () => finish();
    u.onerror = () =>
      finish(new Error("Question playback failed. You can read it on screen."));
    synth.speak(u);
  });
}
async function startSpokenTurn() {
  const v = voiceRun,
    s = app.live,
    q = activeQuestion(s || {});
  if (
    !v.active ||
    v.sid !== s?.id ||
    !q ||
    v.qid === q.id ||
    s.status !== "active" ||
    app.route !== "room"
  )
    return;
  const editor = $("#answer");
  if (!editor || editor.readOnly) {
    stopHandsFree("Synchronize the current answer before starting hands-free.");
    return;
  }
  const turn = ++v.seq;
  v.qid = q.id;
  v.stage = "preparing";
  v.deadline = 0;
  const current = () =>
    v.active &&
    turn === v.seq &&
    app.live?.id === s.id &&
    app.live?.current_question_id === q.id &&
    app.live?.status === "active" &&
    app.route === "room" &&
    editor.isConnected &&
    !document.hidden;
  const lang = voiceLocale(
      $("#voice-language")?.value ||
        q.language ||
        sessionLanguages(s.config)[0],
    ),
    silenceMs = Number(s.config.voice_silence_ms) || 2500,
    limit = Number(s.config.voice_answer_seconds) || 90;
  try {
    if (v.readAloud) {
      v.message =
        "Interviewer is speaking. The microphone starts after the question.";
      updateVoiceControls();
      await readQuestionForVoice(q.text, lang);
    }
    if (!current()) return;
    const { HandsFreeSpeech } = await import("./handsfree.js");
    if (!current()) return;
    const recognizer = new HandsFreeSpeech({
      onText: (text) => {
        if (current()) {
          editor.value = text;
          editor.dispatchEvent(new Event("input"));
        }
      },
      onStatus: (message) => {
        if (current()) {
          v.message = message;
          updateVoiceControls();
        }
      },
      onStop: (reason) => {
        if (current() && reason !== "submitted")
          stopHandsFree(
            reason === "empty"
              ? "No finished answer was heard. Nothing was submitted. Start again or type."
              : `Speech stopped (${reason}). Your draft was kept. Start again or type.`,
          );
      },
      onSubmit: async (text) => {
        if (!current() || !String(text || "").trim() || app.submitPending)
          return;
        v.stage = "submitting";
        v.deadline = 0;
        v.message = "Saving your spoken answer…";
        updateVoiceControls();
        editor.value = text;
        editor.dispatchEvent(new Event("input"));
        await sendAnswer(false);
        if (current())
          stopHandsFree(
            "This question is still open. Review the draft or retry synchronization.",
          );
      },
    });
    v.recognizer = recognizer;
    v.message = "Starting microphone…";
    updateVoiceControls();
    await recognizer.start({
      initialText: editor.value,
      language: lang,
      localOnly: v.engine === "local",
      allowLocalModel: v.engine === "local",
      silenceMs,
      maxAnswerMs: limit * 1000,
    });
    if (!current()) {
      recognizer.stop();
      return;
    }
    if (v.stage !== "submitting") {
      v.stage = "listening";
      v.deadline = Date.now() + limit * 1000;
      v.message = `Listening. A ${silenceMs / 1000}s pause after speech submits your answer.`;
      updateVoiceControls();
    }
  } catch (e) {
    if (
      turn === v.seq ||
      (!v.active &&
        editor.isConnected &&
        app.route === "room" &&
        app.live?.id === s.id)
    ) {
      stopHandsFree(e.message || "Speech stopped. Your draft is available.");
    }
  }
}
async function toggleHandsFree() {
  if (voiceRun.active) {
    stopHandsFree();
    return;
  }
  const s = app.live,
    d = getDevices();
  if (
    s?.status !== "active" ||
    app.submitPending ||
    !$("#answer") ||
    $("#answer").readOnly
  )
    return;
  if (d.recognition || d.recorder || recording || audioFile)
    throw new Error(
      "Stop dictation and send or discard any recording before starting hands-free.",
    );
  const engine = $("#speech-engine").value;
  if (
    engine === "browser" &&
    !confirm(
      "Allow your browser's speech service to process microphone audio for this interview? Transcripts submit automatically after the configured pause or time limit.",
    )
  )
    return;
  d.stopSpeaking();
  voiceRun.engine = engine;
  voiceRun.readAloud = $("#read-questions").checked;
  voiceRun.active = true;
  voiceRun.sid = s.id;
  voiceRun.qid = null;
  voiceRun.message = "Preparing the question…";
  updateVoiceControls();
  await startSpokenTurn();
}
function deviceStatus(msg) {
  const n = $("#device-status");
  if (n) n.textContent = msg;
}
function getDevices() {
  if (!app.devices)
    app.devices = new InterviewDevices({
      onStatus: deviceStatus,
      onHealth: refreshMonitorHealth,
      onTranscript: (text) => {
        const a = $("#answer");
        if (a) {
          a.value = (a.value + " " + text).trim();
          a.dispatchEvent(new Event("input"));
        }
      },
      onEvent: (kind, eventId, details) =>
        void logEvent(kind, eventId, details),
    });
  return app.devices;
}
let mediaWatch, mediaListeners, reconnectRequired = false;
function monitorRequiredInputs(devices) {
  clearInterval(mediaWatch);
  mediaListeners?.abort();
  mediaListeners = new AbortController();
  const check = () => {
    if (app.devices !== devices) return;
    const ready = devices.requiredInputsReady();
    if (app.route === "devices") {
      const begin = main.querySelector('[data-action="begin"]');
      if (begin && !app.creating) begin.disabled = !ready;
      const enable = main.querySelector('[data-action="camera"]');
      if (enable) enable.disabled = ready;
    }
    if (!ready && app.route === "room" && !reconnectRequired && !$("#recover-devices")) {
      reconnectRequired = true;
      stopHandsFree();
      stopAmbient();
      devices.stopVoice();
      devices.stopRecording();
      devices.stopSpeaking();
      const editor = $("#answer");
      if (editor?.dataset.qid) checkpointDraft(editor.dataset.owner,editor.dataset.sid,editor.dataset.qid,editor.value);
      main.inert = true;
      void route(true).finally(() => { main.inert = false; });
    }
  };
  for (const track of devices.stream?.getTracks() || []) {
    for (const event of ["ended","mute","unmute"])
      track.addEventListener(event,check,{signal:mediaListeners.signal});
  }
  mediaWatch = setInterval(check,300);
  check();
}
async function deviceRecovery(session, local, view) {
  reconnectRequired = true;
  clearInterval(app.timer);
  let pauseError;
  if (session.status === "active") {
    try {
      app.live = local ? await localAPI().transition(session.id,"pause")
        : await api("/sessions/"+encodeURIComponent(session.id)+"/pause","POST",{});
    } catch (error) { pauseError = error; }
  }
  if (view !== app.view) return;
  main.innerHTML = heading("Interview room","Camera and microphone required",
    pauseError ? "The device check has locked this room. Reconnect to the server to save the pause."
               : "Interview paused. Enable both devices before resuming.") +
    '<section id="recover-devices" class="panel stack"><video id="preview" muted autoplay playsinline aria-label="Local camera preview"></video>' +
    (pauseError ? btn("Retry connection","retry") : btn("Enable camera and microphone","camera")) +
    '<p id="device-status" role="status"></p>'+btn("End interview","end","ghost")+'</section>';
}
function resetDevices() {
  clearInterval(mediaWatch);
  mediaListeners?.abort();
  reconnectRequired = false;
  stopHandsFree();
  stopAmbient();
  try {
    app.devices?.dispose();
  } catch {}
  app.devices = null;
  app.voice = false;
  app.camera = null;
}
function deviceView() {
  if (!app.config) {
    go("setup");
    return;
  }
  const config = app.config;
  main.innerHTML =
    heading(
      "Interview studio",
      "Device check",
      "Allow camera and microphone access to begin. Both devices must stay active throughout the interview.",
    ) +
    `<div class="split"><section class="panel stack"><h2>Check your setup</h2><div class="preview"><video id="preview" muted autoplay playsinline aria-label="Local camera preview"></video></div><div class="controls">${btn("Enable camera and microphone", "camera", "btn secondary", "camera")}${btn("Calibrate head pose", "calibrate", "btn secondary")}${btn("Test speaker", "speaker", "btn secondary", "volume")}</div><p id="device-status" role="status" class="info">No camera or microphone access requested.</p><small id="monitor-health">Camera: off · Face: inactive · Phone: inactive · Background mic: off</small><div class="availability"><strong>Network</strong> · ${navigator.onLine ? "Online" : "Offline"} &nbsp; <strong>Fullscreen</strong> · ${document.fullscreenEnabled ? "Available" : "Unavailable"}</div></section>
 <section class="panel stack"><h2>Session details</h2><p><strong>${esc(config.title)}</strong><br>${esc(config.difficulty)} · ${config.max_questions} questions · ${config.duration_minutes} minutes<br>Interview languages: ${esc(sessionLanguages(config).map(languageName).join(", "))}</p><p class="muted">${esc(monitoringPolicy(config))}</p><p class="help">Both devices must stay connected even when typing. You can end the interview at any time.</p><div id="start-status" role="alert"></div><button type="button" disabled class="btn" data-action="begin">Begin interview</button>${anchor("Edit configuration", "#setup", "ghost")}</section></div>`;
}
async function begin(button) {
  if (button.disabled || !app.devices?.requiredInputsReady()) return;
  button.disabled = true;
  app.creating = true;
  const status = $("#start-status");
  try {
    const cfg = { ...app.config };
    app.local = cfg.provider_mode === "device" || !app.user;
    if (app.local) cfg.provider_mode = "offline";
    if (
      app.local &&
      cfg.mode !== "custom" &&
      cfg.languages?.some((code) => !hasBank(code))
    )
      status.textContent =
        "Preparing on-device translation. Your browser may download a language pack.";
    const s = app.local
      ? await localAPI().create(cfg)
      : await api("/sessions", "POST", cfg);
    app.live = s;
    app.config = null;
    go(`room/${app.local ? "device" : "account"}/${encodeURIComponent(s.id)}`);
  } catch (e) {
    status.className = "error";
    status.textContent = e.message;
  } finally {
    app.creating = false;
    button.disabled = !app.devices?.requiredInputsReady();
  }
}
async function deviceAction(action, button) {
  const d = getDevices();
  button.disabled = true;
  try {
    switch (action) {
      case "camera":
        if (!d.requiredInputsReady()) await d.startCamera($("#preview"), true);
        if (app.devices !== d) return;
        app.camera = d.stream;
        monitorRequiredInputs(d);
        if (d.requiredInputsReady()) {
          reconnectRequired = false;
          deviceStatus("Camera and microphone are active.");
          if (app.route === "devices" && app.config?.proctoring && app.config.monitoring_version === 2 && !d.calibrating && !d.worker && !d.detector) {
            void d.calibrate().catch(() => {}); // Warm the models and establish a baseline before the first question.
          }
          if (app.route === "room") await route(true);
        }
        break;
      case "calibrate":
        await d.calibrate();
        deviceStatus("Neutral head pose calibrated.");
        break;
      case "testmic": {
        const result = await d.checkMicrophone();
        deviceStatus(
          `Microphone available. Sample level ${Math.round((result.level || 0) * 100)}%.`,
        );
        break;
      }
      case "speaker":
        await d.speak("Welcome to your practice interview.");
        break;
      case "fullscreen":
        await d.enterFullscreen(document.documentElement);
        break;
    }
  } catch (e) {
    const message =
      demo &&
      action === "calibrate" &&
      /assets|module|wasm|fetch/i.test(e.message)
        ? "The face model is unavailable right now. Keep the local preview, or continue with text."
        : e.message;
    deviceStatus(message);
    notify(message);
  } finally {
    button.disabled = action === 'camera' && d.requiredInputsReady();
  }
}
let audioFile = null,
  recording = false,
  draftTimer = null,
  expiredCheck = false,
  warningChain = Promise.resolve();
function stopRoom(keepDevices = false) {
  clearInterval(app.timer);
  app.timer = null;
  clearTimeout(draftTimer);
  draftTimer = null;
  app.voice = false;
  audioFile = null;
  recording = false;
  app.submitPending = false;
  if (!keepDevices) resetDevices();
}
function activeQuestion(s) {
  return s.questions?.find((q) => q.id === s.current_question_id);
}
// Retain the latest input synchronously across reload until IndexedDB commits.
// Each tab keeps at most one such record per profile.
const checkpointKey = (owner) => "interviewos-pending-draft:" + owner;
function pendingDraft(owner, sid, qid) {
  try {
    const row = JSON.parse(sessionStorage.getItem(checkpointKey(owner)));
    if (row && row.expires <= Date.now())
      sessionStorage.removeItem(checkpointKey(owner));
    else if (
      row?.sid === sid &&
      row.qid === qid &&
      typeof row.text === "string"
    )
      return row.text;
  } catch {}
  return null;
}
function checkpointDraft(owner, sid, qid, text) {
  try {
    sessionStorage.setItem(
      checkpointKey(owner),
      JSON.stringify({ sid, qid, text, expires: Date.now() + 7 * 86400000 }),
    );
  } catch {}
}
function clearCheckpoint(owner) {
  try {
    sessionStorage.removeItem(checkpointKey(owner));
  } catch {}
}
async function persistEditorDraft(owner, sid, qid, text) {
  await saveDraft(owner, sid, qid, text);
  if (pendingDraft(owner, sid, qid) === text) clearCheckpoint(owner);
}
async function getSession(id, local) {
  return local
    ? localAPI().get(id)
    : api(`/sessions/${encodeURIComponent(id)}`);
}
async function room(id, local, view) {
  if (!local && !app.user) {
    await login(false);
    return;
  }
  app.local = local;
  const session = await getSession(id, local);
  if (view !== app.view) return;
  app.live = session;
  if (isFinal(session)) {
    go(`report/${local ? "device" : "account"}/${encodeURIComponent(id)}`);
    return;
  }
  if (reconnectRequired || !app.devices?.requiredInputsReady()) {
    await deviceRecovery(session, local, view);
    return;
  }
  const q = activeQuestion(session);
  const ix = session.questions?.findIndex((x) => x.id === q?.id) ?? 0;
  const total = session.questions?.length || 0;
  const cfg = session.config || {};
  const languages = sessionLanguages(cfg);
  const questionLanguage = q?.language || languages[ix % languages.length];
  const paused = session.status === "paused";
  const owner = guest();
  let restored = "";
  let queued = null;
  if (!paused && q) {
    const checkpoint = pendingDraft(owner, id, q.id);
    restored = checkpoint ?? (await readDraft(owner, id, q.id));
    if (checkpoint !== null)
      await persistEditorDraft(owner, id, q.id, checkpoint);
    if (!local && app.user)
      queued = (await pendingAnswers(owner)).find(
        (row) => row.sid === id && row.payload.question_id === q.id,
      );
    if (view !== app.view) return;
  }
  main.innerHTML =
    heading(
      "Interview room",
      titleOf(session),
      `${cfg.role || "Practice"} · ${cfg.difficulty || ""} · ${local ? "Device only" : cfg.provider || cfg.provider_mode || "Account"}`,
    ) +
    `${cfg.proctoring ? '<div class="info" id="warning-banner" role="status" aria-live="polite"></div>' : ""}<div class="split"><div class="panel stack"><div class="roommeta">${badge(paused ? "Paused" : "In session")}<span class="time" id="clock" aria-label="Time remaining"></span></div>
 <div><div class="statline"><strong>Question ${ix + 1} of ${total}</strong><small>${esc(languages.length > 1 ? languageName(questionLanguage) + " · " : "")}${esc(q?.skill || "Practice")}</small></div><progress class="progress" max="${Math.max(total, 1)}" value="${Math.max(ix, 0)}"></progress></div>
 <div><h2 class="question" dir="auto" lang="${esc(questionLanguage)}">${paused ? "Session paused" : esc(q?.text || "Loading the next question…")}</h2>${paused ? "" : btn("Read question aloud", "repeat", "ghost tiny", "volume")}</div>
 ${
   paused
     ? `<div class="info">Your submitted answers are saved.</div>${btn("Resume interview", "resume", "btn", "play")}`
     : `${handsFreePanel()}<div>${field("Your answer", `<textarea class="textbox" dir="auto" id="answer" rows="7" maxlength="12000" placeholder="Explain your reasoning, then give a concrete example."></textarea>`, true)}<small id="draft-status" role="status">Draft on this device</small></div>
 <p class="help">Answer in ${esc(languages.map(languageName).join(" / "))}.</p>
 ${
   languages.length > 1
     ? field(
         "Dictation language",
         `<select id="voice-language">${values(
           languages.map((code) => [code, languageName(code)]),
           questionLanguage,
         )}</select>`,
       )
     : ""
 }
 <div class="controls">${btn("Dictate locally", "voice", "btn secondary tiny", "record")}${btn("Browser dictation", "remote-voice", "ghost tiny")}${!local && ["groq", "ollama"].includes(cfg.provider) ? btn("Record for transcription", "record", "btn secondary tiny", "record") : ""}</div><div id="audio-review" class="help" role="status"></div>
 <div class="actions">${btn("Submit answer", "submit", "btn", "arrow")}${btn("Skip question", "skip", "ghost")}${btn("Pause", "pause", "ghost")}</div>`
 }
 <div id="room-status" role="status"></div></div>
 <aside class="panel stack"><h2>Session controls</h2><div class="preview"><video id="preview" muted autoplay playsinline aria-label="Local camera preview"></video></div><div class="controls">${btn("Calibrate", "calibrate", "btn secondary tiny")}${btn("Fullscreen", "fullscreen", "btn secondary tiny")}</div><small id="device-status" role="status">${app.camera ? "Camera and microphone active on this device" : "Camera and microphone required"}</small><small id="monitor-health"></small>${cfg.proctoring && !paused ? `<p class="help">Optional background check uses local microphone levels and may identify speech-like sound during a declared quiet interval. It does not identify a speaker. No audio is stored or uploaded.</p>${btn("Enable background sound check", "ambient", "btn secondary tiny", "record")}<label class="check"><input type="checkbox" id="quiet-interval">I am not answering; check this quiet interval</label>` : ""}<div class="statline"><strong>Warnings</strong><span class="badge warm" id="warn-count">${Number(session.warning_count) || 0}${cfg.strict ? " / 5" : ""}</span></div><p class="help">${esc(monitoringPolicy(cfg))}</p>${btn("End interview", "end", "btn secondary")}${session.config.admission_reason ? `<div class="info">${esc(session.config.admission_reason)}</div>` : ""}</aside></div>`;
  const d = getDevices();
  try {
    if (d.stream) {
      d.video = $("#preview");
      d.video.srcObject = d.stream;
      void d.video.play().catch(() => {});
    }
    if (paused || !cfg.proctoring) d.stopMonitoring();
    else if (!d.monitoring)
      d.startMonitoring({
        strict: !!cfg.strict,
        autoCalibrate: cfg.monitoring_version === 2,
        phoneDetection: cfg.monitoring_version === 2,
      });
    refreshMonitorHealth();
    showWarning(session);
  } catch (e) {
    deviceStatus(e.message);
  }
  const answer = $("#answer");
  if (answer && q) {
    answer.value = restored;
    Object.assign(answer.dataset, { owner, sid: id, qid: q.id });
    if (restored)
      $("#draft-status").textContent = "Draft restored from this device";
    answer.addEventListener("input", (e) => {
      if (e.isTrusted && voiceRun.active)
        stopHandsFree("Hands-free stopped while you edit.");
      const text = answer.value;
      checkpointDraft(owner, id, q.id, text);
      $("#draft-status").textContent = "Saving draft…";
      clearTimeout(draftTimer);
      draftTimer = setTimeout(
        () =>
          persistEditorDraft(owner, id, q.id, text)
            .then(() => {
              if (
                answer.isConnected &&
                answer.value === text &&
                $("#draft-status")
              )
                $("#draft-status").textContent = "Draft saved on this device";
            })
            .catch(() => notify("Draft storage unavailable on this device.")),
        180,
      );
    });
  }
  if (answer && queued) showQueuedAnswer(queued.payload);
  if ($("#speech-engine"))
    $("#speech-engine").onchange = (e) => {
      voiceRun.engine = e.target.value;
      updateVoiceControls();
    };
  if ($("#read-questions"))
    $("#read-questions").onchange = (e) => {
      voiceRun.readAloud = e.target.checked;
    };
  updateVoiceControls();
  if (voiceRun.active && !paused && !queued) void startSpokenTurn();
  const clock = () => {
    if (voiceRun.active) updateVoiceControls();
    const el = $("#clock");
    if (!el) return;
    const delta = Math.ceil(Number(session.deadline) - Date.now() / 1000);
    if (!session.deadline || !Number.isFinite(delta)) {
      el.textContent = paused ? "Paused" : "—";
      return;
    }
    const t = Math.max(0, delta);
    el.textContent = paused
      ? "Paused"
      : `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
    if (delta <= 0 && !paused && !expiredCheck) {
      expiredCheck = true;
      if (voiceRun.active)
        stopHandsFree("The session time limit has been reached.");
      void getSession(id, local)
        .then((s) => {
          if (isFinal(s) && app.live?.id === id)
            go(
              `report/${local ? "device" : "account"}/${encodeURIComponent(id)}`,
            );
        })
        .catch(() => {})
        .finally(() => {
          setTimeout(() => {
            expiredCheck = false;
          }, 5000);
        });
    }
  };
  clearInterval(app.timer);
  clock();
  app.timer = setInterval(clock, 1000);
}
function showQueuedAnswer(payload) {
  if (voiceRun.active)
    stopHandsFree(
      "Spoken answer saved locally. Retry synchronization before continuing.",
    );
  const input = $("#answer");
  if (!input) return;
  input.value = payload.text;
  input.readOnly = true;
  const submit = main.querySelector('[data-action="submit"]');
  if (submit) {
    submit.dataset.action = "retry-answer";
    submit.textContent = "Retry sync";
  }
  main
    .querySelectorAll(
      '[data-action="skip"],[data-action="record"],[data-action="voice"],[data-action="remote-voice"]',
    )
    .forEach((b) => (b.hidden = true));
  const status = $("#draft-status");
  if (status)
    status.textContent = "Submitted on this device and waiting to sync.";
}
function logEvent(kind, eventId, details = {}) {
  const s = app.live;
  if (
    !s ||
    app.route !== "room" ||
    s.status !== "active" ||
    !s.config?.proctoring
  )
    return;
  const local = app.local,
    owner = localAPI(),
    payload = {
      kind,
      event_id: eventId || uid(),
      occurred_at: Date.now() / 1000,
      ...(Number.isFinite(details?.duration_ms)
        ? { duration_ms: Math.round(details.duration_ms) }
        : {}),
    };
  const cameraPrompt = s.config.monitoring_version === 2 && (kind === "phone_detected" || kind === "head_side");
  if (cameraPrompt) notify(kind === "phone_detected" ? "Possible phone detected. Move it out of camera view." : "Your head is turned to the side. Look back toward the camera.");
  warningChain = warningChain
    .catch(() => {})
    .then(async () => {
      try {
        const next = local
          ? await owner.event(s.id, payload)
          : await api(
              `/sessions/${encodeURIComponent(s.id)}/events`,
              "POST",
              payload,
            );
        if (app.live?.id !== s.id || app.route !== "room") return;
        const previousWarningCount = app.live.warning_count;
        // A monitoring response can arrive after an answer advanced the question.
        if (next.status === "terminated" || isFinal(next)) app.live = next;
        else {
          app.live.warning_count = next.warning_count;
          app.live.events = next.events;
        }
        showWarning(
          next,
          next.events?.find((ev) => ev.event_id === payload.event_id),
        );
        if ($("#warn-count"))
          $("#warn-count").textContent =
            `${next.warning_count}${next.config?.strict ? " / 5" : ""}`;
        if (isFinal(next)) {
          stopHandsFree();
          stopAmbient();
          notify("Strict practice ended. Your submitted answers are saved.");
          go(
            `report/${local ? "device" : "account"}/${encodeURIComponent(s.id)}`,
          );
        } else if (next.warning_count > previousWarningCount && (!cameraPrompt || (next.config?.strict && next.warning_count === 4)))
          notify(
            next.config?.strict && next.warning_count === 4
              ? "Final warning. One more countable event ends this practice."
              : `Practice warning ${next.warning_count} of 5 · ${kind.replaceAll("_", " ")}`,
          );
      } catch (e) {
        deviceStatus(`Monitoring event could not be saved. ${e.message}`);
      }
    });
}
async function stashDraft() {
  const el = $("#answer");
  if (el?.dataset.qid && !el.readOnly) {
    const { owner, sid, qid } = el.dataset;
    clearTimeout(draftTimer);
    await persistEditorDraft(owner, sid, qid, el.value);
  }
}
async function sendAnswer(skip) {
  if (app.submitPending || reconnectRequired || !app.devices?.requiredInputsReady()) return;
  if (recording || audioFile) {
    notify("Stop recording and send or discard the audio before submitting.");
    return;
  }
  const s = app.live,
    q = activeQuestion(s);
  if (!q) return;
  const text = $("#answer")?.value.trim() || "";
  if (!text && !skip) {
    notify("Type or dictate your answer first.");
    $("#answer")?.focus();
    return;
  }
  if (
    skip &&
    text &&
    !confirm("Skip this question and leave the draft unsubmitted?")
  )
    return;
  app.submitPending = true;
  const slot = $("#room-status"),
    buttons = [
      ...main.querySelectorAll('[data-action="submit"],[data-action="skip"]'),
    ];
  buttons.forEach((b) => (b.disabled = true));
  try {
    await stashDraft();
    if (!app.devices?.requiredInputsReady()) return;
    app.devices?.stopVoice();
    app.devices?.stopSpeaking();
    app.voice = false;
    const payload = {
      question_id: q.id,
      text: skip ? "" : text,
      event_id: uid(),
      skip,
    };
    if (app.local) {
      await localAPI().answer(s.id, payload);
    } else {
      if (!app.user) throw new Error("Sign in to synchronize this answer.");
      const existing = await pendingAnswers(app.user.id);
      const previous = existing.find(
        (x) =>
          (x.sessionId || x.sid || x.session_id) === s.id &&
          (x.payload || x.answer || x).question_id === q.id,
      );
      if (!previous) await queueAnswer(app.user.id, s.id, payload);
      const synced = await syncOutbox();
      if (
        synced?.error &&
        (await pendingAnswers(guest())).some(
          (x) => x.sid === s.id && x.payload.question_id === q.id,
        )
      ) {
        showQueuedAnswer(previous?.payload || payload);
        throw new Error(`Answer kept on this device. ${synced.error}`);
      }
    }
    await saveDraft(guest(), s.id, q.id, "");
    if ($("#answer")) $("#answer").value = "";
    if (app.live?.id === s.id && app.route === "room") await route(true);
  } catch (e) {
    if (slot) {
      slot.className = "info";
      slot.textContent = e.message;
    }
    notify(e.message);
  } finally {
    app.submitPending = false;
    buttons.forEach((b) => (b.disabled = false));
  }
}
async function changeState(action) {
  if (action === 'resume' && !app.devices?.requiredInputsReady()) return;
  if (recording || audioFile) {
    notify("Stop recording and send or discard the audio first.");
    return;
  }
  const s = app.live;
  if (!s) return;
  if (
    action === "finish" &&
    !confirm("End this interview and generate a report from submitted answers?")
  )
    return;
  stopHandsFree();
  stopAmbient();
  await stashDraft();
  if (!app.local) {
    const synced = await syncOutbox();
    if (
      synced?.remaining &&
      (await pendingAnswers(guest())).some((x) => x.sid === s.id)
    )
      throw new Error(
        "Synchronize queued answers before changing the session state.",
      );
  }
  const next = app.local
    ? await localAPI().transition(s.id, action)
    : await api(`/sessions/${encodeURIComponent(s.id)}/${action}`, "POST", {});
  app.live = next;
  if (isFinal(next)) {
    go(
      `report/${app.local ? "device" : "account"}/${encodeURIComponent(s.id)}`,
    );
  } else await route(true);
}
async function audioAction(action, button) {
  const d = getDevices();
  switch (action) {
    case "repeat":
      await d.speak(activeQuestion(app.live)?.text || "", {
        lang: voiceLocale(
          activeQuestion(app.live)?.language ||
            sessionLanguages(app.live?.config)[0],
        ),
      });
      break;
    case "remote-voice":
    case "voice":
      if (d.recognition) {
        d.stopVoice();
        app.voice = false;
        button.textContent =
          action === "remote-voice" ? "Browser dictation" : "Dictate locally";
      } else {
        const allowRemote = action === "remote-voice";
        if (
          allowRemote &&
          !confirm(
            "Allow this browser speech service to process audio for this answer? It may send audio to the browser vendor.",
          )
        )
          return;
        await d.startVoice({
          allowRemote,
          lang: voiceLocale(
            $("#voice-language")?.value ||
              sessionLanguages(app.live?.config)[0],
          ),
        });
        app.voice = true;
        button.textContent = "Stop dictation";
      }
      break;
    case "record":
      if (recording) {
        d.stopRecording();
        break;
      }
      audioFile = null;
      await d.startRecording({
        onComplete: (blob, seconds) => {
          recording = false;
          const spot = $("#audio-review");
          if (!spot) return;
          button.textContent = "Record again";
          audioFile = { blob, id: uid() };
          spot.innerHTML = `${Math.round(seconds)} seconds recorded. Send this audio to ${app.live?.config?.provider === "ollama" ? "the local Faster-Whisper service" : "Groq for cloud transcription"}? <span class="controls">${btn("Send audio", "send-audio", "btn secondary tiny")}${btn("Discard", "discard-audio", "ghost tiny")}</span>`;
        },
      });
      recording = true;
      button.textContent = "Stop recording";
      break;
    case "discard-audio":
      audioFile = null;
      $("#audio-review").textContent = "Audio discarded.";
      break;
    case "send-audio": {
      if (!audioFile) return;
      button.disabled = true;
      try {
        const wav = await prepareTranscription(audioFile.blob);
        const form = new FormData();
        form.append("file", wav, "answer.wav");
        form.append("operation_id", audioFile.id);
        const r = await api(
          `/sessions/${encodeURIComponent(app.live.id)}/transcribe`,
          "POST",
          form,
        );
        if (!r.available || !r.text)
          throw new Error(
            r.reason || "Transcription unavailable. You can type your answer.",
          );
        const el = $("#answer");
        el.value = (el.value + " " + r.text).trim();
        el.dispatchEvent(new Event("input"));
        audioFile = null;
        $("#audio-review").textContent =
          "Transcript added. Edit before submitting.";
      } finally {
        button.disabled = false;
      }
      break;
    }
  }
}
let lastReport = null,
  lastSession = null;
function scoreBars(scores) {
  return Object.entries(scores || {})
    .filter(([, v]) => Number.isFinite(v))
    .map(
      ([k, v]) =>
        `<div class="chartbar"><span>${esc(k.replaceAll("_", " "))}</span><progress class="progress" max="100" value="${Math.min(100, Math.max(0, v))}"></progress><strong>${Math.round(v)}%</strong></div>`,
    )
    .join("");
}
async function reportPage(sid, local, view) {
  if (!local && !app.user) {
    await login(false);
    return;
  }
  const [s, r] = await Promise.all([
    getSession(sid, local),
    local
      ? localAPI().report(sid)
      : api(`/sessions/${encodeURIComponent(sid)}/report`),
  ]);
  if (view !== app.view) return;
  lastReport = r;
  lastSession = { ...s, _local: local };
  const qs = r.questions || [],
    source = r.source || "Practice rubric";
  main.innerHTML =
    heading(
      "Session review",
      titleOf(s),
      `${date(s.created_at)} · ${s.config?.role || "Practice"} · ${s.config?.difficulty || ""}`,
      anchor("New interview", "#setup", "btn", "plus"),
    ) +
    `<section class="panel"><div class="sectionhead"><h2>Interview report</h2>${badge(r.partial ? "Partial report" : "Completed report", r.partial)}</div><div class="grid metrics"><div class="metric"><small>Practice score</small><strong>${r.overall_score == null ? "—" : Math.round(r.overall_score) + "%"}</strong></div><div class="metric"><small>Answered</small><strong>${r.answered ?? qs.filter((q) => q.answer && !q.skipped).length}/${qs.length}</strong></div><div class="metric"><small>Duration</small><strong>${Math.ceil((r.duration_seconds || 0) / 60)} min</strong></div></div><p class="help" style="margin-top:12px"><strong>${esc(source)}.</strong> ${esc(r.score_note || (r.overall_score == null ? "Review your transcript and compare your answers with the question references." : ""))}</p><div class="forms-actions">${local || cloudflareStage ? btn("Download PDF", "pdf", "btn secondary", "download") : `<a class="btn secondary" href="/api/sessions/${encodeURIComponent(sid)}/report.pdf" download>${icon("download")}Download PDF</a>`}${btn("Download transcript", "transcript", "btn secondary", "doc")}${!local && ["groq", "gemini", "ollama", "mock"].includes(s.config?.provider) ? btn("Retry AI feedback", "evaluate", "ghost") : ""}</div></section>
 ${scoreBars(r.skills) || scoreBars(r.dimension_scores) ? `<section class="panel"><h2>Performance breakdown</h2>${scoreBars(r.skills)}${scoreBars(r.dimension_scores)}</section>` : ""}
 <section class="panel"><h2>Question review</h2>${qs.map((q, i) => `<details><summary>${i + 1}. ${esc(q.text)}</summary><div class="pills">${badge(q.status || (q.skipped ? "Skipped" : q.answer ? "Answered" : "Unanswered"))}${q.skill ? badge(q.skill) : ""}${q.score == null ? "" : badge(Math.round(q.score) + "%")}</div><p><strong>Your answer</strong></p><p class="answer-text">${esc(q.answer || "No answer submitted.")}</p>${q.feedback ? `<p><strong>Feedback</strong><br>${esc(q.feedback)}</p>` : ""}${q.expected_answer ? `<p><strong>Reference answer</strong><br>${esc(q.expected_answer)}</p>` : ""}${q.missing_concepts?.length ? `<p><strong>Review topics</strong><br>${esc(q.missing_concepts.join(", "))}</p>` : ""}${q.evidence?.length ? `<p><strong>Evidence</strong><br>${esc(q.evidence.join(" "))}</p>` : ""}</details>`).join("")}</section>
 <section class="panel"><h2>Seven-day practice plan</h2><ol class="list">${(r.seven_day_plan || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol></section>
 <section class="panel"><h2>Monitoring summary</h2><p class="intro">${r.proctoring?.warning_count || 0} countable warnings. Monitoring events are separate from practice scores.</p>${r.reason || r.termination_reason ? `<p><strong>End reason</strong> · ${esc(r.reason || r.termination_reason)}</p>` : ""}<details><summary>Event log (${r.proctoring?.events?.length || 0})</summary>${(r.proctoring?.events || []).map((e) => `<p>${esc(e.kind?.replaceAll("_", " "))} · ${e.counted ? "Counted" : "Advisory"}</p>`).join("") || "<p>No events recorded.</p>"}</details></section>`;
}
async function historyPage(view, analytics = false) {
  const rows = await loadHistory();
  if (view !== app.view) return;
  app.history = rows;
  const completed = rows.filter(isFinal);
  main.innerHTML =
    heading(
      "Workspace",
      analytics ? "Performance" : "Interview history",
      analytics
        ? "Review your practice volume and session results."
        : "Resume active sessions or revisit completed interviews.",
      anchor("New interview", "#setup", "btn", "plus"),
    ) +
    `${app.authenticatedError ? `<div class="info">Account history unavailable. ${esc(app.authenticatedError)}</div>` : ""}
 ${analytics ? `<div class="grid metrics"><div class="metric"><small>Total sessions</small><strong>${rows.length}</strong></div><div class="metric"><small>Finished sessions</small><strong>${completed.length}</strong></div><div class="metric"><small>Active sessions</small><strong>${rows.length - completed.length}</strong></div></div><section class="panel section"><h2>Recent practice scores</h2><div id="score-history" aria-live="polite">Loading results…</div></section>` : `<section class="panel"><div class="sectionhead"><h2>Sessions</h2><label class="field"><span class="visually-hidden">Filter sessions</span><select id="filter">${values(["All sessions", "Active", "Finished"])}</select></label></div><div id="session-list">${historyRows(rows)}</div></section>`}
 ${analytics ? `<section class="panel"><h2>Completed practice</h2>${historyRows(completed.slice(0, 8))}</section>` : ""}`;
  if (analytics) {
    const recent = completed.slice(0, 10).reverse();
    const reps = await Promise.allSettled(
      recent.map((s) =>
        s._local
          ? localAPI().report(s.id)
          : api(`/sessions/${encodeURIComponent(s.id)}/report`),
      ),
    );
    if (view !== app.view) return;
    $("#score-history").innerHTML =
      reps
        .map((r, i) =>
          r.status === "fulfilled" && Number.isFinite(r.value.overall_score)
            ? `<div class="chartbar"><a href="${routeToSession(recent[i])}">${esc(titleOf(recent[i]))}</a><progress class="progress" max="100" value="${r.value.overall_score}"></progress><strong>${Math.round(r.value.overall_score)}%</strong></div>`
            : "",
        )
        .join("") ||
      '<p class="intro">Scores appear after a scored interview. Device-only sessions use self-review.</p>';
  } else {
    $("#filter").onchange = (e) => {
      $("#session-list").innerHTML = historyRows(
        rows.filter(
          (s) =>
            e.target.value === "All sessions" ||
            (e.target.value === "Active" ? !isFinal(s) : isFinal(s)),
        ),
      );
    };
  }
}
async function resumes(view) {
  if (!app.user) {
    main.innerHTML =
      heading(
        "Library",
        "Resume manager",
        "Sign in to upload a resume and review the extracted skills.",
      ) +
      `<section class="panel stack"><h2>Save a resume</h2><p class="muted">For device-only practice, enter your skills directly in interview setup.</p><div class="actions">${anchor("Sign in", "#login", "btn")}${anchor("Practise with skills", "#setup/auto", "btn secondary")}</div></section>`;
    return;
  }
  const rows = await api("/resumes");
  if (view !== app.view) return;
  main.innerHTML =
    heading(
      "Library",
      "Resume manager",
      "Upload a resume, review extracted skills and choose what to use in practice.",
    ) +
    `<section class="panel"><form id="upload" class="stack"><h2>Add a resume</h2>${field("PDF, DOCX or text file", '<input class="file" type="file" name="file" accept=".pdf,.docx,.txt" required>')}<div class="form-status" role="alert"></div><div><button class="btn">Upload and extract</button></div></form><details><summary>Enter resume text manually</summary><form id="text-resume" class="stack">${field("Resume text", '<textarea maxlength="30000" name="text" required></textarea>')}<div class="form-status" role="alert"></div><div><button class="btn secondary">Extract from text</button></div></form></details></section>
 <section class="panel"><h2>Saved resumes</h2>${rows.map((r, i) => `<details><summary>${esc(r.filename)}</summary><form data-resume="${i}" class="stack">${field("Confirmed skills", `<input name="skills" maxlength="1500" value="${esc((r.skills || []).join(", "))}">`)}${field("Summary", `<textarea name="summary" maxlength="1500">${esc(r.summary || "")}</textarea>`)}<div class="form-status" role="alert"></div><div class="actions"><button class="btn secondary">Save changes</button><button type="button" class="ghost" data-remove-resume="${i}">Delete</button></div></form></details>`).join("") || '<p class="intro">No resumes uploaded yet.</p>'}</section>`;
  $("#upload").onsubmit = (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    void formTask(f, async () => {
      await api("/resumes", "POST", new FormData(f));
      notify("Resume extracted. Review the skills below.");
      await route();
    });
  };
  $("#text-resume").onsubmit = (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    void formTask(f, async () => {
      const fd = new FormData();
      fd.append(
        "file",
        new Blob([f.elements.text.value], { type: "text/plain" }),
        "manual-resume.txt",
      );
      await api("/resumes", "POST", fd);
      await route();
    });
  };
  main.querySelectorAll("[data-resume]").forEach((f) => {
    f.onsubmit = (e) => {
      e.preventDefault();
      void formTask(f, async () => {
        await api(
          `/resumes/${encodeURIComponent(rows[Number(f.dataset.resume)].id)}`,
          "PATCH",
          {
            skills: f.elements.skills.value
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            summary: f.elements.summary.value,
          },
        );
        notify("Resume profile saved.");
        await route();
      });
    };
  });
  main.querySelectorAll("[data-remove-resume]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (confirm("Delete this saved resume?")) {
          try {
            await api(
              `/resumes/${encodeURIComponent(rows[Number(b.dataset.removeResume)].id)}`,
              "DELETE",
            );
            await route();
          } catch (e) {
            notify(e.message);
          }
        }
      }),
  );
}
function privacy(which) {
  if (demo) {
    const policy = which === "privacy";
    main.innerHTML =
      heading(
        policy ? "Preferences" : "Interview studio",
        policy ? "Privacy and consent" : "How it works",
      ) +
      `<section class="panel privacy"><h2>${policy ? "Device-only practice" : "Your browser is the practice room"}</h2><p class="intro">Choose custom, role-based or hybrid questions, practise by typing or local dictation, then export a self-review report. The built-in question bank works without an AI account.</p><h3>Local data</h3><p>Questions, answers and reports stay in this browser. Export them before clearing site data. After the first successful online load, the workspace can reopen offline.</p><h3>Camera and microphone</h3><p>Camera previews and optional face tracking run in your browser. Enable the camera, then calibrate your neutral head pose if you want advisory observations. Strict practice ends at five countable warnings. Enabled browser and camera checks can produce warnings. Acoustic observations remain advisory. Both devices must be live before starting. Losing either input pauses the interview. Camera frames and ambient sound stay on your device. Browser speech service, when explicitly selected, may send microphone audio to the browser vendor.</p><h3>Full application</h3><p>The self-hosted application adds private accounts, saved resume profiles and configurable AI providers.</p><div class="forms-actions">${anchor("Start practising", "#setup", "btn")}${localSetupLink()}</div></section>`;
    return;
  }
  if (which === "guide" || which === "features") {
    main.innerHTML =
      heading(
        "Interview studio",
        which === "features" ? "Practice features" : "How it works",
      ) +
      `<section class="panel privacy"><h2>One practice session, start to finish</h2><ol class="list steps"><li><strong>Choose your prompts.</strong> Bring a question bank, use your role and skills, or combine both in a hybrid interview.</li><li><strong>Pick a practice engine.</strong> Use this device offline or sign in to save sessions with the configured server.</li><li><strong>Check devices.</strong> Test voice and webcam tools if you want them, then practise with a timer.</li><li><strong>Review your answers.</strong> Open your transcript, inspect question-level feedback and download your report.</li></ol><div class="actions">${anchor("Set up an interview", "#setup", "btn")}${anchor("Read privacy information", "#privacy", "ghost")}</div></section>`;
    return;
  }
  main.innerHTML =
    heading(
      "Preferences",
      "Privacy and consent",
      "Control how your practice data is stored and processed.",
    ) +
    `<section class="panel privacy"><h2>Your practice data</h2><h3>Device-only practice</h3><p>Guest sessions and drafts are stored in this browser. Device-only practice uses a built-in question bank and self-review. Clearing browser data removes them.</p><h3>Account practice</h3><p>Submitted answers, confirmed resume profiles, reports and consent choices are stored on the application server under your account. Draft answers use browser storage and expire after seven days. Pending submissions remain available for recovery.</p><h3>AI and audio</h3><p>Cloud mode requires consent during setup. Read the configured provider details before sending personal or employer information. Audio recording has a separate review and send step. Local dictation depends on browser support.</p><h3>Camera and warnings</h3><p>Webcam frames and face landmarks stay on your device. Monitoring records event categories and timestamps. In strict practice, five countable browser warnings end the session. In new monitored sessions, sustained camera observations can produce practice warnings. Sound observations remain advisory. Browser monitoring cannot establish cheating.</p><h3>Manage your data</h3><p>Use Settings to export your account or local data and remove it. On shared computers, sign out when finished. Hands-free browser speech may send microphone audio to the browser vendor when you explicitly enable that service.</p><div class="forms-actions">${anchor("Open settings", "#settings", "btn secondary")}</div></section>`;
}
function saveFile(data, filename) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function settings(view) {
  if (demo) {
    main.innerHTML =
      heading(
        "Preferences",
        "Settings",
        "Manage practice data stored in this browser.",
      ) +
      `<section class="panel stack"><h2>Device storage</h2><p class="muted">Your sessions, answers and drafts stay on this device until you remove them or clear site data.</p><div class="controls">${btn("Export device sessions", "export-device", "btn secondary", "download")}${btn("Delete local data", "clear-device", "btn red")}</div></section><section class="panel"><h2>Run the full application</h2><p class="intro">Set up accounts, optional AI engines and resume processing on your own computer.</p>${localSetupLink()}</section>`;
    return;
  }
  const user = app.user;
  let usage = null;
  let pending = [];
  if (user) {
    [usage, pending] = await Promise.all([
      api("/usage").catch(() => null),
      pendingAnswers(user.id),
    ]);
  }
  if (view !== app.view) return;
  main.innerHTML =
    heading(
      "Preferences",
      "Settings",
      "Manage your profile, provider usage and saved data.",
    ) +
    `<section class="panel stack"><h2>Account</h2>${user ? `<form class="stack" id="profile">${field("Display name", `<input name="name" value="${esc(user.name)}" maxlength="100" required>`)}<small>Signed in as ${esc(user.login || user.username || user.email)}.</small><div class="form-status" role="alert"></div><div class="actions"><button class="btn secondary">Save profile</button>${btn("Sign out", "logout", "ghost")}</div></form><details><summary>Change local password</summary><form id="passwordform" class="stack">${field("Current password", '<input type="password" name="current_password" autocomplete="current-password" required>')}${field("New password", '<input type="password" name="new_password" minlength="10" maxlength="256" autocomplete="new-password" required>')}<div class="form-status" role="alert"></div><div><button class="btn secondary">Change password</button></div></form></details>` : `<p class="muted">Guest sessions stay on this device.</p><div>${anchor("Sign in", "#login", "btn secondary")}</div>`}</section>
 ${
   user
     && !cloudflareStage ? `<section class="panel"><h2>Provider usage</h2>${
         usage
           ? `<p class="intro">Last ${usage.window_hours || 24} hours · ${usage.active_reservations || 0} active reservations</p><div class="pills">${Object.entries(
               usage.providers || {},
             )
               .map(([k, v]) => badge(`${k} · ${v ? "configured" : "off"}`, !v))
               .join(
                 "",
               )}</div>${(usage.usage || []).map((u) => `<div class="historyrow"><strong>${esc(u.provider)} · ${esc(u.model)}</strong><small>${Number(u.requests) || 0} requests</small><small>${Number(u.input_tokens || 0) + Number(u.output_tokens || 0)} measured tokens</small></div>`).join("") || '<p class="help">No recorded provider calls in this window.</p>'}`
           : '<p class="info">Usage is temporarily unavailable.</p>'
       }</section>`
     : ""
 }
 <section class="panel stack"><h2>Saved data</h2>${user ? `<p class="muted">${pending.length} answer submission(s) waiting to sync.</p><div class="controls">${btn("Sync queued answers", "sync", "btn secondary")}${pending.length ? btn("Export queued answers", "export-queue", "btn secondary") : ""}${anchor("Export account data", "/api/account/export", "btn secondary", "download")}</div>` : ""}<div class="controls">${btn("Export device sessions", "export-device", "btn secondary", "download")}${btn("Delete local data", "clear-device", "btn red")}${user ? btn("Delete account", "delete-account", "btn red") : ""}</div></section>`;
  const passwords = $("#passwordform");
  if (passwords)
    passwords.onsubmit = (e) => {
      e.preventDefault();
      void formTask(passwords, async () => {
        await api(
          "/account/password",
          "PATCH",
          Object.fromEntries(new FormData(passwords)),
        );
        passwords.reset();
        notify("Password changed.");
        await route();
      });
    };
  const form = $("#profile");
  if (form)
    form.onsubmit = (e) => {
      e.preventDefault();
      void formTask(form, async () => {
        app.user = (
          await api("/account", "PATCH", { name: form.elements.name.value })
        ).user;
        notify("Profile updated.");
        await route();
      });
    };
}
async function route(keepDevices = false) {
  const raw = location.hash.slice(1).split("/"),
    page = raw[0] || "dashboard",
    view = ++app.view,
    old = app.route;
  if (old === "room" && page !== "room") {
    stopHandsFree();
    stopAmbient();
    await stashDraft().catch(() => {});
    stopRoom();
  } else if (old === "devices" && page !== "room" && page !== "devices")
    resetDevices();
  if (old === "room" && page === "room" && keepDevices !== true) {
    stopHandsFree();
    stopAmbient();
    await stashDraft().catch(() => {});
    app.devices?.stopMonitoring();
  }
  app.route = page;
  nav(page);
  main.setAttribute("aria-busy", "true");
  if (keepDevices !== true) {
    main.innerHTML = '<div class="info" role="status">Opening workspace…</div>';
    window.scrollTo(0, 0);
  }
  try {
    if (
      demo &&
      (["login", "register", "resumes"].includes(page) ||
        (["room", "report"].includes(page) && raw[1] !== "device"))
    ) {
      main.innerHTML =
        heading(
          "Device-only demo",
          "Available in the full application",
          "Run InterviewOS locally for accounts, saved resume profiles and AI integrations.",
        ) +
        localSetupLink() +
        anchor("Practice on this device", "#setup", "btn");
      return;
    }
    switch (page) {
      case "dashboard":
      case "landing":
        await dashboard(view);
        break;
      case "login":
      case "register":
        await login(page === "register");
        break;
      case "setup":
        await setup(raw[1], view);
        break;
      case "devices":
        deviceView();
        break;
      case "room":
      case "report": {
        if (!["device", "account"].includes(raw[1]) || !raw[2])
          throw new Error("Missing session. Open it from interview history.");
        const sid = decodeURIComponent(raw[2]);
        if (page === "room") await room(sid, raw[1] === "device", view);
        else await reportPage(sid, raw[1] === "device", view);
        break;
      }
      case "history":
      case "analytics":
        await historyPage(view, page === "analytics");
        break;
      case "resumes":
        await resumes(view);
        break;
      case "settings":
        await settings(view);
        break;
      case "privacy":
      case "guide":
      case "features":
        privacy(page);
        break;
      default:
        main.innerHTML =
          heading("Workspace", "Page not found") +
          anchor("Back to dashboard", "#dashboard");
    }
  } catch (e) {
    if (view === app.view) {
      main.innerHTML =
        heading("Workspace", "This view could not open", e.message) +
        `<div class="actions">${btn("Try again", "retry", "btn secondary")}${anchor("Dashboard", "#dashboard", "ghost")}${e.status === 401 ? anchor("Sign in", "#login", "btn") : ""}</div>`;
    }
  } finally {
    if (view === app.view) {
      main.removeAttribute("aria-busy");
      document.title = `${$("h1", main)?.textContent || "Workspace"} · InterviewOS AI`;
      if (keepDevices !== true) main.focus({ preventScroll: true });
    }
  }
}
main.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-action]");
  if (!b || b.disabled) return;
  const action = b.dataset.action;
  if (app.route === 'room' && (reconnectRequired || !app.devices?.requiredInputsReady()) && !['end','retry','camera'].includes(action)) return;
  try {
    if (
      ["camera", "calibrate", "testmic", "speaker", "fullscreen"].includes(
        action,
      )
    ) {
      await deviceAction(action, b);
      return;
    }
    if (
      [
        "repeat",
        "voice",
        "remote-voice",
        "record",
        "send-audio",
        "discard-audio",
      ].includes(action)
    ) {
      if (voiceRun.active) stopHandsFree("Switched to manual controls.");
      await audioAction(action, b);
      return;
    }
    switch (action) {
      case "handsfree":
        await toggleHandsFree();
        break;
      case "ambient":
        await toggleAmbient();
        break;
      case "begin":
        await begin(b);
        break;
      case "retry-answer": {
        b.disabled = true;
        const r = await syncOutbox();
        if (
          (await pendingAnswers(guest())).some(
            (x) =>
              x.sid === app.live?.id &&
              x.payload.question_id === app.live?.current_question_id,
          )
        )
          throw new Error(r?.error || "Answer still waiting to sync.");
        await route(true);
        break;
      }
      case "submit":
      case "skip":
        if (voiceRun.active) stopHandsFree("Switched to manual submission.");
        await sendAnswer(action === "skip");
        break;
      case "pause":
      case "resume":
      case "end":
        b.disabled = true;
        await changeState(action === "end" ? "finish" : action);
        break;
      case "pdf":
        await downloadReport(lastReport, lastSession);
        break;
      case "transcript":
        await downloadTranscript(lastReport, lastSession);
        break;
      case "evaluate":
        b.disabled = true;
        {
          const r = await api(
            `/sessions/${encodeURIComponent(lastSession.id)}/evaluate`,
            "POST",
            { operation_id: uid() },
          );
          notify(r.evaluation_notice || "Feedback updated.");
          await route();
        }
        break;
      case "retry":
        await route();
        break;
      case "logout":
        await api("/auth/logout", "POST", {});
        clearCheckpoint(guest());
        app.user = null;
        deviceProfile(null);
        app.config = null;
        app.live = null;
        app.queue = 0;
        go("dashboard");
        break;
      case "sync": {
        const r = await syncOutbox();
        notify(r?.error || `${r?.synced || 0} submissions synchronized.`);
        await route();
        break;
      }
      case "export-device":
        saveFile(await localAPI().list(), "interviewos-device-sessions.json");
        break;
      case "export-queue":
        saveFile(
          await pendingAnswers(guest()),
          "interviewos-queued-answers.json",
        );
        break;
      case "clear-device":
        if (
          confirm(
            "Delete all device-only sessions, drafts and unsynchronized submissions for this profile? Export anything you want to keep first.",
          )
        ) {
          await clearLocalData(guest());
          clearCheckpoint(guest());
          notify("Local data deleted.");
          await route();
        }
        break;
      case "delete-account":
        if (
          confirm(
            "Permanently delete this account, its interviews, resumes, reports and device data? Export anything you need first.",
          )
        ) {
          const id = guest();
          await api("/account", "DELETE");
          await clearLocalData(id);
          clearCheckpoint(id);
          app.user = null;
          deviceProfile(null);
          app.config = null;
          app.live = null;
          go("dashboard");
        }
        break;
    }
  } catch (err) {
    notify(err.message);
  } finally {
    if (b.isConnected) b.disabled = false;
  }
});
$("#menu").onclick = () => {
  const open = $(".rail").classList.toggle("open");
  $("#menu").setAttribute("aria-expanded", String(open));
};
window.addEventListener("hashchange", () => void route());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && voiceRun.active)
    stopHandsFree(
      "Hands-free stopped because the page is hidden. Your draft has been kept.",
    );
});
window.addEventListener("pagehide", () => {
  void stashDraft().catch(() => {});
  resetDevices();
});
window.addEventListener("online", async () => {
  try {
    const r = await syncOutbox();
    if (r?.synced) {
      notify(`${r.synced} queued answer(s) synchronized.`);
      if (app.route === "room") await route(true);
    }
    nav(app.route);
  } catch {
    notify(
      "Connection restored. Queued answers will retry when the server is available.",
    );
  }
});
window.addEventListener("offline", () => {
  nav(app.route);
  notify("Network offline. Drafts stay on this device.");
});
async function start() {
  try {
    if (!demo) app.user = (await api("/auth/me")).user;
    if (app.user) {
      deviceProfile(app.user.id);
      app.providerOnline = true;
    }
  } catch (e) {
    if (e.status === 401) deviceProfile(null);
  }
  if (app.user) void syncOutbox().catch(() => {});
  void registerOffline()
    .then((ready) => {
      if (!ready && demo)
        notify(
          "Offline reopening requires service worker support in this browser.",
        );
    })
    .catch(() => {
      if (demo)
        notify(
          "Offline reopening is unavailable. You can still practise in this tab.",
        );
    });
  await route();
}
void start();
