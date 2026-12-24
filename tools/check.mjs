// Headless Chrome 를 DevTools 프로토콜로 직접 움직여 앱을 점검한다 (추가 패키지 없음).
// 사용법: node tools/check.mjs http://127.0.0.1:8770/ out-dir
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const url = process.argv[2] || "http://127.0.0.1:8770/";
const out = process.argv[3] || "/tmp";
const CH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9334;
const chrome = spawn(CH, [
  "--headless=new", `--remote-debugging-port=${port}`, "--no-first-run",
  "--autoplay-policy=no-user-gesture-required", "--mute-audio",
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "chk-"))}`, "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener("message", (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
  if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") logs.push("ERR " + d.params.args.map((a) => a.value).join(" "));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, name), Buffer.from(r.result.data, "base64")); };
await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send("Page.navigate", { url }); await sleep(1500);
await ev("localStorage.clear()"); await send("Page.reload"); await sleep(1500);
const R = {};
R.lockShown = await ev("!document.querySelector('#lock').hidden");
const tryPw = async (pw) => { await ev(`document.querySelector('#pw').value=${JSON.stringify(pw)}; document.querySelector('#lockForm').requestSubmit()`);
  for (let i = 0; i < 40; i++) { await sleep(250); if (!(await ev("document.querySelector('#lockMsg').textContent")).includes("여는 중")) break; } };
await tryPw("0000"); R.wrongPw = await ev("document.querySelector('#lockMsg').textContent");
await tryPw(process.env.PW || ""); R.unlocked = await ev("document.querySelector('#lock').hidden");
await sleep(1000);
R.home = await ev("JSON.stringify({arts: document.querySelectorAll('.art').length, h: [...document.querySelectorAll('h2,h3')].map(e=>e.textContent).slice(0,6)})");
await shot("1-home.png");
await ev("document.querySelector('.art').click()"); await sleep(1500);
R.hash = await ev("location.hash");
R.paras = await ev("document.querySelectorAll('.v').length");
const firstText = await ev("document.querySelector('.v.cur .t, .v .t').textContent");
console.log(JSON.stringify(R)); R.firstLen = firstText?.length;
await ev("document.querySelector('textarea.type').focus()");
await send("Input.insertText", { text: (firstText || "").replace(/\.\.\./g, "…").replace(/·/g, ".") }); await sleep(400);
R.after1 = await ev("JSON.stringify({cur: document.querySelector('.v.cur')?.dataset.i, done: document.querySelectorAll('.v.done').length})");
await shot("2-read.png");
R.saved = await ev("localStorage.getItem('news.v1')?.slice(0,200)");
await ev("history.back()"); await sleep(1000);
R.homeDoing = await ev("document.querySelectorAll('.art.doing,.art.done').length");
await ev("document.querySelector('#optWork').click()"); await sleep(800);
await shot("3-work.png");
await ev("document.querySelector('.art').click()"); await sleep(1200);
await shot("4-work-read.png");
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500);
R.cover = await ev("!document.querySelector('#cover').hidden");
await shot("5-cover.png");
await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500);
await shot("6-work-pc.png");
R.logs = logs;
console.log(JSON.stringify(R, null, 1));
chrome.kill(); process.exit(0);
