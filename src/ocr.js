// ─────────────────────────────────────────────────────────────
//  버리기전 · 자동 글자 인식(OCR) 연결
//
//  · 사진을 줄여 JPEG(base64)로 만든 뒤, config.js 의 OCR_ENDPOINT 로 보냅니다.
//  · OCR_ENDPOINT 는 Supabase Edge Function(supabase/functions/ocr/index.ts) 주소예요.
//    구글 Vision API 키(비밀)는 Edge Function 안에만 있고, 앱에는 들어가지 않아요.
//  · OCR_ENDPOINT 가 비어 있으면 앱은 깨지지 않고
//    "자동 인식 준비 중(설정 후 바로 작동)" 상태로 동작합니다.
// ─────────────────────────────────────────────────────────────
import {
  OCR_ENDPOINT,
  OCR_AUTH_TOKEN,
  OCR_MAX_IMAGE_SIZE,
  OCR_TIMEOUT_MS,
} from "./config.js";

export const OCR_SOON_MESSAGE = "자동 인식 준비 중(설정 후 바로 작동)";

/** "https://..." 로 시작하는 진짜 주소인지 (예시 문구/빈 값은 제외) */
export function isEndpointValid(url) {
  const u = String(url || "").trim();
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s]*)?$/i.test(u)) return false;
  if (/YOUR_|여기에|xxxx|example|placeholder|TODO/i.test(u)) return false;
  return true;
}

/** 지금 설정(config.js)으로 자동 인식이 켜져 있는지 */
export function isOcrConfigured() {
  return isEndpointValid(OCR_ENDPOINT);
}

/**
 * 요청 헤더 만들기.
 *  - 새 공개용 키(sb_publishable_...)는 apikey 헤더에만 넣습니다.
 *  - 예전 anon 키(JWT, eyJ...)는 apikey + Authorization(Bearer) 둘 다 넣습니다.
 *  - 토큰이 비어 있으면(직접 만든 서버 등) Content-Type 만 보냅니다.
 */
export function buildRequestHeaders(token = OCR_AUTH_TOKEN) {
  const headers = { "Content-Type": "application/json" };
  const t = String(token || "").trim();
  if (t) {
    headers.apikey = t;
    if (/^eyJ[A-Za-z0-9_-]+\./.test(t)) headers.Authorization = `Bearer ${t}`;
  }
  return headers;
}

/** "data:image/jpeg;base64,...." → 순수 base64 문자열 */
export function dataUrlToBase64(dataUrl) {
  return String(dataUrl || "").replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim();
}

/**
 * 여러 서버 응답 모양에서 글자만 뽑아냅니다.
 *  - { ok: true, text: "..." }            (우리 Edge Function)
 *  - { text: "..." } / { data: { text } }
 *  - Google Vision 원본: { responses: [{ fullTextAnnotation: { text } }] }
 */
export function extractTextFromPayload(payload) {
  if (!payload) return "";
  if (typeof payload === "string") return payload;
  if (typeof payload.text === "string") return payload.text;
  if (payload.data && typeof payload.data.text === "string") return payload.data.text;
  if (payload.fullTextAnnotation && typeof payload.fullTextAnnotation.text === "string") {
    return payload.fullTextAnnotation.text;
  }
  if (Array.isArray(payload.responses) && payload.responses.length > 0) {
    const first = payload.responses[0] || {};
    const t =
      (first.fullTextAnnotation && first.fullTextAnnotation.text) ||
      (Array.isArray(first.textAnnotations) && first.textAnnotations[0] && first.textAnnotations[0].description) ||
      "";
    if (t) return t;
  }
  if (Array.isArray(payload.textAnnotations) && payload.textAnnotations[0] && payload.textAnnotations[0].description) {
    return payload.textAnnotations[0].description;
  }
  return "";
}

function errorMessageFor(code, payload) {
  const serverMsg =
    payload && typeof payload === "object"
      ? String(payload.error || payload.message || "").trim()
      : "";
  switch (code) {
    case "not_configured":
      return `${OCR_SOON_MESSAGE} — 아래에 사진 속 글자를 붙여넣어도 돼요.`;
    case "auth":
      return "자동 인식 연결 열쇠가 맞지 않아요. 설정을 확인해 주세요.(OCR_AUTH_TOKEN)";
    case "rate_limit":
      return "자동 인식을 잠깐 쉬어야 해요. 1분 뒤 다시 시도해 주세요.";
    case "too_large":
      return "사진이 너무 커요. 조금 작게 다시 찍어 주세요.";
    case "no_text":
      return "사진에서 글자를 찾지 못했어요. 밝은 곳에서 가까이 다시 찍어 보세요.";
    case "timeout":
      return "글자를 읽는 데 시간이 너무 걸려요. 잠시 후 다시 시도해 주세요.";
    case "network":
      return "인터넷 연결을 확인해 주세요. 연결이 안 되면 아래에 글자를 붙여넣어도 돼요.";
    default:
      return serverMsg
        ? `자동 인식에 문제가 생겼어요: ${serverMsg.slice(0, 80)}`
        : "자동 인식 서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.";
  }
}

/**
 * OCR 서버에 글자 인식을 요청합니다. (네트워크만 담당 — DOM 없이 테스트 가능)
 * 반환: { ok: true, text, mode, raw } | { ok: false, code, message, status? }
 */
export async function requestOcr({
  base64,
  mimeType = "image/jpeg",
  mode = "receipt",
  endpoint = OCR_ENDPOINT,
  token = OCR_AUTH_TOKEN,
  timeoutMs = OCR_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!isEndpointValid(endpoint)) {
    return { ok: false, code: "not_configured", message: errorMessageFor("not_configured") };
  }
  if (!base64) {
    return { ok: false, code: "empty_image", message: "사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요." };
  }
  if (typeof fetchImpl !== "function") {
    return { ok: false, code: "network", message: errorMessageFor("network") };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetchImpl(String(endpoint).trim(), {
      method: "POST",
      headers: buildRequestHeaders(token),
      body: JSON.stringify({
        image: base64,
        mimeType,
        mode: mode === "date" ? "date" : "receipt",
      }),
      signal: controller ? controller.signal : undefined,
    });

    let payload = null;
    try {
      payload = await res.json();
    } catch (e) {
      payload = null;
    }

    if (!res.ok) {
      let code = "server";
      if (res.status === 401 || res.status === 403) code = "auth";
      else if (res.status === 429) code = "rate_limit";
      else if (res.status === 413) code = "too_large";
      return {
        ok: false,
        code,
        status: res.status,
        message: errorMessageFor(code, payload),
      };
    }

    const text = extractTextFromPayload(payload).trim();
    if (!text) {
      return { ok: false, code: "no_text", message: errorMessageFor("no_text") };
    }
    return { ok: true, text, mode: mode === "date" ? "date" : "receipt", raw: payload };
  } catch (err) {
    if (err && err.name === "AbortError") {
      return { ok: false, code: "timeout", message: errorMessageFor("timeout") };
    }
    return { ok: false, code: "network", message: errorMessageFor("network") };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 휴대폰 사진 파일을 최대 maxSize 픽셀의 JPEG data URL 로 줄입니다.
 * (업로드 용량을 줄이고 글자 인식 속도를 높여요)
 */
export function fileToJpegDataUrl(file, { maxSize = OCR_MAX_IMAGE_SIZE, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("no_file"));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read_failed"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode_failed"));
      img.onload = () => {
        try {
          const iw = img.width || 1;
          const ih = img.height || 1;
          const scale = Math.min(1, maxSize / Math.max(iw, ih));
          const w = Math.max(1, Math.round(iw * scale));
          const h = Math.max(1, Math.round(ih * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("no_canvas");
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", quality));
        } catch (e) {
          reject(e);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// ── 무료·무제한 온디바이스 날짜 인식 (Tesseract.js, 서버 호출 0회) ──
let tesseractLoadPromise = null;
let tesseractWorkerPromise = null;

function loadTesseractScript() {
  if (globalThis.Tesseract) return Promise.resolve(globalThis.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;
  tesseractLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    s.async = true;
    s.onload = () => (globalThis.Tesseract ? resolve(globalThis.Tesseract) : reject(new Error("no_tesseract")));
    s.onerror = () => {
      tesseractLoadPromise = null;
      reject(new Error("tesseract_load_failed"));
    };
    document.head.appendChild(s);
  });
  return tesseractLoadPromise;
}

async function getDateWorker(onStatus) {
  if (tesseractWorkerPromise) return tesseractWorkerPromise;
  if (onStatus) onStatus("무료 글자 인식 준비 중… (처음 1회만 잠깐 걸려요)");
  tesseractWorkerPromise = (async () => {
    const T = await loadTesseractScript();
    const worker = await T.createWorker("eng");
    await worker.setParameters({
      tessedit_char_whitelist: "0123456789./-: ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
    });
    return worker;
  })().catch((e) => {
    tesseractWorkerPromise = null;
    throw e;
  });
  return tesseractWorkerPromise;
}

/** 날짜 사진 전처리: 크기 축소 + 흑백 변환 + 대비 강화로 찍힌 글씨를 또렷하게 */
export function fileToEnhancedDateCanvas(file, maxSize = 1200) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read_failed"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode_failed"));
      img.onload = () => {
        const iw = img.width || 1;
        const ih = img.height || 1;
        const scale = Math.min(1, maxSize / Math.max(iw, ih));
        const w = Math.max(1, Math.round(iw * scale));
        const h = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("no_canvas"));
        ctx.drawImage(img, 0, 0, w, h);
        const id = ctx.getImageData(0, 0, w, h);
        const d = id.data;
        let min = 255, max = 0;
        for (let i = 0; i < d.length; i += 4) {
          const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (g < min) min = g;
          if (g > max) max = g;
        }
        const span = Math.max(1, max - min);
        for (let i = 0; i < d.length; i += 4) {
          let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          g = ((g - min) / span) * 255;
          g = g > 135 ? Math.min(255, g * 1.15) : Math.max(0, g * 0.8);
          d[i] = d[i + 1] = d[i + 2] = g;
        }
        ctx.putImageData(id, 0, 0);
        resolve(canvas);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** 폰 안에서 0원·무제한으로 날짜 숫자/영문 읽기 */
export async function recognizeDateLocal(file, { onStatus } = {}) {
  try {
    const worker = await getDateWorker(onStatus);
    if (onStatus) onStatus("날짜 읽는 중 (무료·서버 사용 안 함)…");
    const canvas = await fileToEnhancedDateCanvas(file, 1200);
    const { data } = await worker.recognize(canvas);
    const text = String((data && data.text) || "").trim();
    if (!text) return { ok: false, code: "no_text", message: "날짜 글자를 찾지 못했어요." };
    return { ok: true, text, mode: "date", engine: "local-free" };
  } catch (e) {
    return { ok: false, code: "local_error", message: "무료 인식에 문제가 생겼어요." };
  }
}

/**
 * 사진 파일 → 자동 글자 인식 (앱에서 부르는 대표 함수)
 *  - mode === "date" && !forceCloud : 폰 내장 무료 Tesseract.js (0원·무제한!)
 *  - mode === "receipt" || forceCloud : Google Cloud Vision (Supabase 중계)
 */
export async function recognizeImage(file, { mode = "receipt", forceCloud = false, onStatus, ...opts } = {}) {
  if (mode === "date" && !forceCloud) {
    const localRes = await recognizeDateLocal(file, { onStatus });
    if (localRes.ok) return localRes;
    // 로컬 인식 실패 시 Cloud Vision 이 켜져 있으면 폴백
    if (!isOcrConfigured()) return localRes;
  }
  if (!isOcrConfigured()) {
    return { ok: false, code: "not_configured", message: errorMessageFor("not_configured") };
  }
  let dataUrl;
  try {
    dataUrl = await fileToJpegDataUrl(file, { maxSize: OCR_MAX_IMAGE_SIZE, quality: 0.82 });
  } catch (e) {
    return { ok: false, code: "bad_image", message: "사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요." };
  }
  return requestOcr({
    base64: dataUrlToBase64(dataUrl),
    mimeType: "image/jpeg",
    mode,
    ...opts,
  });
}
