// 공개 사이트용 (hub\publish\build-site.js가 만듦, 직접 고치지 말 것)
(function (root) {
  const HUB_SITE = {
    "title": "나의 AI 작업실",
    "heroLine1": "필요한 건",
    "heroLine2": "직접 만들어 씁니다.",
    "heroText": "업무에서 막히던 일, 공부하고 싶던 것, 해 보고 싶던 게임을 작은 웹앱으로 만들어 모았어요. 기획은 제가 하고, 코드는 AI 팀이 함께 씁니다.",
    "aboutTitle": "이렇게 만들어요",
    "aboutSteps": [
      {
        "title": "기획",
        "text": "무엇이 필요한지, 화면과 기능을 SPEC 한 장에 정리해요."
      },
      {
        "title": "함께 만들기",
        "text": "Claude가 팀장을 맡고 Codex·Antigravity·Cursor가 파일을 나눠 동시에 만들어요."
      },
      {
        "title": "서로 검토",
        "text": "워커끼리 서로의 코드를 읽고 문제를 찾아 고쳐요."
      },
      {
        "title": "직접 확인",
        "text": "마지막에 테스트를 다시 돌리고 화면을 직접 눌러 보며 확인해요."
      }
    ],
    "footer": "© 2026 나의 AI 작업실 · 도구 · 게임 · 웹툰"
  };
  const HUB_WORKS = [
    {
      "id": "seating",
      "title": "사람 배치 도우미",
      "label": "SEATING",
      "category": "tool",
      "summary": "조 편성·행사 테이블·회의 자리를 조건에 맞춰 한 번에 나눠요.",
      "tags": [
        "조 편성",
        "자리 배치"
      ],
      "url": "../seating/index.html",
      "date": "2026-11-21",
      "order": 1,
      "note": ""
    },
    {
      "id": "duty-roster",
      "title": "당직 근무표 자동 편성기",
      "label": "DUTY",
      "category": "tool",
      "summary": "휴가·간격·휴일 횟수까지 따져 한 달 당직표를 공평하게 짜요.",
      "tags": [
        "당직",
        "근무표"
      ],
      "url": "../duty-roster/index.html",
      "date": "2026-11-27",
      "order": 2,
      "note": ""
    },
    {
      "id": "mandalart",
      "title": "만다라트 루틴",
      "label": "MANDALART",
      "category": "study",
      "summary": "9×9 목표표를 쓰고, 고른 실천을 매일 체크하며 습관으로 만들어요.",
      "tags": [
        "목표",
        "습관"
      ],
      "url": "../mandalart/index.html",
      "date": "2026-11-27",
      "order": 3,
      "note": ""
    },
    {
      "id": "focus-gym",
      "title": "집중 훈련장",
      "label": "FOCUS",
      "category": "study",
      "summary": "슐테 표·스트룹·N-back 훈련과 집중 타이머로 집중력을 길러요.",
      "tags": [
        "집중력",
        "타이머"
      ],
      "url": "../focus-gym/index.html",
      "date": "2026-11-27",
      "order": 4,
      "note": ""
    },
    {
      "id": "english-goal",
      "title": "귀뚜라미 영어 목표 공부",
      "label": "ENGLISH",
      "category": "study",
      "summary": "영어뉴스 영상으로 3일·7일 목표를 세우고 매일 기록해요.",
      "tags": [
        "영어",
        "유튜브"
      ],
      "url": "../english-goal/index.html",
      "date": "2026-11-22",
      "order": 5,
      "note": ""
    },
    {
      "id": "dochi-forest",
      "title": "도치의 숲",
      "label": "DOCHI",
      "category": "game",
      "summary": "꼬마 고슴도치가 밤새 숲을 지키는 성장형 서바이벌 게임.",
      "tags": [
        "뱀서류",
        "모바일"
      ],
      "url": "../dochi-forest/index.html",
      "date": "2026-11-30",
      "order": 8,
      "note": ""
    },
    {
      "id": "dawn-gate",
      "title": "새벽까지: 성문 수비",
      "label": "DAWN GATE",
      "category": "game",
      "summary": "조선 괴담 속 성문을 탑과 카드로 지키는 미로형 타워 디펜스.",
      "tags": [
        "타워 디펜스",
        "모바일"
      ],
      "url": "../dawn-gate/index.html",
      "date": "2026-12-01",
      "order": 9,
      "note": ""
    },
    {
      "id": "webtoon-ep01",
      "title": "반려합니다 1화 「이거, 사도 돼요?」",
      "label": "WEBTOON",
      "category": "webtoon",
      "summary": "신입 서기보가 처음 물건을 사며 배우는 지출 절차 이야기.",
      "tags": [
        "회계",
        "신규자"
      ],
      "url": "../webtoon/ep01.html",
      "date": "2026-11-26",
      "order": 10,
      "note": ""
    },
    {
      "id": "webtoon-ep02",
      "title": "반려합니다 2화 「혼자 다 할 순 없어」",
      "label": "WEBTOON",
      "category": "webtoon",
      "summary": "한 사람이 다 할 수 없는 이유와 일상경비를 배우는 이야기.",
      "tags": [
        "회계",
        "신규자"
      ],
      "url": "../webtoon/ep02.html",
      "date": "2026-11-26",
      "order": 11,
      "note": ""
    },
    {
      "id": "monster-nest",
      "title": "몬스터 둥지",
      "label": "MONSTER NEST",
      "category": "game",
      "summary": "알을 깨워 몬스터를 모으고 합성·조합으로 키워 둥지를 지키는 랜덤 디펜스.",
      "tags": [
        "랜덤 디펜스",
        "모바일"
      ],
      "url": "../monster-nest/index.html",
      "date": "2026-12-01",
      "order": 12,
      "note": ""
    },
    {
      "id": "mark-journey",
      "title": "마가복음 예수님 이동경로 지도",
      "label": "MARK JOURNEY",
      "category": "study",
      "summary": "회복역 마가복음 순서대로 예수님이 머무신 곳과 이동 경로를 1세기 지도에서 따라가요.",
      "tags": [
        "성경",
        "지도"
      ],
      "url": "../mark-journey/index.html",
      "date": "2026-12-05",
      "order": 14,
      "note": ""
    }
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = { HUB_SITE, HUB_WORKS };
  else { root.HUB_SITE = HUB_SITE; root.HUB_WORKS = HUB_WORKS; }
})(typeof window !== 'undefined' ? window : globalThis);
