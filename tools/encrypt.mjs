// content/news/*.json(새로 받은 판)을 비밀번호로 잠가 enc/ 에 더한다. 공개 저장소에는 enc/ 만 올라간다.
//   enc/key.json      공개: salt·반복 횟수·비번 확인용 조각
//   enc/index.bin     잠금: 판 목록(제목·언론사 등, 본문 제외) — 최근 KEEP 개
//   enc/e-<판>.bin    잠금: 판 하나의 기사 본문 전체
// 비밀번호: 환경변수 PILSA_PASSWORD 또는 content/.password
// 사용법: node tools/encrypt.mjs
import { webcrypto } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const KEEP = 28;   // 하루 2판 × 14일
const subtle = webcrypto.subtle;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "content", "news"), dst = join(root, "enc");
mkdirSync(dst, { recursive: true });

const pwFile = join(root, "content", ".password");
const password = (process.env.PILSA_PASSWORD || (existsSync(pwFile) ? readFileSync(pwFile, "utf8") : "")).trim();
if (!password) { console.error("비밀번호가 없어요 (PILSA_PASSWORD 또는 content/.password)"); process.exit(1); }

const ITER = 300000;
let info = existsSync(join(dst, "key.json")) ? JSON.parse(readFileSync(join(dst, "key.json"), "utf8")) : null;
const fresh = !info || info.iter !== ITER;
if (fresh) info = { v: 1, iter: ITER, salt: Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString("base64") };
const base = await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
const raw = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: Buffer.from(info.salt, "base64"), iterations: ITER }, base, 256);
const key = await subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

async function seal(obj) {
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  return Buffer.concat([Buffer.from(iv), Buffer.from(ct)]);
}
async function open(buf) {
  return JSON.parse(new TextDecoder().decode(await subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12) }, key, buf.subarray(12))));
}

// 기존 목록 (비번이 바뀌었으면 새로 시작)
let index = { v: 1, editions: [] };
if (!fresh && existsSync(join(dst, "index.bin"))) {
  try { index = await open(readFileSync(join(dst, "index.bin"))); }
  catch { console.error("기존 목록을 열 수 없어 새로 시작해요 (비밀번호가 바뀌었나요?)"); }
}

let added = 0;
for (const f of existsSync(src) ? readdirSync(src).filter((f) => f.endsWith(".json")).sort() : []) {
  const ed = JSON.parse(readFileSync(join(src, f), "utf8"));
  const total = Object.values(ed.cats).reduce((a, c) => a + c.items.length, 0);
  if (!total) { console.error(`${ed.id}: 받은 기사가 없어 건너뜀`); continue; }
  writeFileSync(join(dst, `e-${ed.id}.bin`), await seal(ed));
  const meta = { id: ed.id, at: ed.at, cats: Object.fromEntries(Object.entries(ed.cats).map(([k, c]) => [k, {
    name: c.name, items: c.items.map(({ paras, ...a }) => ({ ...a, n: paras.length, chars: paras.join("").length })) }])) };
  index.editions = [meta, ...index.editions.filter((e) => e.id !== ed.id)];
  added++;
}
index.editions.sort((a, b) => (a.id < b.id ? 1 : -1));
index.editions = index.editions.slice(0, KEEP);

const keep = new Set(["key.json", "index.bin", ...index.editions.map((e) => `e-${e.id}.bin`)]);
for (const f of readdirSync(dst)) if (!keep.has(f)) unlinkSync(join(dst, f));
writeFileSync(join(dst, "index.bin"), await seal(index));
info.check = (await seal("news-ok")).toString("base64");
writeFileSync(join(dst, "key.json"), JSON.stringify(info) + "\n");
console.log(`잠금 완료: 새 판 ${added}개, 보관 ${index.editions.length}개 (최신 ${index.editions[0]?.id || "-"})`);
