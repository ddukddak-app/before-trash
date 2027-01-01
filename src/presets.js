// ─────────────────────────────────────────────────────────────
//  버리기전 · 자주 사는 품목 프리셋 (원탭 등록용)
//  sellDays : 오늘부터 유통기한 참고일까지 (일)
//  useExtra : 유통기한 참고일에서 소비기한 참고일까지 더하는 날 (일)
//  ※ 일반적인 미개봉·적정 보관 기준의 "참고일"이에요. 개봉 후에는 상태를 보고 판단하세요.
// ─────────────────────────────────────────────────────────────

export const PRESETS = [
  { id: "milk", name: "우유", aliases: ["우유", "밀크"], storage: "냉장", qty: "1L", sellDays: 7, useExtra: 10, tip: "미개봉 냉장 보관 시 유통기한 이후 약 7~10일(소비기한 참고)까지 보통 괜찮아요." },
  { id: "egg", name: "계란", aliases: ["계란", "달걀", "특란", "대란"], storage: "냉장", qty: "10구", sellDays: 14, useExtra: 20, tip: "계란은 껍질째 냉장 보관 시 유통기한보다 소비기한이 훨씬 깁니다(약 +15~25일)." },
  { id: "tofu", name: "두부", aliases: ["두부", "부침두부", "찌개두부", "순두부"], storage: "냉장", qty: "1모", sellDays: 5, useExtra: 7, tip: "미개봉 두부는 냉장 보관 시 유통기한 이후 약 7일 안쪽 소비기한이 일반적이에요." },
  { id: "pork", name: "돼지고기", aliases: ["돼지고기", "삼겹살", "목살", "앞다리", "돼지"], storage: "냉장", qty: "500g", sellDays: 3, useExtra: 2, tip: "바로 안 드실 경우 소분해서 냉동 보관하면 소비기한이 크게 늘어납니다." },
  { id: "chicken", name: "닭가슴살", aliases: ["닭가슴살", "닭고기", "생닭"], storage: "냉장", qty: "300g", sellDays: 3, useExtra: 2, tip: "생닭은 변질이 빨라 가급적 냉장 2~3일 이내 섭취를 권장해요." },
  { id: "zucchini", name: "애호박", aliases: ["애호박", "호박"], storage: "냉장", qty: "1개", sellDays: 5, useExtra: 5, tip: "키친타월로 감싸 지퍼백에 넣으면 더 오래 싱싱해요." },
  { id: "greenonion", name: "대파", aliases: ["대파", "쪽파"], storage: "냉장", qty: "1단", sellDays: 7, useExtra: 7, tip: "썰어서 냉동해 두면 찌개·볶음용으로 1~2달 편하게 씁니다." },
  { id: "yogurt", name: "요거트", aliases: ["요거트", "요구르트"], storage: "냉장", qty: "1개", sellDays: 7, useExtra: 10, tip: "미개봉 떠먹는 요거트는 냉장 보관 시 약 +10일 안팎까지 소비기한으로 봅니다." },
  { id: "bread", name: "식빵", aliases: ["식빵", "빵"], storage: "실온", qty: "1봉", sellDays: 4, useExtra: 5, tip: "남은 식빵은 1장씩 냉동해 두면 바삭하게 오래 먹어요." },
  { id: "kimchi", name: "김치", aliases: ["김치", "배추김치", "총각김치"], storage: "냉장", qty: "1통", sellDays: 30, useExtra: 60, tip: "냉장 숙성 상태에 따라 찌개·볶음밥용으로 오래 활용 가능해요." },
  { id: "beansprout", name: "콩나물", aliases: ["콩나물"], storage: "냉장", qty: "1봉", sellDays: 3, useExtra: 2, tip: "물기 빼고 밀폐 보관하거나 살짝 데쳐 두면 오래 갑니다." },
  { id: "fishcake", name: "어묵", aliases: ["어묵", "맛살"], storage: "냉장", qty: "1봉", sellDays: 7, useExtra: 5, tip: "개봉 후 남은 어묵은 냉동 보관해 두세요." },
  { id: "ramen", name: "라면", aliases: ["라면", "컵라면"], storage: "실온", qty: "1봉", sellDays: 30, useExtra: 90, tip: "라면은 실온 보관이 기본이에요. 눅눅해지지 않게 밀봉해 두세요." },
  { id: "rice", name: "즉석밥", aliases: ["즉석밥", "햇반"], storage: "실온", qty: "1개", sellDays: 30, useExtra: 60, tip: "개봉 전에는 실온, 남은 밥은 냉장·냉동 보관 후 바로 드세요." },
  { id: "dumpling", name: "냉동만두", aliases: ["만두", "냉동만두"], storage: "냉동", qty: "1봉", sellDays: 30, useExtra: 120, tip: "냉동 보관 중에는 해동하지 말고 필요한 만큼만 꺼내세요." },
];
