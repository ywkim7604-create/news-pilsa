"use strict";
// 뉴스필사: 하루 두 번 받아 둔 주요 기사(AI·경제·정치)를 문단 단위로 따라 쓴다.
// 성경필사(같은 주소 아래 /bible-pilsa/)와 같은 기기에서는 사용자(가족)·연결 키를 함께 쓴다.

// ── 사용자(가족) — 성경필사와 같은 저장 이름을 그대로 읽는다 ─────
const PROFILES = JSON.parse(localStorage.getItem("pilsa.profiles") || "[]");
const saveProfiles = () => localStorage.setItem("pilsa.profiles", JSON.stringify(PROFILES));
const b64u = { enc: (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  dec: (t) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))) };
if (location.hash.startsWith("#join=")) {        // 가족 초대 링크 (성경필사와 같은 형식)
  try {
    const j = b64u.dec(location.hash.slice(6));
    if (j.n) {
      if (!PROFILES.includes(j.n)) PROFILES.push(j.n); saveProfiles(); localStorage.setItem("pilsa.profile", j.n);
      if (!localStorage.getItem("pilsa.v1") && !localStorage.getItem("news.v1")) localStorage.setItem("pilsa.guest", "1");
    }
    if (j.k) { const sy = JSON.parse(localStorage.getItem("pilsa.sync") || "{}"); if (sy.token !== j.k) localStorage.setItem("pilsa.sync", JSON.stringify({ token: j.k, gist: j.g || "" })); }
    sessionStorage.setItem("pilsa.joined", j.n || "1");
  } catch {}
  history.replaceState(null, "", location.pathname + location.search);
}
const GUEST = localStorage.getItem("pilsa.guest") === "1" && PROFILES.length > 0;
const ME = localStorage.getItem("pilsa.profile") || (GUEST ? PROFILES[0] : "");
const pid = (n) => { let h = 5381; for (const ch of n) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(16); };
const WHO = ME || localStorage.getItem("pilsa.mainName") || "";

// ── 저장 ─────────────────────────────────────────────
const KEY = ME ? `news.v1:${pid(ME)}` : "news.v1";
const SIZES = [15, 16, 17, 18, 20, 22, 24];
const S = Object.assign(
  { done: {}, meta: {}, days: {}, other: {}, last: null, opt: { spaces: true, punct: false }, fs: 2 },
  JSON.parse(localStorage.getItem(KEY) || "{}")
);
if (S.work === undefined) S.work = innerWidth >= 900;
if (!S.dev) S.dev = Math.random().toString(36).slice(2, 10);
const save = () => { localStorage.setItem(KEY, JSON.stringify(S)); schedulePush(); };
const dayN = (d) => (S.days[d] || 0) + Object.values(S.other || {}).reduce((a, o) => a + (o[d] || 0), 0);

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const doneSet = (a) => new Set(S.done[a] || []);
const doneCount = (a) => (S.done[a] || []).length;
const allDone = () => Object.values(S.done).reduce((a, x) => a + x.length, 0);
const articlesTouched = () => Object.keys(S.done).filter((k) => S.done[k].length).length;
const articlesFinished = () => Object.entries(S.meta).filter(([k, m]) => doneCount(k) >= m.n).length;

function markDone(a, n) {
  const arr = S.done[a] || (S.done[a] = []);
  if (!arr.includes(n)) { arr.push(n); arr.sort((x, y) => x - y); }
  S.days[today()] = (S.days[today()] || 0) + 1;
  save();
}
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2300);
}

// ── 잠긴 기사 풀기 ──────────────────────────────────
const KEYSTORE = "news.key";
let aesKey = null;
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function useRaw(raw) { aesKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]); }
async function decrypt(buf) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12) }, aesKey, buf.subarray(12)));
}
const openJSON = async (buf) => JSON.parse(new TextDecoder().decode(await decrypt(buf)));
async function unlock(pw) {
  const info = await (await fetch("enc/key.json", { cache: "no-cache" })).json();
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const raw = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(info.salt), iterations: info.iter }, base, 256));
  await useRaw(raw);
  await decrypt(unb64(info.check));
  localStorage.setItem(KEYSTORE, b64(raw));
}
async function fetchSealed(path, fresh) {
  const r = await fetch(path, fresh ? { cache: "no-cache" } : {});
  if (!r.ok) throw new Error(r.status);
  try { return await openJSON(new Uint8Array(await r.arrayBuffer())); }
  catch (e) { if (e.name === "OperationError") { localStorage.removeItem(KEYSTORE); showLock("비밀번호를 다시 입력해 주세요"); } throw e; }
}
let INDEX = null, indexAt = 0;
async function loadIndex(force) {
  if (!INDEX || force || Date.now() - indexAt > 5 * 60 * 1000) { INDEX = await fetchSealed("enc/index.bin", true); indexAt = Date.now(); }
  return INDEX;
}
const eds = new Map();
async function loadEdition(id) {
  if (!eds.has(id)) eds.set(id, fetchSealed(`enc/e-${id}.bin`).catch((e) => { eds.delete(id); throw e; }));
  return eds.get(id);
}
function showLock(msg = "") { $("#lock").hidden = false; $("#lockMsg").textContent = msg; setTimeout(() => $("#pw").focus(), 50); }
$("#lockForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#lockMsg").textContent = "여는 중…";
  try { await unlock($("#pw").value.trim()); $("#lock").hidden = true; $("#pw").value = ""; route(); }
  catch (err) {
    $("#lockMsg").textContent = err.name === "OperationError" ? "비밀번호가 맞지 않아요"
      : !window.crypto?.subtle ? "이 브라우저에서는 열 수 없어요" : "열지 못했어요. 인터넷 연결을 확인해 주세요";
  }
});

// ── 이름·날짜 ────────────────────────────────────────
const W = () => !!S.work;
const T = (normal, work) => (W() ? work : normal);
const CATS = [["editorial", "사설"], ["ai", "AI"], ["economy", "경제"], ["politics", "정치"]];
const catName = (k) => T(Object.fromEntries(CATS)[k] || k, { editorial: "주요 논평", ai: "AI 동향", economy: "경제 동향", politics: "정책 동향" }[k] || k);
function edLabel(id) {          // 2026-12-24-16 → 12/24(수) 오후 4시
  const [y, m, d, h] = id.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${m}/${d}(${"일월화수목금토"[dt.getDay()]}) ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시`;
}
const ago = (s) => {             // "2026-12-24 15:34:17" → 2시간 전
  const t = new Date(s.replace(" ", "T") + "+09:00"), m = Math.round((Date.now() - t) / 60000);
  return m < 60 ? `${Math.max(1, m)}분 전` : m < 60 * 24 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`;
};
function streak() {
  let n = 0, d = new Date();
  if (!dayN(today(d))) d.setDate(d.getDate() - 1);
  while (dayN(today(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// ── 대시보드 부품 (회사 모드) ─────────────────────────
function trend(n = 14) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); out.push([d, dayN(today(d))]); }
  const max = Math.max(5, ...out.map((x) => x[1]));
  return `<div class="wd-card wd-trend"><div class="wd-h">일별 처리량 <small>최근 ${n}일</small></div><div class="wd-bars">${out.map(([d, v]) =>
    `<i style="height:${Math.max(3, (v / max) * 100)}%" title="${v}건"${v ? "" : ' class="z"'}><em>${d.getMonth() + 1}/${d.getDate()}</em></i>`).join("")}</div></div>`;
}
function kpis(items) {
  return `<div class="wd-kpis">${items.map(([label, val, sub]) =>
    `<div class="wd-card"><span>${label}</span><b>${val}</b><em>${sub}</em></div>`).join("")}</div>`;
}
function workTop() {
  const a = R && R.art, d = a ? doneCount(a.id) : 0;
  return kpis([
    ["금일 처리", `${dayN(today())}건`, `연속 ${streak()}일 가동`],
    ["문서 진행", a ? `${d} / ${a.paras.length}` : "-", a ? `${esc(a.press)} · ${catName(R.cat)}` : ""],
    ["검토 문서", `${articlesTouched()}건`, `완료 ${articlesFinished()}건`],
    ["누적 처리", `${allDone().toLocaleString()}건`, "문단 기준"],
  ]) + trend();
}
function sideActive() {
  const h = location.hash;
  document.querySelectorAll("#side [data-nav]").forEach((a) => a.classList.toggle("on",
    a.dataset.nav === (h.startsWith("#/a/") ? "queue" : h.startsWith("#/h") ? "docs" : "home")));
}
function applyMode() {
  document.body.classList.toggle("work", W());
  $("#favicon").href = W() ? "work-icon.svg" : "icon-192.png";
  $("#lockTitle").textContent = T("뉴스필사", "Workspace");
  $("#lockSub").textContent = T("비밀번호를 입력해 주세요", "접속 코드를 입력하세요");
  $("#lockBtn").textContent = T("열기", "로그인");
}
function setBar(title, backHash) {
  $("#title").textContent = title;
  document.title = W() ? "업무 현황 - Workspace" : title === "뉴스필사" ? title : `${title} · 뉴스필사`;
  const back = $("#back");
  back.hidden = !backHash;
  back.onclick = () => (location.hash = backHash);
}
function applyFont() { document.documentElement.style.setProperty("--fs", SIZES[S.fs] + "px"); }
$("#fontDown").onclick = () => { S.fs = Math.max(0, S.fs - 1); applyFont(); save(); };
$("#fontUp").onclick = () => { S.fs = Math.min(SIZES.length - 1, S.fs + 1); applyFont(); save(); };

// ── 홈: 판 고르기 + 분야별 기사 ──────────────────────
function card(e, cat, a) {
  const d = doneCount(a.id), pct = (d / a.n) * 100;
  return `<button class="art ${d >= a.n ? "done" : d ? "doing" : ""}" data-e="${e}" data-a="${a.id}" data-c="${cat}">
    <b>${esc(a.title)}</b>
    <span>${esc(a.press)} · ${cat === "editorial" ? `${+e.slice(5, 7)}/${+e.slice(8, 10)}${T("자 지면", " 게재")}` : a.time ? ago(a.time) : ""}${a.cluster > 1 ? ` · ${T("보도", "관련")} ${a.cluster}${T("곳", "건")}` : ""} · ${a.n}${T("문단", "항목")}</span>
    ${d ? `<div class="meter"><i style="width:${pct}%"></i></div>` : ""}</button>`;
}
async function home(edId) {
  setBar(T("뉴스필사", "업무 현황 대시보드"));
  view.innerHTML = `<p class="hint">기사 목록을 불러오는 중…</p>`;
  let idx;
  try { idx = await loadIndex(); } catch (e) { view.innerHTML = `<p class="hint">불러오지 못했어요 (${esc(e.message)})</p>`; return; }
  if (!(location.hash || "#").match(/^#\/?(e\/.*)?$/)) return;
  const ed = idx.editions.find((x) => x.id === edId) || idx.editions[0];
  if (!ed) { view.innerHTML = `<p class="hint">아직 받은 기사가 없어요.</p>`; return; }
  const latest = ed.id === idx.editions[0].id;
  const recent = Object.entries(S.meta).sort((a, b) => (b[1].t || 0) - (a[1].t || 0)).slice(0, 5);
  view.innerHTML = `
    <section class="hero">
      <div class="sub">${T("오늘의 뉴스 필사", "금일 처리 현황")}${WHO && (ME || PROFILES.length) ? ` · ${esc(WHO)}` : ""}</div>
      <div class="stats">
        <div class="stat"><b>${dayN(today())}</b><span>${T("오늘 쓴 문단", "금일 처리")}</span></div>
        <div class="stat"><b>${streak()}</b><span>${T("연속 일수", "연속 가동일")}</span></div>
        <div class="stat"><b>${articlesFinished()}</b><span>${T("다 쓴 기사", "완료 문서")}</span></div>
      </div>
      <div class="edbar">
        <select id="edSel">${idx.editions.map((x) => `<option value="${x.id}"${x.id === ed.id ? " selected" : ""}>${edLabel(x.id)}${x === idx.editions[0] ? T(" · 최신", " · 최신") : ""}</option>`).join("")}</select>
        <small>${latest ? T("매일 아침·오후에 새 기사가 와요", "매일 오전·오후 갱신") : T("지난 기사", "이전 자료")}</small>
      </div>
    </section>
    ${W() ? trend(14) : ""}
    ${CATS.map(([k]) => [k, srcEd(idx, ed, k)]).filter(([, src]) => src).map(([k, src]) => `
      <h2 class="sec">${catName(k)}<small>${src.cats[k].items.length}${T("개", "건")}</small></h2>
      <div class="arts">${src.cats[k].items.map((a) => card(src.id, k, a)).join("")}</div>`).join("")}
    ${recent.length ? `<h2 class="sec">${T("최근 쓴 기사", "최근 작업 문서")}<small><a href="#/h">${T("전체 기록", "전체 보기")} ›</a></small></h2>
      <div class="arts">${recent.map(([id, m]) => card(m.e, m.cat, { id, title: m.title, press: m.press, time: m.time, n: m.n, cluster: 0 })).join("")}</div>` : ""}`;
  $("#edSel").onchange = (e) => (location.hash = `#/e/${e.target.value}`);
  bindCards();
}
// 오후 판에는 사설이 없으니 같은 날 아침 판의 사설을 보여 준다
function srcEd(idx, ed, k) {
  if (ed.cats[k]?.items.length) return ed;
  if (k !== "editorial") return null;
  return idx.editions.find((x) => x.id < ed.id && x.id.slice(0, 10) === ed.id.slice(0, 10) && x.cats[k]?.items.length) || null;
}
function bindCards() {
  view.querySelectorAll(".art").forEach((el) => (el.onclick = () => (location.hash = `#/a/${el.dataset.e}/${el.dataset.a}`)));
}
function history_() {
  setBar(T("내 필사 기록", "작업 이력"), "#/");
  const list = Object.entries(S.meta).sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
  view.innerHTML = list.length ? `<div class="arts">${list.map(([id, m]) => card(m.e, m.cat, { id, title: m.title, press: m.press, time: m.time, n: m.n, cluster: 0 })).join("")}</div>
    <p class="hint">기사 본문은 최근 2주 치만 보관돼요. 그보다 오래된 기사는 제목과 기록만 남아요.</p>`
    : `<p class="hint">아직 쓴 기사가 없어요.</p>`;
  bindCards();
}

// ── 비교 (성경필사와 같은 방식) ───────────────────────
const PUNCT = /[.,?!·:;'"“”‘’()\[\]…~\-—<>《》〈〉「」『』%]/;
// 아이폰 자판에 없는 기호는 칠 수 있는 기호로 바꿔 보여 주고, 입력도 같은 식으로 맞춘다
const EASY = [[/…/g, "..."], [/[‘’‚′ʼ`´]/g, "'"], [/[“”„″〃]/g, '"'], [/[‐‑‒–—―─]/g, "-"], [/[∼～〜]/g, "~"],
  [/[ㆍ‧・•∙⋅]/g, "·"], [/[\u00a0\u2002-\u200a\u3000]/g, " "], [/[\u200b-\u200d\ufeff]/g, ""],
  [/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)]];
const easy = (s) => EASY.reduce((t, [re, to]) => t.replace(re, to), s);
// 화면에도 기호를 빼고 보여 준다 (숫자 속 소수점·자릿점만 정리해 남김)
// 한자: 괄호 속 풀이 한자(通美封南)는 지우고, 자주 쓰는 한 글자 약칭(與·美·北…)은 한글로 바꾼다. 남는 한자는 치지 않아도 됨
const HANJA = /[\u3400-\u9fff\uf900-\ufaff]/;
const HJ = { 與: "여", 野: "야", 北: "북", 南: "남", 美: "미", 中: "중", 日: "일", 韓: "한", 英: "영", 獨: "독", 佛: "불", 露: "러", 印: "인",
  靑: "청", 青: "청", 檢: "검", 警: "경", 軍: "군", 尹: "윤", 李: "이", 文: "문", 朴: "박", 金: "김", 崔: "최", 鄭: "정", 前: "전", 現: "현", 故: "고",
  對: "대", 新: "신", 舊: "구", 黨: "당", 親: "친", 反: "반", 非: "비", 大: "대", 小: "소", 高: "고", 低: "저", 上: "상", 下: "하", 外: "외", 內: "내",
  株: "주", 銀: "은", 證: "증", 稅: "세", 法: "법", 院: "원", 官: "관", 民: "민", 國: "국", 社: "사", 長: "장", 全: "전", 半: "반", 第: "제" };
const dehanja = (t) => t.replace(/\(\s*[\u3400-\u9fff\uf900-\ufaff][\u3400-\u9fff\uf900-\ufaff·,\s]*\)/g, "")
  .replace(/[\u3400-\u9fff\uf900-\ufaff]/g, (c) => HJ[c] || c);
const plain = (t) => easy(dehanja(t)).replace(/(\d),(?=\d{3})/g, "$1").replace(/%/g, "퍼센트")
  .replace(/([^\s"'])["']+(?=[가-힣])/g, "$1").replace(/[)\]」』》〉>]+/g, "")
  .replace(/(\d)\.(?=\d)/g, "$1\u0000").replace(/[^\p{L}\p{N}\s\u0000]+/gu, " ").replace(/\u0000/g, ".")
  .replace(/\s+/g, " ").trim();
const AUTO = /[△▲▽▼▷▶◁◀◇◆□■○●◎※☞★☆→←↑↓ⓒ©]/;   // 치기 어려운 기호는 저절로 넘어간다
const same = (a, b) => a === b || (b === "·" && /[.,·]/.test(a));
const skippable = (ch) => HANJA.test(ch) || /[^\p{L}\p{N}\s]/u.test(ch) || (S.opt.spaces && /\s/.test(ch));   // 특수문자는 모두 치지 않아도 됨
const prepTyped = (s) => [...easy(s).replace(/\s+/g, " ").replace(/^ /, "")].filter((ch) => !skippable(ch));
const H0 = 0xac00;
const parts = (ch) => { const c = ch.charCodeAt(0) - H0; return c < 0 || c > 11171 ? null : [Math.floor(c / 588), Math.floor((c % 588) / 28), c % 28]; };
const JONG2CHO = { 1: 0, 2: 1, 4: 2, 7: 3, 8: 5, 16: 6, 17: 7, 19: 9, 20: 10, 21: 11, 22: 12, 23: 14, 24: 15, 25: 16, 26: 17, 27: 18 };
function partial(typed, target, next) {
  if (!typed || !target) return false;
  const code = typed.charCodeAt(0);
  if (code >= 0x3131 && code <= 0x318e) return true;
  const a = parts(typed), b = parts(target);
  if (!a || !b || a[0] !== b[0]) return false;
  if (a[1] !== b[1]) return a[2] === 0;
  if (a[2] === 0) return b[2] !== 0;
  if (b[2] === 0) { const n = next && parts(next); return !!n && JONG2CHO[a[2]] === n[0]; }
  return a[2] !== b[2];
}

// ── 기사 필사 화면 ───────────────────────────────────
let R = null;
async function read(edId, artId) {
  setBar(T("기사 필사", "원문 대조 입력"), edId ? `#/e/${edId}` : "#/");
  view.innerHTML = `<p class="hint">기사를 불러오는 중…</p>`;
  let ed, art, cat;
  try {
    ed = await loadEdition(edId);
    for (const [k, c] of Object.entries(ed.cats)) { const f = c.items.find((x) => x.id === artId); if (f) { art = f; cat = k; } }
  } catch (e) {
    const m = S.meta[artId];
    view.innerHTML = `<p class="hint">${m ? `「${esc(m.title)}」은 보관 기간(2주)이 지나 본문을 열 수 없어요.` : "기사를 불러오지 못했어요."}</p>`;
    return;
  }
  if (!art) { view.innerHTML = `<p class="hint">기사를 찾지 못했어요.</p>`; return; }
  if (location.hash !== `#/a/${edId}/${artId}`) return;

  const done = doneSet(art.id);
  R = { ed, edId, art, cat, verses: art.paras.map((t, i) => ({ n: i + 1, t: plain(t) })).filter((v) => v.t), cur: -1, composing: false };
  S.last = { e: edId, a: art.id, t: Date.now() };
  S.meta[art.id] = { title: art.title, press: art.press, time: art.time, n: art.paras.length, cat, e: edId, t: Date.now() };
  save();
  setBar(T(catName(cat), `${catName(cat)} · ${art.press}`), `#/e/${edId}`);

  view.innerHTML = `${W() ? `<div id="wtop">${workTop()}</div>` : ""}
    <div class="ahead">
      <h2>${esc(art.title)}</h2>
      <div class="ameta">${esc(art.press)} · ${esc(art.time.slice(0, 16))} · <a href="${esc(art.url)}" target="_blank" rel="noopener">${T("원문 보기", "출처")} ↗</a></div>
    </div>
    <div class="chhead"><span id="prog"></span><span>${T("문단을 눌러 골라 쓸 수 있어요", "항목 선택 후 입력")}</span></div>
    <div class="page">${R.verses.map((v, i) =>
      `<div class="v ${done.has(v.n) ? "done" : ""}" data-i="${i}"><sup>${W() ? "#" : ""}${v.n}</sup><span class="t">${esc(v.t)}</span></div>`).join("")}</div>
    <div id="finish"></div>
    <div class="chnav"><span></span>${nextLink() ? `<a class="navbtn" href="${nextLink().href}">${T("다음 기사", "다음 문서")} ›</a>` : ""}</div>`;

  const ta = newTA();
  const tools = document.createElement("div");
  tools.className = "vtools";
  tools.innerHTML = `<span id="acc"></span><button type="button" id="skip">${T("이 문단 건너뛰기", "보류")}</button>`;
  R.ta = ta; R.tools = tools;
  tools.querySelector("#skip").onclick = () => go(nextTodo(R.cur + 1));
  view.querySelectorAll(".v").forEach((el) => (el.onclick = () => { const i = +el.dataset.i; if (i !== R.cur) go(i); }));
  go(nextTodo(0), true);
}
function nextLink() {           // 같은 판의 다음 기사 (분야 순서대로)
  const list = CATS.flatMap(([k]) => (R.ed.cats[k]?.items || []).map((a) => a.id));
  const i = list.indexOf(R.art.id), rest = [...list.slice(i + 1), ...list.slice(0, i)];
  const nx = rest.find((id) => { const a = Object.values(R.ed.cats).flatMap((c) => c.items).find((x) => x.id === id); return doneCount(id) < a.paras.length; });
  return nx ? { href: `#/a/${R.edId}/${nx}` } : null;
}
// 절마다 새 입력칸을 쓴다: 같은 칸을 비워 다시 쓰면 맥 받아쓰기가 앞 절 문장을 도로 넣는다
// 받아쓰기가 도로 넣은 앞 절 문장은 입력칸 안에서 흐린 취소선으로 보여 준다 (글자는 투명 입력칸 위에 겹쳐 그림)
function cutAt(raw, n) {          // 친 글자 n자가 끝나는 원문 위치
  for (let k = 1; k <= raw.length; k++) if (prepTyped(raw.slice(0, k)).length >= n) return k;
  return raw.length;
}
function mask(skipN) {
  const ta = R.ta, raw = ta.value, i = skipN ? cutAt(raw, skipN) : 0;
  ta._wrap.classList.toggle("masked", !!skipN);
  ta._mir.innerHTML = skipN ? `<s>${esc(raw.slice(0, i))}</s>${esc(raw.slice(i))}\u200b` : "";
}
function newTA() {
  const ta = document.createElement("textarea");
  ta.className = "type"; ta.rows = 2;
  ta.setAttribute("autocomplete", "off"); ta.setAttribute("autocorrect", "off");
  ta.setAttribute("autocapitalize", "off"); ta.spellcheck = false;
  ta.placeholder = T("위 문단을 따라 써 보세요", "원문 내용을 입력하세요");
  ta.addEventListener("compositionstart", () => (R.composing = true));
  ta.addEventListener("compositionend", () => { R.composing = false; paint(); });
  ta.addEventListener("input", () => { autoGrow(ta); paint(); });
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!check(true)) shake(ta); } });
  const wrap = document.createElement("div"), mir = document.createElement("div");
  wrap.className = "tawrap"; mir.className = "type mirror"; mir.setAttribute("aria-hidden", "true");
  wrap.append(ta, mir); ta._wrap = wrap; ta._mir = mir;
  return ta;
}
function nextTodo(from) {
  const done = doneSet(R.art.id);
  for (let i = from; i < R.verses.length; i++) if (!done.has(R.verses[i].n)) return i;
  for (let i = 0; i < from; i++) if (!done.has(R.verses[i].n)) return i;
  return -1;
}
function autoGrow(ta) { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + 2 + "px"; }
function shake(el) { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); }
function progress() {
  const d = doneCount(R.art.id), n = R.verses.length;
  $("#prog").textContent = `${d} / ${n}${T("문단", "항목")}`;
  if (W() && $("#wtop")) $("#wtop").innerHTML = workTop();
  const fin = $("#finish");
  if (d === n && R.cur === -1) {
    const nx = nextLink();
    fin.innerHTML = `<div class="finish"><p>${T("이 기사 필사를 마쳤어요", "문서 처리 완료")}</p>
      <small>${T(`오늘 ${dayN(today())}문단 썼어요`, `금일 ${dayN(today())}건 처리`)}</small>
      <div class="btns">${nx ? `<button class="primary" id="nextArt">${T("다음 기사 쓰기", "다음 문서")}</button>` : ""}
      <button id="toHome">${T("기사 목록", "목록")}</button></div></div>`;
    if (nx) $("#nextArt").onclick = () => (location.hash = nx.href);
    $("#toHome").onclick = () => (location.hash = `#/e/${R.edId}`);
  } else fin.innerHTML = "";
}
function go(i, first) {
  const prev = view.querySelector(".v.cur");
  if (prev) { prev.classList.remove("cur"); $(".t", prev).textContent = R.verses[+prev.dataset.i].t; }
  R.cur = i;
  if (!first || R.ta.value) { const old = R.ta; R.ta = newTA(); old._wrap.remove(); }
  R.composing = false; clearTimeout(R.advT); R.skip = null;
  if (i === -1) { R.ta._wrap.remove(); R.tools.remove(); R.ta.blur(); progress(); $("#finish").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  const el = view.querySelector(`.v[data-i="${i}"]`);
  el.classList.add("cur");
  el.append(R.ta._wrap, R.tools);
  autoGrow(R.ta); paint(); progress();
  R.ta.focus({ preventScroll: true });
  setTimeout(() => { if (R && R.cur === i && document.activeElement !== R.ta && $("#cover").hidden) R.ta.focus({ preventScroll: true }); }, 0);
  const r = el.getBoundingClientRect();
  if (!first || r.top > innerHeight * 0.6) el.scrollIntoView({ behavior: first ? "auto" : "smooth", block: "center" });
}
function paint() {
  const v = R.verses[R.cur], target = [...v.t];
  const keep = [];
  target.forEach((ch, k) => { if (!skippable(ch)) keep.push(k); });
  let typed = prepTyped(R.ta.value), skipN = 0;
  // 맥 받아쓰기(음성)는 말을 시작한 뒤의 내용 전체를 다시 넣어 앞 절이 딸려 온다 → 이미 끝낸 앞부분은 무시
  if (R.skip && typed.length >= R.skip.length && R.skip.every((ch, k) => typed[k] === ch)) { skipN = R.skip.length; typed = typed.slice(skipN); }
  if (skipN && !R.composing) {   // 확정된 글자면 입력칸에서 아예 지운다 (조합 중일 땐 건드리면 꼬이므로 흐리게만 표시)
    const rest = R.ta.value.slice(cutAt(R.ta.value, skipN)).replace(/^\s+/, "");
    R.ta.value = rest; R.ta.setSelectionRange(rest.length, rest.length); autoGrow(R.ta);
    typed = prepTyped(rest); skipN = 0;
  }
  mask(skipN);
  const cls = new Array(target.length).fill("");
  let ok = 0, bad = 0;
  typed.forEach((ch, k) => {
    if (k >= keep.length) return;   // 넘친 글자는 다음 문단으로 옮긴다
    const ti = keep[k];
    if (same(ch, target[ti])) { cls[ti] = "ok"; ok++; }
    else if (k === typed.length - 1 && (R.composing || partial(ch, target[ti], target[keep[k + 1]]))) cls[ti] = "now";
    else { cls[ti] = "bad"; bad++; }
  });
  const upto = typed.length >= keep.length ? target.length : keep[typed.length];
  for (let k = 0; k < upto; k++) if (!cls[k]) cls[k] = "ok";
  if (typed.length < keep.length && !typed.length) cls[keep[0]] = "now";
  $(".t", view.querySelector(".v.cur")).innerHTML = target.map((ch, k) => `<c class="${cls[k]}${ch === " " ? " space" : ""}">${esc(ch)}</c>`).join("");
  $("#acc").textContent = typed.length ? `${Math.min(typed.length, keep.length)} / ${keep.length}자${bad ? ` · 틀린 글자 ${bad}` : ""}` : "";
  R.state = { ok, bad, total: keep.length, over: Math.max(0, typed.length - keep.length), skipN };
  check(false);
}
// 친 글자 중 문단 길이(n자)를 넘어선 뒷부분 (원래 친 그대로)
function overflow(raw, n) {
  for (let i = 1; i <= raw.length; i++) if (prepTyped(raw.slice(0, i)).length >= n) return raw.slice(i).replace(/^\s+/, "");
  return "";
}
function check(enter) {
  const st = R.state;
  if (!st) return false;
  clearTimeout(R.advT);
  if (!(st.ok === st.total && st.bad === 0)) return false;
  if (R.composing) {
    // PC 한글 입력기는 마지막 글자를 '조합 중'으로 붙잡고 있다. 바로 넘기면 이어 치던 다음 문단 첫 글자가 사라지므로
    // 손을 뗄 때(0.4초)까지 기다렸다가 입력칸을 잠깐 놓아 글자를 확정시키고 넘어간다. 이어 친 글자는 다음 문단으로 옮긴다.
    if (!matchMedia("(pointer: fine)").matches && !enter) return false;   // 휴대폰은 원래대로
    R.advT = setTimeout(() => {
      if (!R || !R.composing) return;
      R.ta.blur();
      setTimeout(() => { if (R && R.composing) { R.composing = false; paint(); } }, 60);   // compositionend 가 안 오는 브라우저 대비
    }, enter ? 0 : 400);
    return true;
  }
  const carry = st.over ? overflow(R.ta.value, st.skipN + st.total) : "";
  const nextSkip = prepTyped(R.ta.value).slice(0, st.skipN + st.total);   // 다음 절에서 무시할 앞부분
  const v = R.verses[R.cur];
  markDone(R.art.id, v.n);
  view.querySelector(`.v[data-i="${R.cur}"]`).classList.add("done");
  const n = nextTodo(R.cur + 1);
  if (n === -1) toast(T("기사 한 편 완료!", "문서 처리 완료"));
  go(n);
  if (R.cur !== -1) { R.skip = nextSkip; if (carry) { R.ta.value = carry; autoGrow(R.ta); } paint(); }
  return true;
}

// ── 설정·백업 ────────────────────────────────────────
const menu = $("#menu");
$("#optWork").onchange = (e) => { S.work = e.target.checked; save(); applyMode(); route(); };
$("#menuBtn").onclick = () => { syncUI(); whoUI(); $("#optWork").checked = W(); $("#optSpaces").checked = S.opt.spaces; menu.showModal(); };
$("#optSpaces").onchange = (e) => { S.opt.spaces = e.target.checked; save(); if (R && R.cur >= 0) paint(); };

$("#exportBtn").onclick = () => {
  const blob = new Blob([JSON.stringify(S)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: W() ? `workspace-backup-${today()}.json` : `뉴스필사-기록-${today()}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("#importBtn").onclick = () => $("#importFile").click();
$("#importFile").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!d || typeof d.done !== "object" || !d.meta) throw 0;
    if (!confirm("지금 기록을 불러온 파일로 바꿀까요?")) return;
    Object.assign(S, d); save(); applyFont(); menu.close(); route(); toast("기록을 불러왔어요");
  } catch { alert("뉴스필사 기록 파일이 아니에요."); }
  e.target.value = "";
};
function whoUI() {
  const sel = $("#who");
  sel.innerHTML = [...(GUEST ? [] : [["", (localStorage.getItem("pilsa.mainName") || "나") + " (기본)"]]), ...PROFILES.map((n) => [n, n])]
    .map(([v, l]) => `<option value="${esc(v)}"${v === ME ? " selected" : ""}>${esc(l)}</option>`).join("");
}
$("#who").onchange = (e) => { localStorage.setItem("pilsa.profile", e.target.value); location.hash = ""; location.reload(); };
$("#whoAdd").onclick = () => {
  const n = (prompt("새 사용자 이름 (예: 아내)") || "").trim();
  if (!n) return;
  if (!PROFILES.includes(n)) { PROFILES.push(n); saveProfiles(); }
  localStorage.setItem("pilsa.profile", n); location.hash = ""; location.reload();
};

// ── 길 찾기 ──────────────────────────────────────────
function route() {
  if (location.hash.startsWith("#join=")) return location.reload();
  const p = location.hash.replace(/^#\/?/, "").split("/");
  R = p[0] === "a" ? R : null;
  if (p[0] === "a") read(p[1], p[2]);
  else if (p[0] === "h") history_();
  else home(p[0] === "e" ? p[1] : null);
  if (p[0] !== "a") scrollTo(0, 0);
  sideActive();
}
addEventListener("hashchange", route);

// ── 기기 간 동기화: 성경필사와 같은 연결 키·같은 gist, 파일만 news-pilsa*.json ──
const FILE = ME ? `news-pilsa-${pid(ME)}.json` : "news-pilsa.json";
const SY = JSON.parse(localStorage.getItem("news.sync") || "{}");          // { gist, at, err } (+ 이 앱에서 넣은 token)
const saveSY = () => localStorage.setItem("news.sync", JSON.stringify(SY));
const token = () => (SY.off ? "" : SY.token || JSON.parse(localStorage.getItem("pilsa.sync") || "{}").token || "");
let pushTimer = null, syncing = null, dirty = false;
function schedulePush() { if (!token()) return; dirty = true; clearTimeout(pushTimer); pushTimer = setTimeout(() => sync(), 4000); }
async function gh(path, opt = {}) {
  const r = await fetch("https://api.github.com" + path, { ...opt, cache: "no-store",
    headers: { Authorization: "Bearer " + token(), Accept: "application/vnd.github+json", ...(opt.body ? { "Content-Type": "application/json" } : {}) } });
  if (r.status === 401) throw new Error("연결 키가 맞지 않거나 만료됐어요");
  if (!r.ok) throw new Error("GitHub 응답 " + r.status);
  return r.json();
}
const mine = () => ({ v: 1, done: S.done, meta: S.meta, days: { ...S.other, [S.dev]: S.days }, last: S.last });
function merge(X) {
  for (const [k, arr] of Object.entries(X.done || {})) S.done[k] = [...new Set([...(S.done[k] || []), ...arr])].sort((a, b) => a - b);
  for (const [k, m] of Object.entries(X.meta || {})) if (!S.meta[k] || (m.t || 0) > (S.meta[k].t || 0)) S.meta[k] = m;
  for (const [dev, days] of Object.entries(X.days || {})) if (dev !== S.dev) S.other[dev] = days;
  if (X.last && (!S.last || (X.last.t || 0) > (S.last.t || 0))) S.last = X.last;
}
async function readRemote() {
  if (!SY.gist) {
    const shared = JSON.parse(localStorage.getItem("pilsa.sync") || "{}").gist;
    if (shared && !SY.token) SY.gist = shared;
    else {
      const list = await gh("/gists?per_page=100");
      const g = list.find((g) => g.files && Object.keys(g.files).some((n) => n.startsWith("bible-pilsa") || n.startsWith("news-pilsa")));
      if (g) SY.gist = g.id;
      else { const ng = await gh("/gists", { method: "POST", body: JSON.stringify({ public: false, description: "필사 기록 (앱이 자동으로 씀)", files: { [FILE]: { content: JSON.stringify(mine()) } } }) }); SY.gist = ng.id; }
    }
    saveSY();
  }
  const g = await gh("/gists/" + SY.gist);
  const f = g.files[FILE];
  if (!f) return null;
  return JSON.parse(f.truncated ? await (await fetch(f.raw_url)).text() : f.content);
}
async function sync(quiet = true) {
  if (!token()) return;
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      dirty = false;
      const before = JSON.stringify(mine());
      const X = await readRemote();
      if (X) merge(X);
      localStorage.setItem(KEY, JSON.stringify(S));
      const now = JSON.stringify(mine());
      if (!X || now !== JSON.stringify({ v: 1, done: X.done, meta: X.meta, days: X.days, last: X.last }))
        await gh("/gists/" + SY.gist, { method: "PATCH", body: JSON.stringify({ files: { [FILE]: { content: now } } }) });
      SY.at = Date.now(); SY.err = ""; saveSY();
      if (before !== now && !location.hash.startsWith("#/a/")) route();
      if (!quiet) toast("동기화했어요");
    } catch (e) { SY.err = e.message; saveSY(); if (!quiet) toast(e.message); }
    finally { syncing = null; syncUI(); if (dirty) schedulePush(); }
  })();
  return syncing;
}
function syncUI() {
  const on = !!token();
  $("#syncOff").hidden = on; $("#syncOn").hidden = !on;
  $("#syncState").textContent = SY.err ? "문제: " + SY.err
    : SY.at ? "마지막 동기화: " + new Date(SY.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "연결됨 (성경필사와 같은 키)";
}
$("#syncConnect").onclick = async () => {
  const t = $("#syncToken").value.trim(); if (!t) return;
  SY.token = t; SY.gist = ""; SY.err = ""; delete SY.off; saveSY(); syncUI();
  await sync(false);
  if (SY.err) { delete SY.token; saveSY(); syncUI(); alert("연결하지 못했어요: " + SY.err); } else $("#syncToken").value = "";
};
$("#syncNow").onclick = () => sync(false);
$("#syncCopy").onclick = async () => {        // 홈 화면 앱끼리는 저장 공간이 달라 키를 직접 옮겨야 한다
  const t = token();
  if (!t) return;
  try { await navigator.clipboard.writeText(t); }
  catch { const i = document.createElement("input"); i.value = t; document.body.append(i); i.select(); document.execCommand("copy"); i.remove(); }
  alert("연결 키를 복사했어요. 다른 앱의 '기기 간 동기화' 칸에 붙여넣고 연결을 누르세요.");
};
$("#syncDisconnect").onclick = () => {
  if (!confirm("이 앱의 동기화를 끌까요? (기록은 이 기기에 그대로 남아요)")) return;
  for (const k of Object.keys(SY)) delete SY[k]; SY.off = true; saveSY(); syncUI();
};
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && aesKey && !location.hash.startsWith("#/a/")) loadIndex(true).then(() => route()).catch(() => {});  // 새 판 확인
  if (token()) sync();
});

// ── 화면 가리기 (Esc / ⧉) ────────────────────────────
function cover(on) {
  const c = $("#cover");
  on = on ?? c.hidden;
  if (on === !c.hidden) return;
  if (on) { buildCover(); document.activeElement?.blur(); cover.title = document.title; document.title = "업무 현황 - Workspace"; }
  else { document.title = cover.title || document.title; if (R && R.ta && R.cur >= 0) R.ta.focus({ preventScroll: true }); }
  c.hidden = !on;
}
function buildCover() {
  const r = (a, b) => Math.round(a + Math.random() * (b - a));
  const bars = Array.from({ length: 12 }, (_, i) => `<i style="height:${r(30, 95)}%"><em>${i + 1}월</em></i>`).join("");
  const rows = [["REQ-2041", "분기 실적 자료 취합", "진행 중"], ["REQ-2038", "협력사 계약 갱신 검토", "검토"], ["REQ-2035", "서버 점검 일정 공유", "완료"],
    ["REQ-2033", "신규 입사자 계정 발급", "완료"], ["REQ-2029", "예산 집행 내역 정리", "진행 중"], ["REQ-2027", "주간 회의록 배포", "완료"]];
  $("#cover").innerHTML = `<div class="cv">
    <div class="cv-top"><b>Workspace</b><span>대시보드 · 리포트 · 일정 · 결재</span></div>
    <h1>주간 운영 현황</h1>
    <div class="cv-kpi">
      <div><span>처리 요청</span><b>${r(1100, 1400).toLocaleString()}</b><em>▲ ${r(2, 9)}.${r(0, 9)}%</em></div>
      <div><span>평균 처리 시간</span><b>${r(1, 3)}.${r(0, 9)}h</b><em>▼ ${r(1, 6)}.${r(0, 9)}%</em></div>
      <div><span>SLA 준수율</span><b>9${r(6, 9)}.${r(0, 9)}%</b><em>▲ 0.${r(1, 9)}%p</em></div>
      <div><span>미결 건</span><b>${r(20, 60)}</b><em>전주 대비</em></div>
    </div>
    <div class="cv-grid">
      <div class="cv-card"><h2>월별 처리량</h2><div class="cv-bars">${bars}</div></div>
      <div class="cv-card"><h2>최근 요청</h2><table>${rows.map((x) => `<tr><td>${x[0]}</td><td>${x[1]}</td><td><span class="tag">${x[2]}</span></td></tr>`).join("")}</table></div>
    </div></div>`;
}
$("#cover").onclick = () => cover(false);
$("#hideBtn").onclick = () => cover(true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); cover(); } });
document.querySelectorAll("#side [data-nav]").forEach((a) => (a.onclick = (e) => {
  e.preventDefault();
  const n = a.dataset.nav;
  if (n === "home") location.hash = "#/";
  else if (n === "docs") location.hash = "#/h";
  else if (n === "queue") { if (S.last) location.hash = `#/a/${S.last.e}/${S.last.a}`; else location.hash = "#/"; }
  else if (n === "settings") $("#menuBtn").click();
}));
if (sessionStorage.getItem("pilsa.joined")) {
  const n = sessionStorage.getItem("pilsa.joined"); sessionStorage.removeItem("pilsa.joined");
  setTimeout(() => toast(`${n === "1" ? "" : n + "님, "}환영해요! 기록은 따로 저장돼요`), 800);
}
applyMode();
applyFont();
syncUI();
sync();
(async () => {
  const saved = localStorage.getItem(KEYSTORE);
  if (saved && window.crypto?.subtle) { try { await useRaw(unb64(saved)); route(); return; } catch {} }
  showLock();
})();
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
