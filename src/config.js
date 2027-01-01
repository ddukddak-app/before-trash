// ─────────────────────────────────────────────────────────────
//  버리기전 · 자동 글자 인식(OCR) 연결 설정
//
//  아래 두 값만 채우면 사진 속 글자를 자동으로 읽어요.
//  (값이 비어 있어도 앱은 그대로 동작해요 → "자동 인식 준비 중(설정 후 바로 작동)")]
//
//  1) OCR_ENDPOINT
//     · Supabase Edge Function 을 배포했다면:
//         https://<프로젝트>.supabase.co/functions/v1/ocr
//     · 이 주소는 앱에 들어가도 안전한 "호출 주소"예요.
//       구글 Vision 키(진짜 비밀)는 Supabase 쪽 비밀값(GOOGLE_VISION_API_KEY)에만 들어가요.
//
//  2) OCR_AUTH_TOKEN
//     · Supabase 프로젝트의 "Publishable key" (sb_publishable_...) 또는
//       예전 방식의 "anon public key" (eyJ... 로 시작하는 긴 문자열)
//     · 앱에서 인식 요청을 보낼 때 함께 보내는 공개용 열쇠예요.
//     · secret / service_role 로 적힌 "비밀 열쇠"는 절대 넣지 마세요!
//
//  ※ 직접 안 바꾸고 싶으면 두 값을 피클에게 채팅으로 보내 주세요.
//    (예: "OCR 주소: https://xxxx.supabase.co/functions/v1/ocr / 키: sb_publishable_...")
// ─────────────────────────────────────────────────────────────

export const OCR_ENDPOINT = "https://uiyfenqouqjtwzgsrswf.supabase.co/functions/v1/smart-service";

export const OCR_AUTH_TOKEN = "sb_publishable_BtezQPwUyc9UZrM61nb6Qg_qNkp5rtG";

/** 사진을 줄일 최대 길이(픽셀). 너무 크면 인식이 느리고 요금도 아까워요. */
export const OCR_MAX_IMAGE_SIZE = 1600;

/** 인식 요청을 기다리는 최대 시간(밀리초) */
export const OCR_TIMEOUT_MS = 25000;
