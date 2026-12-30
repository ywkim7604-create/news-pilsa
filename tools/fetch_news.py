#!/usr/bin/env python3
"""네이버 뉴스에서 분야별 주요 기사를 골라 본문을 받는다 (표준 라이브러리만 사용).
  정치·경제: 섹션 '헤드라인 뉴스' 중 같은 사건을 다룬 언론사 수(클러스터)가 많은 순
  AI: 최근 하루 '인공지능' 뉴스 검색 결과(관련도 순)
사용법: python3 -I tools/fetch_news.py [분야별 개수=3]
결과: content/news/<YYYY-MM-DD-HH>.json  (한국 시간 기준 판 이름)
기사 원문은 언론사 저작권이 있으므로 content/ 는 공개하지 말 것 — 공개되는 건 암호화한 enc/ 뿐.
"""
import html, json, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
OUT = Path(__file__).resolve().parent.parent / "content" / "news"
UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36",
      "Accept-Language": "ko-KR,ko;q=0.9"}
ART = re.compile(r"https://n\.news\.naver\.com/mnews/article/(\d+)/(\d+)")
SECTIONS = {"politics": ("정치", 100), "economy": ("경제", 101)}
AI_QUERY = "인공지능 AI"


def get(url):
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:
            print("  재시도", i + 1, url, e, file=sys.stderr)
            time.sleep(2 * (i + 1))
    return ""


def text(s):
    return re.sub(r"[ \t ]+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def headline_candidates(sid):
    """섹션 헤드라인: [(기사 주소, 클러스터 크기)] 클러스터 큰 순."""
    s = get(f"https://news.naver.com/section/{sid}")
    i, j = s.find("헤드라인 뉴스"), s.find("헤드라인 더보기")
    blk = s[i:j] if i >= 0 and j > i else s
    out = []
    # 기사 하나 = sa_item 블록. 제목 링크와 '관련 기사 n' 숫자를 함께 읽는다.
    for item in re.split(r'<li class="sa_item', blk)[1:]:
        m = re.search(r'<a href="(https://n\.news\.naver\.com/mnews/article/\d+/\d+)"[^>]*class="sa_text_title', item)
        if not m:
            continue
        n = re.search(r'sa_text_cluster_num[^>]*>\s*(\d+)', item)
        out.append((m.group(1), int(n.group(1)) if n else 1))
    out.sort(key=lambda x: -x[1])
    return out


def ai_candidates():
    q = urllib.parse.quote(AI_QUERY)
    s = get(f"https://search.naver.com/search.naver?where=news&query={q}&sort=0&pd=4")
    seen, out = set(), []
    for m in ART.finditer(s):
        u = m.group(0)
        if u not in seen:
            seen.add(u); out.append((u, 0))
    return out


EDITORIAL_PRESS = [("009", "매일경제"), ("015", "한국경제")]


def editorials():   # 매경·한경 지면 페이지의 [사설]
    out = []
    for oid, _ in EDITORIAL_PRESS:
        page = get(f"https://media.naver.com/press/{oid}/newspaper") or ""
        seen = []
        for aid, title in re.findall(r'href="https://n\.news\.naver\.com/article/newspaper/\d+/(\d+)[^"]*"[^>]*>(?:(?!</a>).){0,600}?<strong>([^<]*)</strong>', page, re.S):
            if "사설" in title and aid not in seen:
                seen.append(aid)
        for aid in seen[:3]:
            a = article(f"https://n.news.naver.com/mnews/article/{oid}/{aid}")
            time.sleep(0.5)
            if a:
                a["title"] = re.sub(r"\s*\[사설\]\s*", " ", a["title"]).strip()
                a["cluster"] = 0
                out.append(a)
    return out


def chunks(p, limit=110):   # 긴 문단은 문장 단위로 나눠 한 화면에 보이게
    if len(p) <= limit:
        return [p]
    out, cur = [], ""
    for sent in re.split(r"(?<=[.?!])\s+", p):
        if cur and len(cur) + 1 + len(sent) > limit:
            out.append(cur); cur = sent
        else:
            cur = f"{cur} {sent}" if cur else sent
    if cur:
        out.append(cur)
    return out


def article(url):
    s = get(url)
    if not s:
        return None
    t = re.search(r'media_end_head_headline[^>]*>(.*?)</h2>', s, re.S)
    body = re.search(r'id="dic_area"[^>]*>(.*?)</article>', s, re.S)
    if not t or not body:
        return None
    b = body.group(1)
    b = re.sub(r"<(script|style|table)[^>]*>.*?</\1>", "", b, flags=re.S)
    b = re.sub(r'<span class="end_photo_org".*?</span>\s*(?:</span>)?', "", b, flags=re.S)       # 사진
    b = re.sub(r'<em class="img_desc">.*?</em>', "", b, flags=re.S)                             # 사진 설명
    b = re.sub(r'<div[^>]*(?:vod_player|_VOD_PLAYER|ab_photo|nbd_table)[^>]*>.*?</div>', "", b, flags=re.S)
    b = re.sub(r"<br\s*/?>", "\n", b)
    b = re.sub(r"</(p|div)>", "\n\n", b)
    paras = []
    for p in re.split(r"\n\s*\n", text(b).replace("\r", "")):
        p = re.sub(r"\s*\n\s*", " ", p).strip()
        if not p or len(p) < 15:                                   # 너무 짧은 줄(사진 출처 등)은 버림
            continue
        if re.fullmatch(r"[\[\(【<].{0,30}[\]\)】>]", p):           # [서울=뉴시스] 같은 머리표만 있는 줄
            continue
        if re.search(r"(기자|특파원)\s*[\w.-]+@[\w.-]+$", p) and len(p) < 60:   # 기자 이메일 줄
            continue
        if len(paras) < 3:   # 앞쪽 문단 머리의 '(서울=연합뉴스) 홍길동 기자 =' 같은 꼬리표 떼기
            p = re.sub(r"^[\[\(【][^\]\)】]{0,25}=[^\]\)】]{0,25}[\]\)】]\s*([^=]{0,25}(기자|특파원)\s*=\s*)?", "", p).strip()
        paras.append(p)
    if len(paras) < 2:
        return None
    press = re.search(r'property="og:article:author" content="([^"|]+)', s)
    when = re.search(r'_ARTICLE_DATE_TIME" data-date-time="([^"]+)"', s)
    m = ART.match(url)
    return {"id": f"{m.group(1)}-{m.group(2)}", "url": url, "title": text(t.group(1)),
            "press": (press.group(1).strip() if press else ""), "time": when.group(1) if when else "",
            "paras": [c for p in paras for c in chunks(p)]}


def bigrams(t):
    t = re.sub(r"[^\w]", "", t)
    return {t[i:i + 2] for i in range(len(t) - 1)}


def similar(a, b):
    x, y = bigrams(a), bigrams(b)
    return bool(x and y) and len(x & y) / min(len(x), len(y)) > 0.4


def keywords(title):   # 제목의 고유명사 같은 긴 낱말 (예: SK하이닉스, 조희대)
    return {w for w in re.split(r"[^\w]+", re.sub(r"\[[^\]]*\]", " ", title)) if len(w) >= 4}


PICKED = []   # 모든 분야에서 이미 고른 제목 (같은 사건 중복 방지)


def pick(cands, n, used, need=None):
    out = []
    for u, cluster in cands:
        if len(out) >= n:
            break
        if u in used:
            continue
        a = article(u)
        time.sleep(0.5)
        lead = " ".join(a["paras"])[:200] if a else ""
        if not a or (need and not re.search(need, a["title"])):
            continue
        if any(similar(a["title"], t) or similar(lead, l) or keywords(a["title"]) & keywords(t) for t, l in PICKED):
            continue
        PICKED.append((a["title"], lead))
        a["cluster"] = cluster
        used.add(u); out.append(a)
    return out


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    now = datetime.now(KST)
    used = set()
    cats = {"ai": {"name": "AI", "items": pick(ai_candidates(), n, used, r"AI|인공지능|챗GPT|LLM|오픈AI|엔비디아|반도체")}}
    for key, (name, sid) in SECTIONS.items():
        cats[key] = {"name": name, "items": pick(headline_candidates(sid), n, used)}
    if 4 <= now.hour < 14:   # 사설은 아침 판에만 (오후엔 앱이 아침 사설을 그대로 보여 줌)
        cats["editorial"] = {"name": "사설", "items": editorials()}
    ed = {"id": now.strftime("%Y-%m-%d-%H"), "at": now.isoformat(timespec="minutes"), "cats": cats}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{ed['id']}.json").write_text(json.dumps(ed, ensure_ascii=False, indent=1))
    for k, c in cats.items():
        print(c["name"], [f"{a['press']}: {a['title'][:30]} ({len(a['paras'])}문단, 보도 {a['cluster']})" for a in c["items"]])
    print("판:", ed["id"])
