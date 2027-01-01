// ─────────────────────────────────────────────────────────────
//  버리기전 — 냉장·냉동·실온 식품 유통기한·소비기한 관리
//  · 모든 품목은 이 기기(localStorage)에만 저장됩니다.
//  · 사진을 찍으면 자동 글자 인식(OCR)으로 날짜·영수증 품목을 채웁니다.
//  · OCR 설정이 비어 있어도 사진 첨부·원탭 추가·직접 입력·글자 붙여넣기(데모)는
//    모두 정상 동작합니다.
// ─────────────────────────────────────────────────────────────
import { PRESETS } from "./presets.js";
import {
  addDays,
  diffFromToday,
  findMatchingPreset,
  guessExpiry,
  guessStorage,
  parseReceiptText,
  suggestNameFromText,
  todayString,
} from "./parser.js";
import { OCR_SOON_MESSAGE, isOcrConfigured, recognizeImage } from "./ocr.js";

const PREFIX = "before_trash_item_";
const SEED_FLAG = "before_trash_seeded_v1";

// ── 상태 ──────────────────────────────────────────────────────
let currentFilter = "all";
let editingId = null;
let currentPhoto = "";
let autoDefaults = { sell: null, use: null }; // 새 품목 시트가 자동으로 채워 둔 기본 날짜(사진 인식 시 안 쓴 칸을 비우기 위함)
let receiptPhoto = "";
let receiptRows = [];
let receiptBaseDate = todayString();
let itemOcrBusy = false;
let receiptOcrBusy = false;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

// ── 공통 도우미 ───────────────────────────────────────────────
function showToast(msg, ms = 2200) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

function newId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function svgUse(symbolId, size) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "glyph");
  svg.setAttribute("aria-hidden", "true");
  if (size) {
    svg.style.width = `${size}px`;
    svg.style.height = `${size}px`;
  }
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#${symbolId}`);
  svg.appendChild(use);
  return svg;
}

function todayStr() {
  return todayString(new Date());
}

function shortDday(d) {
  if (d === null) return "";
  if (d < 0) return `D+${Math.abs(d)} 지남`;
  if (d === 0) return "오늘까지";
  return `D-${d}`;
}

function ddayTone(d) {
  if (d === null) return "neutral";
  if (d <= 1) return "red";
  if (d <= 3) return "amber";
  return "green";
}

function storageIcon(storage) {
  if (storage === "냉동") return "glyph-snow";
  if (storage === "실온") return "glyph-sun";
  return "glyph-fridge";
}

// ── 저장소 ────────────────────────────────────────────────────
function loadItems() {
  const out = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX)) {
      try {
        const obj = JSON.parse(localStorage.getItem(k));
        if (obj && obj.id) out.push(obj);
      } catch (e) {
        // 깨진 값은 무시
      }
    }
  }
  return out;
}

function saveItem(obj) {
  try {
    localStorage.setItem(PREFIX + obj.id, JSON.stringify(obj));
    return true;
  } catch (e) {
    showToast("저장 공간이 부족해요. 사진이 큰 품목을 정리해 주세요");
    return false;
  }
}

function removeItem(id) {
  localStorage.removeItem(PREFIX + id);
}

function minDiff(it) {
  const vals = [diffFromToday(it.sellDate), diffFromToday(it.useDate)].filter((v) => v !== null);
  return vals.length ? Math.min(...vals) : Infinity;
}

function isUrgentItem(it) {
  const sd = diffFromToday(it.sellDate);
  const ud = diffFromToday(it.useDate);
  return (sd !== null && sd <= 3) || (ud !== null && ud <= 3);
}

function seedIfFirstRun() {
  if (localStorage.getItem(SEED_FLAG)) return;
  if (loadItems().length > 0) return;
  const t = todayStr();
  const samples = [
    { id: "sample_bread", name: "식빵", storage: "실온", qty: "1봉", sellDate: t, useDate: addDays(t, 3), note: "예시 · 남은 건 냉동 보관", photo: "", source: "sample" },
    { id: "sample_milk", name: "서울우유", storage: "냉장", qty: "1L", sellDate: addDays(t, 1), useDate: addDays(t, 7), note: "예시 · 미개봉 기준", photo: "", source: "sample" },
    { id: "sample_tofu", name: "부침두부", storage: "냉장", qty: "1모", sellDate: addDays(t, 2), useDate: addDays(t, 8), note: "예시 · 찌개용 추천", photo: "", source: "sample" },
    { id: "sample_zucchini", name: "애호박", storage: "냉장", qty: "1개", sellDate: addDays(t, 3), useDate: addDays(t, 7), note: "예시 · 된장찌개 재료", photo: "", source: "sample" },
    { id: "sample_egg", name: "특란 10구", storage: "냉장", qty: "10구", sellDate: addDays(t, 10), useDate: addDays(t, 28), note: "예시", photo: "", source: "sample" },
    { id: "sample_pork", name: "냉동 삼겹살", storage: "냉동", qty: "500g", sellDate: addDays(t, 25), useDate: addDays(t, 75), note: "예시 · 소분 보관", photo: "", source: "sample" },
    { id: "sample_ramen", name: "라면 5입", storage: "실온", qty: "1봉", sellDate: addDays(t, 30), useDate: addDays(t, 60), note: "예시 · 실온 보관", photo: "", source: "sample" },
  ];
  samples.forEach(saveItem);
  localStorage.setItem(SEED_FLAG, "1");
}

// ── 요약(히어로) ──────────────────────────────────────────────
function renderSummary(items) {
  let sellUrgent = 0;
  let useUrgent = 0;
  let urgentTotal = 0;
  items.forEach((it) => {
    const sd = diffFromToday(it.sellDate);
    const ud = diffFromToday(it.useDate);
    const sU = sd !== null && sd <= 3;
    const uU = ud !== null && ud <= 3;
    if (sU) sellUrgent += 1;
    if (uU) useUrgent += 1;
    if (sU || uU) urgentTotal += 1;
  });
  $("urgentCount").textContent = String(urgentTotal);
  $("sellUrgent").textContent = String(sellUrgent);
  $("useUrgent").textContent = String(useUrgent);
  $("totalCount").textContent = String(items.length);
  const [, m, d] = todayStr().split("-").map(Number);
  $("heroPill").textContent = `${m}월 ${d}일 기준`;
}

// ── 목록 렌더 ─────────────────────────────────────────────────
function renderList() {
  const items = loadItems();
  renderSummary(items);

  const q = $("searchInput").value.trim().toLowerCase();
  const filtered = items.filter((it) => {
    if (q && !String(it.name || "").toLowerCase().includes(q) && !String(it.note || "").toLowerCase().includes(q)) return false;
    if (currentFilter === "all") return true;
    if (currentFilter === "urgent") return isUrgentItem(it);
    return it.storage === currentFilter;
  });

  filtered.sort((a, b) => {
    const am = minDiff(a);
    const bm = minDiff(b);
    if (am !== bm) return am - bm;
    return String(a.name || "").localeCompare(String(b.name || ""), "ko");
  });

  const label = filtered.length === items.length
    ? `${items.length}개 품목`
    : `${filtered.length}개 품목 (전체 ${items.length}개)`;
  $("listCountLabel").textContent = label;

  const listEl = $("itemList");
  listEl.innerHTML = "";
  if (filtered.length === 0) {
    const empty = el(
      "div",
      "empty",
      q || currentFilter !== "all"
        ? "조건에 맞는 품목이 없어요."
        : "아직 등록된 품목이 없어요. 위에서 영수증을 찍거나 자주 사는 품목을 눌러 추가해 보세요."
    );
    listEl.appendChild(empty);
    return;
  }

  filtered.forEach((it) => {
    const sd = diffFromToday(it.sellDate);
    const ud = diffFromToday(it.useDate);
    const btn = el("button", "item-row");
    btn.type = "button";
    btn.dataset.id = it.id;

    if (it.photo) {
      const img = document.createElement("img");
      img.className = "item-thumb";
      img.src = it.photo;
      img.alt = "";
      btn.appendChild(img);
    } else {
      const thumb = el("span", "item-thumb");
      thumb.appendChild(svgUse(storageIcon(it.storage)));
      btn.appendChild(thumb);
    }

    const main = el("div", "item-main");
    const head = el("div", "item-head");
    head.appendChild(el("span", "item-name", it.name));
    head.appendChild(el("span", "item-meta", `${it.storage || "냉장"} · ${it.qty || "1개"}`));
    main.appendChild(head);

    const badges = el("div", "badges");
    if (it.sellDate) {
      const b = el("span", `badge ${ddayTone(sd)}`, `유통 ${shortDday(sd)}`);
      badges.appendChild(b);
    }
    if (it.useDate) {
      const b = el("span", `badge ${ddayTone(ud)}`, `소비 ${shortDday(ud)}`);
      badges.appendChild(b);
    }
    if (!it.sellDate && !it.useDate) {
      badges.appendChild(el("span", "badge neutral", "기한 미입력"));
    }
    main.appendChild(badges);

    if (it.note) main.appendChild(el("div", "item-note", it.note));
    btn.appendChild(main);

    const camBtn = el("span", "item-cam-btn", "📷");
    camBtn.setAttribute("role", "button");
    camBtn.setAttribute("aria-label", `${it.name} 기한 사진 찍기`);
    camBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startSeqScan([it]);
    });
    btn.appendChild(camBtn);

    btn.addEventListener("click", () => openItemModal(it, null, false));
    listEl.appendChild(btn);
  });
}

// ── 프리셋(원탭 등록) ─────────────────────────────────────────
function renderPresets() {
  const strip = $("presetStrip");
  strip.innerHTML = "";
  PRESETS.forEach((p) => {
    const btn = el("button", "preset-chip");
    btn.type = "button";
    btn.dataset.preset = p.id;
    btn.appendChild(el("span", "plus", "+"));
    btn.appendChild(el("span", "", p.name));
    btn.addEventListener("click", () => quickAddPreset(p));
    strip.appendChild(btn);
  });
}

function quickAddPreset(p) {
  const t = todayStr();
  const sellDate = addDays(t, p.sellDays);
  const useDate = addDays(sellDate, p.useExtra);
  const item = {
    id: newId(),
    name: p.name,
    storage: p.storage,
    qty: p.qty,
    sellDate,
    useDate,
    note: "",
    photo: "",
    source: "preset",
    updatedAt: Date.now(),
  };
  saveItem(item);
  renderList();
  showToast(`${p.name} 추가 · ${p.storage} · 소비 ${shortDday(diffFromToday(useDate))}`);
}

// ── OCR 상태 표시 도우미 ──────────────────────────────────────
function setItemOcrStatus(text, kind) {
  const node = $("itemOcrStatus");
  node.textContent = text;
  node.className = `ocr-status${kind ? " " + kind : ""}`;
}

function setReceiptOcrStatus(text, kind) {
  const node = $("receiptOcrStatus");
  node.textContent = text;
  node.className = `ocr-status${kind ? " " + kind : ""}`;
}

function showDetails(wrapId, textId, text) {
  const wrap = $(wrapId);
  $(textId).textContent = text || "";
  wrap.style.display = text ? "block" : "none";
  wrap.open = false;
}

function showItemPaste(show) {
  $("itemOcrPasteWrap").style.display = show ? "flex" : "none";
}

function showReceiptPaste(show) {
  $("receiptPasteWrap").style.display = show ? "flex" : "none";
}

function renderOcrHint() {
  const node = $("ocrReadyHint");
  node.innerHTML = "";
  node.className = isOcrConfigured() ? "ocr-hint" : "ocr-hint soon";
  node.appendChild(svgUse(isOcrConfigured() ? "glyph-check" : "glyph-clock", 15));
  const span = document.createElement("span");
  const b = document.createElement("b");
  if (isOcrConfigured()) {
    b.textContent = "자동 인식 준비 완료";
    span.appendChild(b);
    span.appendChild(document.createTextNode(" — 사진 속 날짜와 영수증 품목을 읽어 드려요."));
  } else {
    b.textContent = OCR_SOON_MESSAGE;
    span.appendChild(b);
    span.appendChild(document.createTextNode(" — 사진 첨부·원탭 추가·글자 붙여넣기로 지금도 날짜를 찾아요."));
  }
  node.appendChild(span);
}

// ── 사진 줄이기 (미리보기용 작은 이미지) ───────────────────────
function resizeImage(file, maxSize = 320, quality = 0.72) {
  return new Promise((resolve) => {
    if (!file) {
      resolve("");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const iw = img.width || 1;
          const ih = img.height || 1;
          const scale = Math.min(1, maxSize / Math.max(iw, ih));
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(iw * scale));
          c.height = Math.max(1, Math.round(ih * scale));
          const ctx = c.getContext("2d");
          if (!ctx) {
            resolve("");
            return;
          }
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", quality));
        } catch (e) {
          resolve("");
        }
      };
      img.onerror = () => resolve("");
      img.src = reader.result;
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

function renderPhotoBox(boxId, dataUrl, fallbackGlyph) {
  const box = $(boxId);
  box.innerHTML = "";
  if (dataUrl) {
    const img = document.createElement("img");
    img.src = dataUrl;
    img.alt = "";
    box.appendChild(img);
  } else {
    box.appendChild(svgUse(`glyph-${fallbackGlyph}`));
  }
}

// ── 품목 추가/수정 시트 ───────────────────────────────────────
function getStorageSeg() {
  const active = $("fStorageSeg").querySelector(".seg-btn.active");
  return active ? active.dataset.val : "냉장";
}

function setStorageSeg(val) {
  $("fStorageSeg").querySelectorAll(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.val === val);
    b.setAttribute("aria-pressed", b.dataset.val === val ? "true" : "false");
  });
}

function updateTipForName() {
  const name = $("fName").value.trim();
  const box = $("tipBox");
  const preset = name ? findMatchingPreset(name, PRESETS) : null;
  if (preset) {
    box.style.display = "block";
    box.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = `보관 팁 · ${preset.name}`;
    box.appendChild(strong);
    box.appendChild(document.createElement("br"));
    box.appendChild(document.createTextNode(preset.tip));
  } else {
    box.style.display = "none";
    box.innerHTML = "";
  }
}

function resetItemOcrUi() {
  $("itemOcrDateRow").style.display = "none";
  $("itemOcrDateRow").innerHTML = "";
  showDetails("itemOcrTextWrap", "itemOcrText", "");
  $("itemOcrPasteInput").value = "";
  if (isOcrConfigured()) {
    setItemOcrStatus("사진을 찍으면 기한 날짜를 자동으로 찾아 드려요.", "");
    showItemPaste(false);
  } else {
    setItemOcrStatus(
      `${OCR_SOON_MESSAGE} — 사진은 첨부해 둘 수 있고, 사진 속 글자를 아래에 붙여넣으면 지금도 날짜를 찾아 드려요.`,
      "warn"
    );
    showItemPaste(true);
  }
}

function openItemModal(item, preset, triggerCamera = false) {
  editingId = item ? item.id : null;
  currentPhoto = item ? item.photo || "" : "";
  $("itemModalTitle").textContent = item ? "품목 수정" : "품목 추가";
  $("editExtraActions").style.display = item ? "flex" : "none";
  $("fSellHint").textContent = "";

  const t = todayStr();
  if (item) {
    autoDefaults = { sell: null, use: null };
    $("fName").value = item.name || "";
    setStorageSeg(item.storage || "냉장");
    $("fQty").value = item.qty || "1개";
    $("fSell").value = item.sellDate || "";
    $("fUse").value = item.useDate || "";
    $("fNote").value = item.note || "";
  } else if (preset) {
    const sd = addDays(t, preset.sellDays);
    const ud = addDays(sd, preset.useExtra);
    autoDefaults = { sell: sd, use: ud };
    $("fName").value = preset.name;
    setStorageSeg(preset.storage);
    $("fQty").value = preset.qty;
    $("fSell").value = sd;
    $("fUse").value = ud;
    $("fNote").value = "";
  } else {
    const sd = addDays(t, 7);
    const ud = addDays(t, 14);
    autoDefaults = { sell: sd, use: ud };
    $("fName").value = "";
    setStorageSeg("냉장");
    $("fQty").value = "1개";
    $("fSell").value = sd;
    $("fUse").value = ud;
    $("fNote").value = "";
  }

  updateTipForName();
  renderPhotoBox("itemPhotoBox", currentPhoto, "camera");
  resetItemOcrUi();
  $("itemModal").classList.add("open");
  $("itemModal").setAttribute("aria-hidden", "false");

  if (triggerCamera) {
    setTimeout(() => $("itemPhotoCamera").click(), 120);
  }
}

function closeItemModal() {
  $("itemModal").classList.remove("open");
  $("itemModal").setAttribute("aria-hidden", "true");
}

function renderItemOcrDateRow(date, activeField) {
  const row = $("itemOcrDateRow");
  row.innerHTML = "";
  row.appendChild(el("span", "ocr-date-label", `찾은 날짜 ${date}`));
  [["sell", "유통기한"], ["use", "소비기한"]].forEach(([val, txt]) => {
    const b = el("button", `toggle-chip${val === activeField ? " active" : ""}`, txt);
    b.type = "button";
    b.dataset.field = val;
    b.addEventListener("click", () => moveDetectedDate(date, val));
    row.appendChild(b);
  });
  row.style.display = "flex";
}

function moveDetectedDate(date, field) {
  if (field === "sell") {
    if ($("fUse").value === date) $("fUse").value = "";
    $("fSell").value = date;
  } else {
    if ($("fSell").value === date) $("fSell").value = "";
    $("fUse").value = date;
  }
  renderItemOcrDateRow(date, field);
  setItemOcrStatus(`${date} 날짜를 ${field === "sell" ? "유통기한" : "소비기한"} 칸에 넣었어요.`, "ok");
}

/**
 * 글자(OCR 결과 또는 붙여넣은 글자)에서 날짜를 찾아 품목 시트에 채웁니다.
 */
function applyItemOcrText(text) {
  const res = guessExpiry(text, { today: todayStr() });
  showDetails("itemOcrTextWrap", "itemOcrText", text);

  // 품목 이름이 비어 있으면 글자에서 이름 후보 찾기
  if (!$("fName").value.trim()) {
    const p = findMatchingPreset(text, PRESETS);
    const guess = suggestNameFromText(text, PRESETS) || (p ? p.name : "");
    if (guess) {
      $("fName").value = guess;
      if (p) {
        setStorageSeg(p.storage);
        if (!$("fQty").value.trim() || $("fQty").value === "1개") $("fQty").value = p.qty;
      }
      updateTipForName();
    }
  }

  const sellFound = Boolean(res.sellDate);
  const useFound = Boolean(res.useDate);
  if (sellFound) $("fSell").value = res.sellDate;
  if (useFound) $("fUse").value = res.useDate;

  // 사진·글자에서 찾은 날짜가 있으면, 쓰지 않은 칸에 남아 있던 "자동 기본 날짜"는 비웁니다.
  if (sellFound || useFound || res.primary) {
    if (!sellFound && autoDefaults.sell && $("fSell").value === autoDefaults.sell) $("fSell").value = "";
    if (!useFound && autoDefaults.use && $("fUse").value === autoDefaults.use) $("fUse").value = "";
  }

  if (sellFound && useFound) {
    $("itemOcrDateRow").style.display = "none";
    setItemOcrStatus(`유통기한 ${res.sellDate} · 소비기한 ${res.useDate} — 두 날짜를 찾아서 채웠어요.`, "ok");
    showItemPaste(false);
    return;
  }

  if (res.primary) {
    const { field, date } = res.primary;
    if (field === "sell") {
      if ($("fUse").value === date) $("fUse").value = "";
      $("fSell").value = date;
    } else {
      if ($("fSell").value === date) $("fSell").value = "";
      $("fUse").value = date;
    }
    renderItemOcrDateRow(date, field);
    const where = field === "sell" ? "유통기한" : "소비기한";
    const labeled = res.primary.keyword ? `'${res.primary.keyword}' 글자 근처의 ` : "";
    setItemOcrStatus(`${labeled}날짜 ${date}을(를) 찾아 ${where} 칸에 넣었어요. 다르면 아래에서 바꿔 주세요.`, "ok");
    showItemPaste(false);
    return;
  }

  if (res.madeDate) {
    const row = $("itemOcrDateRow");
    row.style.display = "flex";
    row.innerHTML = "";
    const opts = [
      { label: "+1개월", days: 30 },
      { label: "+3개월", days: 90 },
      { label: "+6개월", days: 180 },
      { label: "+1년", days: 365 },
    ];
    for (const o of opts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day-btn";
      btn.textContent = o.label;
      btn.addEventListener("click", () => {
        const calc = addDays(res.madeDate, o.days);
        $("fUse").value = calc;
        setItemOcrStatus(`제조일 ${res.madeDate} 기준 ${o.label} → 소비기한 ${calc}로 넣었어요.`, "ok");
        showToast(`소비기한 ${calc} 자동 입력`);
      });
      row.appendChild(btn);
    }
    setItemOcrStatus(`제조일 ${res.madeDate}만 적혀 있어요. 아래 버튼으로 소비기한을 바로 계산해 넣으세요.`, "warn");
    showItemPaste(false);
    return;
  }

  $("itemOcrDateRow").style.display = "none";
  setItemOcrStatus("글자에서 날짜를 찾지 못했어요. 직접 입력하거나, 아래에 글자를 붙여넣어 보세요.", "warn");
  showItemPaste(true);
}

function itemSampleText() {
  const d = addDays(todayStr(), 5).replace(/-/g, ".");
  return `서울우유 1L\n소비기한 ${d}까지`;
}

async function handleItemPhoto(file) {
  if (!file || itemOcrBusy) return;
  currentPhoto = await resizeImage(file, 320);
  renderPhotoBox("itemPhotoBox", currentPhoto, "camera");

  if (!isOcrConfigured()) {
    setItemOcrStatus(
      `${OCR_SOON_MESSAGE} — 사진은 첨부했어요. 아래에 사진 속 글자를 붙여넣으면 날짜를 바로 찾아 드려요.`,
      "warn"
    );
    showItemPaste(true);
    showToast("자동 인식 준비 중 — 사진을 첨부했어요");
    return;
  }

  itemOcrBusy = true;
  setItemOcrStatus("사진에서 글자를 읽고 있어요...", "");
  let res;
  try {
    res = await recognizeImage(file, { mode: "date" });
  } catch (e) {
    res = { ok: false, code: "network", message: "인터넷 연결을 확인해 주세요. 연결이 안 되면 아래에 글자를 붙여넣어도 돼요." };
  }
  itemOcrBusy = false;

  if (!res.ok) {
    setItemOcrStatus(res.message, res.code === "no_text" ? "warn" : "error");
    showItemPaste(true);
    showToast(res.code === "no_text" ? "글자를 찾지 못했어요" : "자동 인식이 안 됐어요 — 글자를 붙여넣어도 돼요");
    return;
  }
  applyItemOcrText(res.text);
}

function saveItemFromForm() {
  const name = $("fName").value.trim();
  if (!name) {
    showToast("품목 이름을 입력해 주세요");
    $("fName").focus();
    return;
  }
  const id = editingId || newId();
  const wasEditing = Boolean(editingId);
  saveItem({
    id,
    name,
    storage: getStorageSeg(),
    qty: $("fQty").value.trim() || "1개",
    sellDate: $("fSell").value,
    useDate: $("fUse").value,
    note: $("fNote").value.trim(),
    photo: currentPhoto,
    source: wasEditing ? "edited" : "manual",
    updatedAt: Date.now(),
  });
  closeItemModal();
  renderList();
  showToast(wasEditing ? "수정했어요" : `${name} 추가했어요`);
}

function deleteEditingItem() {
  if (!editingId) return;
  removeItem(editingId);
  closeItemModal();
  renderList();
  showToast("삭제했어요 (소비 완료)");
}

// ── 영수증 일괄 등록 시트 ─────────────────────────────────────
function defaultRow(name = "") {
  const t = todayStr();
  const sellDate = addDays(t, 7);
  return {
    checked: true,
    name,
    storage: "냉장",
    qty: "1개",
    sellDate,
    useDate: addDays(sellDate, 7),
    price: null,
  };
}

function rowDefaultsForName(name, baseDate) {
  const preset = findMatchingPreset(name, PRESETS);
  const explicitFrozen = /냉동/.test(name);
  const storage = explicitFrozen ? "냉동" : preset ? preset.storage : guessStorage(name);
  let sellDays = preset ? preset.sellDays : 7;
  let useExtra = preset ? preset.useExtra : 7;
  if (storage === "냉동" && (!preset || preset.storage !== "냉동")) {
    sellDays = 30;
    useExtra = 90;
  }
  const sellDate = addDays(baseDate, sellDays);
  const useDate = addDays(sellDate, useExtra);
  return { preset, storage, sellDate, useDate };
}

function openReceiptModal() {
  receiptPhoto = "";
  receiptRows = [];
  receiptBaseDate = todayStr();
  renderPhotoBox("receiptPhotoBox", "", "receipt");
  showDetails("receiptOcrTextWrap", "receiptOcrText", "");
  $("receiptPasteInput").value = "";
  if (isOcrConfigured()) {
    setReceiptOcrStatus("영수증 사진을 찍으면 품목을 자동으로 정리해 드려요.", "");
    showReceiptPaste(false);
  } else {
    setReceiptOcrStatus(
      `${OCR_SOON_MESSAGE} — 영수증 사진을 첨부해 두거나, 영수증 글자를 아래에 붙여넣으면 품목을 정리해 드려요.`,
      "warn"
    );
    showReceiptPaste(true);
  }
  renderReceiptRows();
  $("receiptModal").classList.add("open");
  $("receiptModal").setAttribute("aria-hidden", "false");
}

function closeReceiptModal() {
  $("receiptModal").classList.remove("open");
  $("receiptModal").setAttribute("aria-hidden", "true");
}

function rowsFromParsedItems(parsedItems, baseDate) {
  return parsedItems.map((it) => {
    const { storage, sellDate, useDate } = rowDefaultsForName(it.name, baseDate);
    return {
      checked: true,
      name: it.name,
      storage,
      qty: it.qty || "1개",
      sellDate,
      useDate,
      price: it.price ?? null,
    };
  });
}

function applyReceiptText(text) {
  const parsed = parseReceiptText(text, { today: todayStr() });
  showDetails("receiptOcrTextWrap", "receiptOcrText", text);

  if (parsed.items.length === 0) {
    setReceiptOcrStatus("글자에서 영수증 품목을 찾지 못했어요. 직접 '+ 줄 추가'로 적거나 다른 사진으로 다시 시도해 주세요.", "warn");
    showReceiptPaste(true);
    return;
  }

  receiptBaseDate = parsed.purchaseDate || todayStr();
  const rows = rowsFromParsedItems(parsed.items, receiptBaseDate);
  const hasExisting = receiptRows.some((r) => r.name.trim());
  if (hasExisting) receiptRows = receiptRows.concat(rows);
  else receiptRows = rows;

  renderReceiptRows();
  setReceiptOcrStatus(
    `품목 ${rows.length}개를 찾았어요. 필요 없는 건 체크를 풀고, 이름·기한을 고친 뒤 아래 저장 버튼을 눌러 주세요.`,
    "ok"
  );
  showReceiptPaste(false);
  showToast(`영수증에서 ${rows.length}개 품목을 찾았어요`);
}

function receiptSampleText() {
  const t = todayStr();
  return [
    "예시 스마트마트 영수증",
    "대표: 홍길동  사업자 123-45-67890",
    "TEL 062-123-4567",
    `${t} 14:32:10`,
    "01. 서울우유 1L        2,980",
    "02. 부침두부 1모        1,980 1개",
    "03. 냉동 삼겹살 500g   12,900",
    "04. 애호박              1,200",
    "05. 대파 1단            2,480",
    "06. 계란(특란) 10구     3,480",
    "* 라면 5입              4,480",
    "--------------------------------",
    "합계                   31,500",
    "부가세                  2,864",
    "신용카드 결제          31,500",
    "카드번호 1234-****-****-5678",
    "승인번호 12345678",
    "포인트 적립             315",
    "할인 쿠폰              -1,000",
    "감사합니다",
  ].join("\n");
}

async function handleReceiptPhoto(file) {
  if (!file || receiptOcrBusy) return;
  receiptPhoto = await resizeImage(file, 320);
  renderPhotoBox("receiptPhotoBox", receiptPhoto, "receipt");

  if (!isOcrConfigured()) {
    setReceiptOcrStatus(
      `${OCR_SOON_MESSAGE} — 영수증 사진은 첨부했어요. 아래에 영수증 글자를 붙여넣으면 품목을 바로 정리해 드려요.`,
      "warn"
    );
    showReceiptPaste(true);
    showToast("자동 인식 준비 중 — 영수증 사진을 첨부했어요");
    return;
  }

  receiptOcrBusy = true;
  setReceiptOcrStatus("영수증을 읽고 있어요...", "");
  let res;
  try {
    res = await recognizeImage(file, { mode: "receipt" });
  } catch (e) {
    res = { ok: false, code: "network", message: "인터넷 연결을 확인해 주세요. 연결이 안 되면 아래에 글자를 붙여넣어도 돼요." };
  }
  receiptOcrBusy = false;

  if (!res.ok) {
    setReceiptOcrStatus(res.message, res.code === "no_text" ? "warn" : "error");
    showReceiptPaste(true);
    showToast(res.code === "no_text" ? "영수증 글자를 찾지 못했어요" : "자동 인식이 안 됐어요 — 글자를 붙여넣어도 돼요");
    return;
  }
  applyReceiptText(res.text);
}

function renderReceiptRows() {
  const listEl = $("batchList");
  listEl.innerHTML = "";
  const validCount = receiptRows.filter((r) => r.name.trim()).length;
  $("batchCountLabel").textContent = validCount > 0 ? `${validCount}개` : "";

  if (receiptRows.length === 0) {
    listEl.appendChild(
      el(
        "div",
        "batch-empty",
        "아직 품목이 없어요.\n영수증 사진을 찍거나, 글자를 붙여넣거나, '+ 줄 추가'로 직접 적어 주세요."
      )
    );
    return;
  }

  receiptRows.forEach((r, idx) => {
    const row = el("div", `batch-row${r.checked ? "" : " off"}`);
    row.dataset.idx = String(idx);

    const top = el("div", "batch-top");
    const checkLabel = el("label", "batch-check");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = Boolean(r.checked);
    check.dataset.k = "checked";
    check.dataset.i = String(idx);
    check.setAttribute("aria-label", "저장할 품목 선택");
    checkLabel.appendChild(check);
    top.appendChild(checkLabel);

    const nameInput = document.createElement("input");
    nameInput.className = "input";
    nameInput.type = "text";
    nameInput.placeholder = "품목명";
    nameInput.value = r.name;
    nameInput.autocomplete = "off";
    nameInput.dataset.k = "name";
    nameInput.dataset.i = String(idx);
    top.appendChild(nameInput);

    const select = document.createElement("select");
    select.className = "select";
    select.dataset.k = "storage";
    select.dataset.i = String(idx);
    select.setAttribute("aria-label", "보관 위치");
    ["냉장", "냉동", "실온"].forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      if (r.storage === s) opt.selected = true;
      select.appendChild(opt);
    });
    top.appendChild(select);

    const del = el("button", "batch-del");
    del.type = "button";
    del.dataset.del = String(idx);
    del.setAttribute("aria-label", "줄 삭제");
    del.appendChild(svgUse("glyph-x"));
    top.appendChild(del);
    row.appendChild(top);

    const dates = el("div", "batch-dates");
    [["sellDate", "유통기한"], ["useDate", "소비기한"]].forEach(([key, label]) => {
      const cell = el("div");
      cell.appendChild(el("span", "batch-date-label", label));
      const input = document.createElement("input");
      input.className = "input";
      input.type = "date";
      input.value = r[key] || "";
      input.dataset.k = key;
      input.dataset.i = String(idx);
      cell.appendChild(input);
      dates.appendChild(cell);
    });
    row.appendChild(dates);

    if (r.price !== null && r.price !== undefined) {
      row.appendChild(el("div", "batch-price", `영수증 금액 ${Number(r.price).toLocaleString("ko-KR")}원`));
    }
    listEl.appendChild(row);
  });
}

function handleBatchListInput(e) {
  const target = e.target;
  const i = Number(target.dataset && target.dataset.i);
  const k = target.dataset && target.dataset.k;
  if (!k || Number.isNaN(i) || !receiptRows[i]) return;
  if (k === "checked") {
    receiptRows[i].checked = Boolean(target.checked);
    const rowEl = target.closest(".batch-row");
    if (rowEl) rowEl.classList.toggle("off", !receiptRows[i].checked);
  } else {
    receiptRows[i][k] = target.value;
    if (k === "name") {
      const validCount = receiptRows.filter((r) => r.name.trim()).length;
      $("batchCountLabel").textContent = validCount > 0 ? `${validCount}개` : "";
    }
  }
}

function handleBatchListClick(e) {
  const btn = e.target.closest ? e.target.closest("[data-del]") : null;
  if (!btn) return;
  const idx = Number(btn.dataset.del);
  receiptRows.splice(idx, 1);
  renderReceiptRows();
}

function saveReceiptItems() {
  const valid = receiptRows.filter((r) => r.checked && r.name.trim());
  if (valid.length === 0) {
    showToast("저장할 품목을 체크해 주세요");
    return;
  }
  const savedItems = valid.map((r) => {
    const it = {
      id: newId(),
      name: r.name.trim(),
      storage: r.storage || "냉장",
      qty: r.qty || "1개",
      sellDate: r.sellDate || "",
      useDate: r.useDate || "",
      note: "영수증 등록",
      photo: "",
      source: "receipt",
      updatedAt: Date.now(),
    };
    saveItem(it);
    return it;
  });
  closeReceiptModal();
  renderList();
  showToast(`${savedItems.length}개 저장 완료! 바로 품목별 기한 찍을게요`);
  startSeqScan(savedItems);
}

// ── 영수증 품목별 연속 기한 촬영 (0원 무료 Tesseract.js) ─────────
let seqQueue = [];
let seqIdx = 0;
let seqBusy = false;

function renderSeqModal() {
  const backdrop = $("seqScanBackdrop");
  if (!backdrop) return;
  if (seqIdx >= seqQueue.length) {
    closeSeqScan(true);
    return;
  }
  const it = seqQueue[seqIdx];
  const total = seqQueue.length;
  $("seqProgressText").textContent = `${seqIdx + 1} / ${total}`;
  $("seqBarFill").style.width = `${Math.round(((seqIdx + 1) / total) * 100)}%`;
  $("seqItemStorage").textContent = `${it.storage || "냉장"} · ${it.qty || "1개"}`;
  $("seqItemName").textContent = it.name;
  const cur = it.useDate || it.sellDate || "";
  $("seqDatePill").textContent = cur ? `현재 기한: ${cur}` : "현재 기한: 아직 없음";
  const st = $("seqStatus");
  st.className = "seq-status";
  st.textContent = "날짜 부분을 가까이 찍으면 0원으로 읽고 바로 다음으로 넘어가요";
  const snapBtn = $("seqSnapBtn");
  snapBtn.disabled = false;
  snapBtn.textContent = seqIdx + 1 < total ? "📷 찍고 다음" : "📷 찍고 끝내기";
  backdrop.hidden = false;
}

function startSeqScan(items) {
  if (!Array.isArray(items) || items.length === 0) return;
  seqQueue = items;
  seqIdx = 0;
  seqBusy = false;
  renderSeqModal();
}

function closeSeqScan(finished = false) {
  const backdrop = $("seqScanBackdrop");
  if (backdrop) backdrop.hidden = true;
  seqBusy = false;
  renderList();
  if (finished) showToast("품목별 기한 촬영이 모두 끝났어요! 🎉");
}

function handleSeqFileChange(e) {
  const input = e.target;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file || seqBusy || seqIdx >= seqQueue.length) return;
  seqBusy = true;
  const it = seqQueue[seqIdx];
  const snapBtn = $("seqSnapBtn");
  const st = $("seqStatus");
  snapBtn.disabled = true;
  snapBtn.textContent = "날짜 읽는 중…";
  st.className = "seq-status";
  st.textContent = "0원 무료 인식으로 읽는 중이에요…";

  recognizeImage(file, {
    mode: "date",
    onStatus: (msg) => {
      st.textContent = msg;
    },
  })
    .then((res) => {
      if (!res.ok) {
        st.className = "seq-status warn";
        st.textContent = "날짜를 못 읽었어요. 밝은 곳에서 가까이 다시 찍거나 건너뛰기 해 주세요.";
        snapBtn.disabled = false;
        snapBtn.textContent = "📷 다시 찍기";
        seqBusy = false;
        return;
      }
      const parsed = guessExpiry(res.text || "");
      const picked = parsed.useDate || parsed.sellDate || "";
      if (!picked) {
        st.className = "seq-status warn";
        st.textContent = `글자는 읽었지만 날짜를 못 찾았어요 (${String(res.text || "").slice(0, 24)})`;
        snapBtn.disabled = false;
        snapBtn.textContent = "📷 다시 찍기";
        seqBusy = false;
        return;
      }
      const updated = {
        ...it,
        sellDate: parsed.sellDate || it.sellDate || "",
        useDate: parsed.useDate || (!parsed.sellDate ? picked : it.useDate) || picked,
        updatedAt: Date.now(),
      };
      saveItem(updated);
      seqQueue[seqIdx] = updated;
      $("seqDatePill").textContent = `인식됨: ${picked}`;
      st.className = "seq-status ok";
      st.textContent = res.engine === "local-free"
        ? `✓ ${picked} 자동 저장! (0원 무료 인식)`
        : `✓ ${picked} 자동 저장!`;
      renderList();
      setTimeout(() => {
        seqBusy = false;
        seqIdx += 1;
        renderSeqModal();
      }, 650);
    })
    .catch(() => {
      st.className = "seq-status warn";
      st.textContent = "인식 중 오류가 났어요. 다시 찍거나 건너뛰기 해 주세요.";
      snapBtn.disabled = false;
      snapBtn.textContent = "📷 다시 찍기";
      seqBusy = false;
    });
}

// ── 임박 품목 공유 / 메모 복사 ────────────────────────────────
function buildUrgentMemo(items = loadItems()) {
  const t = todayStr();
  const [, tm, td] = t.split("-").map(Number);
  const urgent = items
    .map((it) => ({ it, sd: diffFromToday(it.sellDate), ud: diffFromToday(it.useDate) }))
    .filter((x) => (x.sd !== null && x.sd <= 3) || (x.ud !== null && x.ud <= 3))
    .sort((a, b) => Math.min(a.sd ?? 9999, a.ud ?? 9999) - Math.min(b.sd ?? 9999, b.ud ?? 9999));

  const head = `[버리기전] 지금 확인할 식품 ${urgent.length}개 (${tm}월 ${td}일 기준)`;
  if (urgent.length === 0) {
    return `${head}\n지금 임박한 식품은 없어요. 냉장·냉동·실온 모두 여유 있어요!`;
  }
  const lines = urgent.map(({ it, sd, ud }) => {
    const parts = [];
    if (sd !== null) parts.push(`유통 ${shortDday(sd)} (${it.sellDate})`);
    if (ud !== null) parts.push(`소비 ${shortDday(ud)} (${it.useDate})`);
    return `• ${it.name} (${it.storage}${it.qty ? " " + it.qty : ""}) — ${parts.join(" · ")}`;
  });
  return `${head}\n${lines.join("\n")}`;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    // 아래 예전 방식으로 다시 시도
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    if (typeof document.execCommand === "function") ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

function openMemoModal(memo) {
  $("memoText").value = memo;
  $("memoModal").classList.add("open");
  $("memoModal").setAttribute("aria-hidden", "false");
}

function closeMemoModal() {
  $("memoModal").classList.remove("open");
  $("memoModal").setAttribute("aria-hidden", "true");
}

async function handleCopyUrgent() {
  const memo = buildUrgentMemo();
  const ok = await copyText(memo);
  if (ok) showToast("임박 품목 메모를 복사했어요");
  else openMemoModal(memo);
}

async function handleShareUrgent() {
  const memo = buildUrgentMemo();
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "버리기전 · 임박 품목", text: memo });
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
      // 공유가 안 되면 메모 복사로 대신
    }
  }
  const ok = await copyText(memo);
  if (ok) showToast("공유 기능이 없어 임박 품목 메모를 복사했어요");
  else openMemoModal(memo);
}

// ── 이벤트 연결 ───────────────────────────────────────────────
function bindEvents() {
  // 빠른 등록
  $("openManualBtn").addEventListener("click", () => openItemModal(null, null, false));
  $("bottomAddBtn").addEventListener("click", () => openItemModal(null, null, false));
  $("openCameraBtn").addEventListener("click", () => openItemModal(null, null, true));
  $("openReceiptBtn").addEventListener("click", openReceiptModal);

  // 품목 시트
  $("closeItemModal").addEventListener("click", closeItemModal);
  $("cancelItemBtn").addEventListener("click", closeItemModal);
  $("itemModal").addEventListener("click", (e) => {
    if (e.target === $("itemModal")) closeItemModal();
  });
  $("fStorageSeg").addEventListener("click", (e) => {
    const btn = e.target.closest ? e.target.closest(".seg-btn") : null;
    if (btn) setStorageSeg(btn.dataset.val);
  });
  $("fName").addEventListener("input", updateTipForName);
  $("saveItemBtn").addEventListener("click", saveItemFromForm);
  $("deleteItemBtn").addEventListener("click", deleteEditingItem);

  $("itemPhotoCamera").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) handleItemPhoto(file);
  });
  $("itemPhotoAlbum").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) handleItemPhoto(file);
  });

  $("itemOcrPasteBtn").addEventListener("click", () => {
    const text = $("itemOcrPasteInput").value.trim();
    if (!text) {
      showToast("붙여넣을 글자를 입력해 주세요");
      return;
    }
    applyItemOcrText(text);
  });
  $("itemOcrSampleBtn").addEventListener("click", () => {
    const sample = itemSampleText();
    $("itemOcrPasteInput").value = sample;
    applyItemOcrText(sample);
    showToast("예시 글자로 날짜를 찾아봤어요");
  });

  // 날짜 빠른 버튼
  document.querySelectorAll(".quick-days").forEach((group) => {
    const target = group.dataset.target;
    group.querySelectorAll(".day-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const base = target === "fUse" && $("fSell").value ? $("fSell").value : todayStr();
        $(target).value = addDays(base, Number(b.dataset.days));
      });
    });
  });
  $("copyPlusBtn").addEventListener("click", () => {
    const name = $("fName").value.trim();
    const base = $("fSell").value || todayStr();
    const found = name ? findMatchingPreset(name, PRESETS) : null;
    const extra = found ? found.useExtra : 7;
    $("fUse").value = addDays(base, extra);
    showToast(`소비기한 참고일(+${extra}일)을 채웠어요`);
  });

  // 영수증 시트
  $("closeReceiptModal").addEventListener("click", closeReceiptModal);
  $("cancelReceiptBtn").addEventListener("click", closeReceiptModal);
  $("receiptModal").addEventListener("click", (e) => {
    if (e.target === $("receiptModal")) closeReceiptModal();
  });
  $("receiptPhotoCamera").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) handleReceiptPhoto(file);
  });
  $("receiptPhotoAlbum").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) handleReceiptPhoto(file);
  });
  $("receiptPasteBtn").addEventListener("click", () => {
    const text = $("receiptPasteInput").value.trim();
    if (!text) {
      showToast("붙여넣을 영수증 글자를 입력해 주세요");
      return;
    }
    applyReceiptText(text);
  });
  $("receiptSampleBtn").addEventListener("click", () => {
    const sample = receiptSampleText();
    $("receiptPasteInput").value = sample;
    applyReceiptText(sample);
  });
  $("addBatchRowBtn").addEventListener("click", () => {
    receiptRows.push(defaultRow(""));
    renderReceiptRows();
  });
  $("batchList").addEventListener("input", handleBatchListInput);
  $("batchList").addEventListener("change", handleBatchListInput);
  $("batchList").addEventListener("click", handleBatchListClick);
  $("saveBatchBtn").addEventListener("click", saveReceiptItems);

  // 필터 / 검색
  $("filterStrip").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("filterStrip").querySelectorAll(".chip").forEach((x) => x.classList.remove("active"));
      chip.classList.add("active");
      currentFilter = chip.dataset.filter;
      renderList();
    });
  });
  $("searchInput").addEventListener("input", renderList);

  // 공유 / 메모 복사
  $("shareUrgentBtn").addEventListener("click", handleShareUrgent);
  $("copyUrgentBtn").addEventListener("click", handleCopyUrgent);
  $("closeMemoBtn").addEventListener("click", closeMemoModal);
  $("memoModal").addEventListener("click", (e) => {
    if (e.target === $("memoModal")) closeMemoModal();
  });
  $("copyMemoBtn").addEventListener("click", async () => {
    const ok = await copyText($("memoText").value);
    showToast(ok ? "메모를 복사했어요" : "복사가 안 되면 글자를 길게 눌러 복사해 주세요");
  });

  // 영수증 품목별 연속 촬영 모달
  if ($("seqSnapBtn")) {
    $("seqSnapBtn").addEventListener("click", () => {
      if (seqBusy) return;
      $("seqCameraInput").click();
    });
    $("seqCameraInput").addEventListener("change", handleSeqFileChange);
    $("seqSkipBtn").addEventListener("click", () => {
      if (seqBusy) return;
      seqIdx += 1;
      renderSeqModal();
    });
    $("seqDoneBtn").addEventListener("click", () => closeSeqScan(false));
    $("seqCloseBtn").addEventListener("click", () => closeSeqScan(false));
  }
}

// ── 시작 ──────────────────────────────────────────────────────
seedIfFirstRun();
renderPresets();
renderOcrHint();
bindEvents();
renderList();
