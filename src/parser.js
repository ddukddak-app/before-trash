// ─────────────────────────────────────────────────────────────
//  버리기전 · 글자 파싱 순수 로직 (DOM/네트워크 의존 없음 → 단위 테스트로 검증)
//
//  1) 날짜 찾기 : 2026.12.31 / 2026-12-31 / 2026/12/31 / 2026년 12월 31일
//                 26.12.31 / 26년 12월 31일 / 12/31 / 12월 31일 / 20261231
//  2) 기한 키워드 근처 우선 매칭 : '소비기한'·'유통기한' 같은 글자 가까이에
//     있는 날짜를 먼저 고르고, '제조일' 날짜는 기한에서 제외해요.
//  3) 영수증 글자 → 품목 목록 : 합계·결제·카드·부가세·포인트·전화번호·날짜 줄은 빼요.
// ─────────────────────────────────────────────────────────────

const MS_PER_DAY = 86400000;

// 날짜 토큰 정규식 (긴 형태를 먼저 두고 왼쪽부터 소비)
//  - 2026.12.31 / 2026-12-31 / 2026/12/31 / 2026년 12월 31일
//  - 26.12.31 / 26-12-31 / 26/12/31 / 26년 12월 31일
//  - 20261231
//  - 12월 31일
//  - 12/31, 12-31, 12.31(두 자리 일)  ※ '1.5kg' 같은 소수는 날짜로 보지 않게 점(.) 형태는 일을 두 자리로 제한
const DATE_TOKEN_SOURCE = [
  "(?<!\\d)20\\d{2}\\s*(?:[.\\-/]\\s*(?:0?[1-9]|1[0-2])\\s*[.\\-/]\\s*(?:0?[1-9]|[12]\\d|3[01])|년\\s*(?:0?[1-9]|1[0-2])\\s*월\\s*(?:0?[1-9]|[12]\\d|3[01])\\s*일?)(?!\\d)",
  "(?<!\\d)\\d{2}\\s*(?:[.\\-/]\\s*(?:0?[1-9]|1[0-2])\\s*[.\\-/]\\s*(?:0?[1-9]|[12]\\d|3[01])|년\\s*(?:0?[1-9]|1[0-2])\\s*월\\s*(?:0?[1-9]|[12]\\d|3[01])\\s*일?)(?!\\d)",
  "(?<!\\d)20\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])(?!\\d)",
  "(?<!\\d)(?:0?[1-9]|1[0-2])\\s*월\\s*(?:0?[1-9]|[12]\\d|3[01])\\s*일",
  "(?<![\\d.,])(?:0?[1-9]|1[0-2])\\s*/\\s*(?:0?[1-9]|[12]\\d|3[01])(?![\\d.,])",
  "(?<![\\d.,])(?:0?[1-9]|1[0-2])\\s*-\\s*(?:0?[1-9]|[12]\\d|3[01])(?![\\d.,])",
  "(?<![\\d.,])(?:0?[1-9]|1[0-2])\\s*\\.\\s*(?:[12]\\d|3[01]|0[1-9])(?![\\d.,])",
].join("|");

function makeDateRegex() {
  return new RegExp(DATE_TOKEN_SOURCE, "g");
}

// 기한/제조 키워드 (긴 형태를 먼저)
const KEYWORD_SOURCE = [
  "품질\\s*유지\\s*기한",
  "유통\\s*기한",
  "유통\\s*기간",
  "판매\\s*기한",
  "소비\\s*기한",
  "소비\\s*기간",
  "사용\\s*기한",
  "사용\\s*기간",
  "섭취\\s*기한",
  "맛있게\\s*먹는\\s*날",
  "제조\\s*일자",
  "제조\\s*년월일",
  "제조\\s*일",
  "제조",
  "생산\\s*일자",
  "생산\\s*일",
  "생산",
  "포장\\s*일자",
  "포장\\s*일",
  "포장",
  "구입\\s*일",
  "구매\\s*일",
  "까지",
  "유통",
  "소비",
  "사용",
  "EXP(?:IRY|\\.)?",
  "USE\\s*BY",
  "BEST\\s*BEFORE",
  "MFG(?:\\.|\\s*DATE)?",
  "MFD(?:\\.|\\s*DATE)?",
  "PROD(?:\\.|\\s*DATE)?",
  "PKD(?:\\.|\\s*DATE)?",
].join("|");

function makeKeywordRegex() {
  return new RegExp(KEYWORD_SOURCE, "gi");
}

// ── 작은 도우미 ──────────────────────────────────────────────
function pad2(n) {
  return String(n).padStart(2, "0");
}

function toUtcMs(y, m, d) {
  return Date.UTC(y, m - 1, d);
}

/** 오늘 날짜를 "YYYY-MM-DD" 문자열로 (문자열을 주면 그대로 사용) */
export function todayString(today = new Date()) {
  if (typeof today === "string") {
    const t = today.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
    const parsed = new Date(t);
    if (!Number.isNaN(parsed.getTime())) return todayString(parsed);
  }
  const d = today instanceof Date ? today : new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function isValidYmd(y, m, d) {
  if (!Number.isInteger(y) || y < 1900 || y > 2199) return false;
  if (!Number.isInteger(m) || m < 1 || m > 12) return false;
  if (!Number.isInteger(d) || d < 1 || d > 31) return false;
  const dt = new Date(toUtcMs(y, m, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function formatYmd(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function daysBetweenStrings(a, b) {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((toUtcMs(by, bm, bd) - toUtcMs(ay, am, ad)) / MS_PER_DAY);
}

/** "YYYY-MM-DD" 에 일수를 더한 날짜 */
export function addDays(dateStr, days) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(toUtcMs(y, m, d) + Number(days || 0) * MS_PER_DAY);
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** "YYYY-MM-DD" 에서 오늘까지 남은 일수 (지났으면 음수) */
export function diffFromToday(dateStr, today = new Date()) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return daysBetweenStrings(todayString(today), dateStr);
}

/**
 * 날짜 토큰 하나를 { y, m, d } 로 분해.
 * 연도가 없는 형태(12/31, 12월 31일)는 y: null 로 돌려줍니다.
 */
function tokenToParts(raw, { preferDmy = false } = {}) {
  const compact = String(raw).replace(/\s+/g, "");
  // 20261231
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(compact);
  if (m) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };

  const digits = String(raw).match(/\d+/g) || [];
  if (digits.length === 3) {
    const a = Number(digits[0]);
    const b = Number(digits[1]);
    const c = Number(digits[2]);
    // 영문 표기(BEST BEFORE / USE BY / EXP) + 두 자리 연도 조합은 유럽식 DD/MM/YY 우선
    if (preferDmy && digits[0].length <= 2 && digits[2].length === 2) {
      const yDmy = c + (c <= 69 ? 2000 : 1900);
      if (isValidYmd(yDmy, b, a)) return { y: yDmy, m: b, d: a };
    }
    let y = a;
    if (y < 100) y += y <= 69 ? 2000 : 1900; // 26.12.31 → 2026
    return { y, m: b, d: c };
  }
  if (digits.length === 2) {
    return { y: null, m: Number(digits[0]), d: Number(digits[1]) };
  }
  return null;
}

/**
 * 연도 없는 날짜(12/31 등)에 연도를 붙입니다.
 * 올해 날짜가 오늘보다 30일 넘게 지났으면 내년으로 봐요.
 *  (예: 오늘이 12월 25일일 때 "12/31" → 올해 12월 31일, "01/05" → 내년 1월 5일)
 */
function resolveDateParts(parts, today) {
  const todayStr = todayString(today);
  const [ty] = todayStr.split("-").map(Number);
  if (parts.y !== null) {
    if (!isValidYmd(parts.y, parts.m, parts.d)) return null;
    return formatYmd(parts.y, parts.m, parts.d);
  }
  let candidate = formatYmd(ty, parts.m, parts.d);
  if (!isValidYmd(ty, parts.m, parts.d)) return null;
  if (daysBetweenStrings(todayStr, candidate) < -30) {
    candidate = formatYmd(ty + 1, parts.m, parts.d);
    if (!isValidYmd(ty + 1, parts.m, parts.d)) return null;
  }
  return candidate;
}

/** 글자 하나(예: "2026.12.31", "26년 12월 31일", "12/31")를 "YYYY-MM-DD" 로 */
export function parseDateToken(raw, { today = new Date(), preferDmy = false } = {}) {
  const parts = tokenToParts(raw, { preferDmy });
  if (!parts) return null;
  return resolveDateParts(parts, today);
}

/** 글자 전체에서 날짜 토큰을 모두 찾습니다: [{ raw, date, index }] */
export function findDateTokens(text, { today = new Date() } = {}) {
  const out = [];
  const src = String(text || "");
  const re = makeDateRegex();
  let m;
  while ((m = re.exec(src)) !== null) {
    const date = parseDateToken(m[0], { today });
    if (date) out.push({ raw: m[0].replace(/\s+/g, " ").trim(), date, index: m.index });
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
}

// ── 기한 키워드 분류 ─────────────────────────────────────────
function classifyKeyword(raw) {
  const k = String(raw || "").replace(/\s+/g, "").toLowerCase();
  if (!k) return { label: null, weak: false };
  if (/제조|생산|포장|구입|구매|^mfg|^mfd|^prod|^pkd/.test(k)) return { label: "made", weak: false };
  if (/소비|사용|섭취|맛있게먹는날|useby|bestbefore|^exp/.test(k)) return { label: "use", weak: false };
  if (/유통|판매|품질유지/.test(k)) return { label: "sell", weak: false };
  if (k === "까지") return { label: null, weak: true };
  return { label: null, weak: false };
}

function findKeywords(line) {
  const out = [];
  const re = makeKeywordRegex();
  let m;
  while ((m = re.exec(line)) !== null) {
    const cls = classifyKeyword(m[0]);
    out.push({ raw: m[0], start: m.index, end: m.index + m[0].length, label: cls.label, weak: cls.weak });
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
}

/**
 * 글자에서 날짜 후보를 찾고, 같은 줄의 기한 키워드(앞쪽 우선)와 짝지어 줍니다.
 * 반환: [{ raw, date, index, line, label: "sell"|"use"|"made"|null, keyword, confidence }]
 */
export function extractDates(text, { today = new Date() } = {}) {
  const src = String(text || "");
  const lines = src.split(/\r?\n/);
  const out = [];
  let offset = 0;
  let prevTrailingKeyword = null; // 바로 윗줄 끝에 있던 키워드 (예: "소비기한" 줄 아래에 날짜만 있는 경우)

  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li];
    const lineStart = offset;
    offset += line.length + 1;

    const dateMatches = [];
    const dre = makeDateRegex();
    let dm;
    while ((dm = dre.exec(line)) !== null) {
      dateMatches.push({ raw: dm[0], start: dm.index, end: dm.index + dm[0].length });
      if (dm[0].length === 0) dre.lastIndex += 1;
    }
    const keywords = findKeywords(line);

    if (dateMatches.length === 0) {
      if (keywords.length > 0) {
        const last = keywords[keywords.length - 1];
        // 줄 끝쪽에 있는 키워드만 아랫줄 날짜의 제목으로 봅니다.
        prevTrailingKeyword = line.length - last.end <= 3 ? last : null;
      } else {
        prevTrailingKeyword = null;
      }
      continue;
    }

    for (const match of dateMatches) {
      // 1) 같은 줄에서 날짜보다 "앞"에 있는 가장 가까운 키워드
      let chosen = null;
      let chosenGap = Infinity;
      for (const kw of keywords) {
        if (kw.end <= match.start) {
          const gap = match.start - kw.end;
          if (gap <= 20 && gap < chosenGap) {
            chosen = kw;
            chosenGap = gap;
          }
        }
      }
      let usedPreviousLine = false;
      // 2) 앞쪽에 없으면 괄호 등으로 날짜 "뒤"에 붙은 키워드 (예: 2026.12.25(소비기한))
      if (!chosen) {
        let bestAfter = null;
        let bestAfterGap = Infinity;
        for (const kw of keywords) {
          if (kw.start >= match.end) {
            const gap = kw.start - match.end;
            if (gap <= 8 && gap < bestAfterGap) {
              bestAfter = kw;
              bestAfterGap = gap;
            }
          }
        }
        if (bestAfter) chosen = bestAfter;
      }
      // 3) 같은 줄에 없으면 윗줄 끝 키워드
      if (!chosen && prevTrailingKeyword) {
        chosen = prevTrailingKeyword;
        usedPreviousLine = true;
      }

      const preferDmy = Boolean(chosen && /best\s*before|use\s*by|^exp|^mfg|^mfd|^prod|^pkd/i.test(chosen.raw));
      const date = parseDateToken(match.raw, { today, preferDmy });
      if (!date) continue;

      let label = chosen ? chosen.label : null;
      let confidence = 0.3;
      let keyword = chosen ? chosen.raw.replace(/\s+/g, " ").trim() : null;
      if (chosen && label) confidence = usedPreviousLine ? 0.85 : 0.95 - Math.min(chosenGap, 20) * 0.002;
      else if (chosen && chosen.weak) confidence = 0.5;
      if (keyword === "까지") keyword = null;

      out.push({
        raw: match.raw.replace(/\s+/g, " ").trim(),
        date,
        index: lineStart + match.start,
        line: li,
        label,
        keyword,
        confidence,
      });
    }
    prevTrailingKeyword = null;
  }

  return out;
}

function bestCandidate(list, label) {
  const filtered = list.filter((c) => c.label === label);
  if (filtered.length === 0) return null;
  return filtered.reduce((best, cur) => {
    if (cur.confidence > best.confidence) return cur;
    if (cur.confidence === best.confidence && cur.index < best.index) return cur;
    return best;
  });
}

/**
 * 사진 속 글자에서 유통기한·소비기한을 골라 줍니다.
 *  - sellDate : '유통기한' 키워드가 붙은 날짜
 *  - useDate  : '소비기한' 키워드가 붙은 날짜
 *  - primary  : 날짜가 하나뿐일 때 추천 칸 (키워드가 없으면 defaultField, 기본 'use')
 *               '제조일' 날짜는 후보에서 제외해요.
 */
export function guessExpiry(text, { today = new Date(), defaultField = "use" } = {}) {
  const candidates = extractDates(text, { today });
  const usable = candidates.filter((c) => c.label !== "made");
  const sell = bestCandidate(usable, "sell");
  const use = bestCandidate(usable, "use");
  const made = bestCandidate(candidates, "made");
  const unlabeled = usable.filter((c) => c.label === null);

  let primary = null;
  if (sell && use) {
    // 두 기한을 모두 찾았어요 → 따로따로 채웁니다.
  } else if (sell) {
    primary = { field: "sell", date: sell.date, raw: sell.raw, keyword: sell.keyword };
  } else if (use) {
    primary = { field: "use", date: use.date, raw: use.raw, keyword: use.keyword };
  } else if (unlabeled.length > 0) {
    // 순서상 가장 먼저 나온 날짜를 고릅니다.
    const first = unlabeled.reduce((a, b) => (a.index <= b.index ? a : b));
    primary = { field: defaultField, date: first.date, raw: first.raw, keyword: null };
  }

  return {
    sellDate: sell ? sell.date : null,
    useDate: use ? use.date : null,
    madeDate: made ? made.date : null,
    primary,
    candidates,
  };
}

// ── 영수증 파싱 ──────────────────────────────────────────────
const RECEIPT_SKIP_PATTERNS = [
  /합\s*계/, /총\s*액/, /총\s*매출/, /총\s*금액/, /총\s*수량/, /총\s*합/,
  /결\s*제/, /결\s*재/, /카\s*드/, /현\s*금/, /거\s*스\s*름/, /받을\s*금액/, /받은\s*금액/, /내실\s*금액/,
  /부\s*가\s*세/, /세\s*액/, /포\s*인\s*트/, /적\s*립/, /할\s*인/, /쿠\s*폰/, /클리어런스/,
  /전\s*화/, /TEL/i, /사업자/, /대\s*표/, /주\s*소/, /매\s*장/, /영\s*수\s*증/, /바\s*코\s*드/,
  /승\s*인/, /거\s*래/, /일\s*시/, /계\s*산/, /면\s*세/, /물품\s*가액/, /공급\s*가액/, /봉\s*사\s*료/,
  /가\s*맹/, /단\s*말\s*번/, /단\s*말/, /판\s*매\s*원/, /운\s*영\s*자/, /문\s*의/, /교\s*환/, /환\s*불/, /반\s*품/,
  /신\s*용/, /체\s*크/, /할\s*부/, /개\s*월/, /금\s*액/, /수\s*량/, /단\s*가/, /품\s*명/, /품\s*목/,
  /상\s*품\s*명/, /감\s*사\s*합/, /안\s*녕/, /고\s*객/, /회\s*원/, /배\s*달/, /주\s*문\s*번\s*호/,
  /포\s*장\s*비/, /봉\s*투\s*값/, /전\s*표/, /선\s*불/, /후\s*불/, /잔\s*액/, /예\s*치\s*금/, /현\s*금\s*영\s*수/,
];

const PHONE_RE = /(?:\d{2,3}[-)\s]?\d{3,4}[-]\d{4})/;
const BIZ_RE = /\d{3}-\d{2}-\d{5}/;
const CARD_RE = /(?:\d{4}[-\s*]\d{2,4}[-\s*]?\*{0,4}[-\s*]\d{0,4})|(?:\d{4}[-\s]\*{4}[-\s]\*{4}[-\s]\d{4})/;
const BARCODE_RE = /^\d{8,}$/;
const SEPARATOR_RE = /^[-=_*~.\s|+]+$/;
const TIME_RE = /\d{1,2}:\d{2}/;

function normalizeLine(line) {
  return String(line || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 영수증에서 품목이 아닌 줄(합계·결제·카드·전화·날짜 등)인지 판별 */
export function isNonItemLine(rawLine) {
  const line = normalizeLine(rawLine);
  if (!line) return true;
  if (SEPARATOR_RE.test(line)) return true;
  if (!/[가-힣A-Za-z]{2,}/.test(line)) return true; // 한글/영문이 거의 없는 줄
  if (RECEIPT_SKIP_PATTERNS.some((re) => re.test(line))) return true;
  if (BIZ_RE.test(line)) return true;
  if (PHONE_RE.test(line)) return true;
  if (CARD_RE.test(line)) return true;
  if (BARCODE_RE.test(line)) return true;
  if (/^\[?\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}/.test(line)) return true; // 날짜로 시작하는 줄
  if (/^\[?\d{1,2}[.\-/]\d{1,2}\s+\d{1,2}:\d{2}/.test(line)) return true;
  if (TIME_RE.test(line) && line.length <= 24) return true;
  if (/^[\d\s\-()#*]+$/.test(line)) return true;
  return false;
}

const NUM_TOKEN_RE = /(?<![\dA-Za-z가-힣])-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\s*원)?(?![\dA-Za-z가-힣])/g;
const QTY_RE = /(?:[xX×]\s*(\d{1,3})(?![\dA-Za-z가-힣])|(?<![\dA-Za-z가-힣])(\d{1,3})\s*(?:개|입|ea|EA|pack|pk)(?![A-Za-z가-힣]))/;

function numberTokens(line) {
  const out = [];
  const re = new RegExp(NUM_TOKEN_RE.source, "g");
  let m;
  while ((m = re.exec(line)) !== null) {
    const raw = m[0];
    const hasWon = /원\s*$/.test(raw);
    const value = Number(raw.replace(/[^\d-]/g, ""));
    if (!Number.isFinite(value)) continue;
    out.push({ raw, value, hasWon, index: m.index, end: m.index + raw.length });
  }
  return out;
}

function isPriceToken(t) {
  return t.value > 0 && (t.value >= 100 || t.hasWon);
}

function parseQty(line) {
  const m = QTY_RE.exec(line);
  if (!m) return null;
  const n = Number(m[1] || m[2]);
  if (!Number.isFinite(n) || n <= 0 || n > 999) return null;
  return `${n}개`;
}

function stripPrefix(line) {
  let s = line.replace(/^[\s*·•ㆍ\-–—]+/, "");
  // "01. ", "001) ", "[12] ", "#12 ", "No.12 " 같은 품목 번호
  for (let i = 0; i < 3; i += 1) {
    const next = s
      .replace(/^\[\s*\d{1,4}\s*\]\s*/, "")
      .replace(/^(?:No\.?\s*)?\d{1,3}\s*[.)]\s+/i, "")
      .replace(/^#\s*\d{1,3}\s+/, "");
    if (next === s) break;
    s = next;
  }
  return s;
}

function stripTrailingAmount(s) {
  return s
    .replace(/[\s,:]*\d{1,3}(?:,\d{3})+\s*원?\s*$/, "") // 2,980 / 12,900원
    .replace(/[\s,:]*(?<![\d,])\d{3,}\s*원?\s*$/, "") // 2980 / 5000원
    .replace(/[\s,:]*\d{1,4}\s*원\s*$/, ""); // 50원
}

/**
 * 영수증 한 줄에서 품목을 해석합니다.
 * 숫자가 하나도 없으면 hasSignal: false (다음 줄에 금액이 있는지 확인용).
 * 반환: { name, price, qty, raw, hasSignal } 또는 null
 */
export function parseReceiptLine(rawLine) {
  const line = normalizeLine(rawLine);
  if (!line || isNonItemLine(line)) return null;

  let s = stripPrefix(line);
  // 끝에 붙은 [과세]/[면세] 같은 표시는 금액을 떼기 전에 먼저 정리
  s = s.replace(/\s*[\[(](?:과세|면세|세과세|포장|음식)[\])]\s*$/g, "").trim();
  const tokens = numberTokens(s);
  const qty = parseQty(s);
  const priceTokens = tokens.filter(isPriceToken);
  const price = priceTokens.length > 0 ? priceTokens[priceTokens.length - 1] : null;
  const hasSignal = Boolean(price) || Boolean(qty) || /[xX×]\s*\d|\d\s*(?:개|입)/.test(line);

  // 1) 끝에 붙은 수량 표시("1개", "x2") 떼기
  let name = s;
  for (let i = 0; i < 3; i += 1) {
    const before = name;
    name = name.replace(/[\s,]*[xX×]\s*\d{1,3}\s*$/, "");
    name = name.replace(/[\s,]*\d{1,3}\s*(?:개|입|ea|EA|pack|pk)\s*$/, "");
    if (name === before) break;
  }
  // 2) 끝에 붙은 금액(1,000 / 2,980 / 500원) 떼기 — 최대 3번 (단가+금액이 둘 다 있는 경우)
  for (let i = 0; i < 3; i += 1) {
    const before = name;
    name = stripTrailingAmount(name);
    if (name === before) break;
  }
  // 3) 금액을 뗀 뒤 남은 수량 열 숫자 하나("우유 1L 1 2,980" → "우유 1L")
  if (price) name = name.replace(/\s+\d{1,2}\s*$/, "");
  // 4) 끝에 붙은 구두점 정리
  name = name
    .replace(/[\s,:\-–—]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (name.length < 2 || !/[가-힣A-Za-z]{2,}/.test(name)) return null;
  if (name.length > 40) name = name.slice(0, 40).trim();

  return { name, price: price ? price.value : null, qty, raw: line, hasSignal };
}

function isAmountOnlyLine(line) {
  const s = normalizeLine(line);
  if (!s) return false;
  if (!/^[\d,\s원개입xX×]+$/.test(s)) return false;
  const tokens = numberTokens(s);
  return tokens.some((t) => isPriceToken(t));
}

/**
 * 영수증 글자 전체를 품목 목록으로 바꿉니다.
 * 반환: { items: [{ name, price, qty, raw }], ignored: [줄...], purchaseDate: "YYYY-MM-DD"|null }
 */
export function parseReceiptText(text, { today = new Date() } = {}) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim());

  const items = [];
  const ignored = [];
  let purchaseDate = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;

    if (purchaseDate === null) {
      const firstDate = findDateTokens(line, { today })[0];
      // 타임스탬프(예: 2026-12-25 14:32)나 목록 첫머리 날짜만 구입일로 사용
      if (firstDate) purchaseDate = firstDate.date;
    }

    if (SEPARATOR_RE.test(line)) continue;
    if (isNonItemLine(line)) {
      ignored.push(line);
      continue;
    }

    const parsed = parseReceiptLine(line);
    if (!parsed) {
      ignored.push(line);
      continue;
    }

    if (!parsed.hasSignal) {
      // 품목명만 있는 줄 + 바로 다음 줄이 금액뿐인 경우 합치기
      const next = lines[i + 1] || "";
      if (isAmountOnlyLine(next)) {
        const tokens = numberTokens(next).filter(isPriceToken);
        const price = tokens.length > 0 ? tokens[tokens.length - 1].value : null;
        items.push({ name: parsed.name, price, qty: parseQty(next) || parsed.qty || null, raw: `${line} / ${next}` });
        i += 1;
        continue;
      }
      ignored.push(line);
      continue;
    }

    items.push({ name: parsed.name, price: parsed.price, qty: parsed.qty || null, raw: line });
  }

  return { items, ignored, purchaseDate };
}

// ── 보관 위치 추천 & 프리셋 매칭 ─────────────────────────────
const FROZEN_RE = /냉동|아이스크림|만두|돈까스|냉면|피자|떡볶이떡|떡국떡|새우|오징어|조개|베이컨|소시지|너겟|핫도그|아이스바|빙수|냉초밥|냉동식품/;
const ROOM_RE = /라면|컵라면|국수|당면|과자|칩|초코|쵸코|사탕|껌|쿠키|식빵|통조림|캔|참치|즉석밥|햇반|쌀|잡곡|김|미역|다시마|견과|아몬드|호두|땅콩|커피|차|설탕|소금|간장|된장|고추장|참기름|식용유|꿀|잼|시리얼|오트밀|분말|스프|소스|마요네즈|케첩|식초|생수|음료|주스|콜라|사이다|맥주|소주|양파|감자|고구마|마늘|생강|바나나|귤/;

/** 품목 이름으로 보관 위치(냉장/냉동/실온)를 추천 */
export function guessStorage(name) {
  const s = String(name || "");
  if (FROZEN_RE.test(s)) return "냉동";
  if (ROOM_RE.test(s)) return "실온";
  return "냉장";
}

/**
 * 글자에서 자주 사는 품목 프리셋을 찾습니다.
 * presets: [{ name, aliases?, ... }] — 가장 긴 이름/별칭이 일치하는 것을 고릅니다.
 */
export function findMatchingPreset(text, presets = []) {
  const hay = String(text || "").replace(/\s+/g, " ").toLowerCase();
  if (!hay) return null;
  let best = null;
  let bestLen = 0;
  for (const p of presets) {
    const keys = [p.name, ...(p.aliases || [])].filter(Boolean);
    for (const k of keys) {
      const key = String(k).replace(/\s+/g, " ").toLowerCase();
      if (key.length > bestLen && hay.includes(key)) {
        best = p;
        bestLen = key.length;
      }
    }
  }
  return best;
}

/**
 * 상품 사진 글자에서 품목 이름 후보를 찾습니다 (프리셋 이름이 들어간 줄 중
 * 기한·날짜 설명이 아닌 줄). 없으면 null.
 */
export function suggestNameFromText(text, presets = []) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  for (const line of lines) {
    const p = findMatchingPreset(line, presets);
    if (!p) continue;
    if (/기한|까지|제조|생산|포장|유통|소비|사용|EXP|USE\s*BY|BEST\s*BEFORE/i.test(line)) continue;
    let name = line.replace(/^[\s*·•ㆍ\-–—]+/, "").replace(/[\d,]{3,}\s*원?$/, "").trim();
    if (name.length > 30) name = name.slice(0, 30).trim();
    if (name.length >= 2 && /[가-힣A-Za-z]{2,}/.test(name)) return name;
  }
  return null;
}
