(function (root) {
  const CATEGORIES = [
    { id: "tool", label: "업무 도구" },
    { id: "study", label: "공부·습관" },
    { id: "game", label: "게임" },
    { id: "webtoon", label: "웹툰" },
  ];
  const SORTS = [
    { id: "default", label: "기본순" },
    { id: "newest", label: "최신순" },
    { id: "name", label: "이름순" },
    { id: "favorite", label: "즐겨찾기 먼저" },
  ];
  const categoryLabels = new Map(CATEGORIES.map(({ id, label }) => [id, label]));
  const initialConsonants = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  const daysBeforeMonth = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];

  function calendarDay(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;

    const [year, month, day] = value.split("-").map(Number);
    if (year < 1 || month < 1 || month > 12 || day < 1) return NaN;

    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const daysInMonth = daysBeforeMonth[month] - daysBeforeMonth[month - 1];
    if (day > daysInMonth + Number(leapYear && month === 2)) return NaN;

    // 달력 날짜를 일련번호로 바꿔 하루의 실제 시간 길이에 영향받지 않게 한다.
    const pastYears = year - 1;
    const leapDays = Math.floor(pastYears / 4) - Math.floor(pastYears / 100)
      + Math.floor(pastYears / 400);
    return pastYears * 365 + leapDays + daysBeforeMonth[month - 1]
      + Number(leapYear && month > 2) + day;
  }

  function hasText(value, maxLength = Infinity) {
    return typeof value === "string" && value.trim().length > 0
      && [...value].length <= maxLength;
  }

  function validateWorks(works) {
    if (!Array.isArray(works)) return { ok: false, errors: ["작품 목록은 배열이어야 해요."] };

    const errors = [];
    const ids = new Set();
    const orders = new Set();
    for (const [index, work] of works.entries()) {
      const prefix = `${index + 1}번째 작품`;
      if (!work || typeof work !== "object" || Array.isArray(work)) {
        errors.push(`${prefix}의 정보는 객체여야 해요.`);
        continue;
      }

      const { id, title, label, category, summary, tags, url, date, order, note } = work;
      if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id)) {
        errors.push(`${prefix}의 작품 ID는 영문 소문자·숫자·하이픈만 쓸 수 있어요.`);
      } else if (ids.has(id)) {
        errors.push(`${prefix}의 작품 ID가 중복돼요.`);
      } else {
        ids.add(id);
      }

      if (!Number.isInteger(order) || order < 1) {
        errors.push(`${prefix}의 순서는 1 이상의 정수여야 해요.`);
      } else if (orders.has(order)) {
        errors.push(`${prefix}의 순서가 중복돼요.`);
      } else {
        orders.add(order);
      }

      if (!categoryLabels.has(category)) errors.push(`${prefix}의 분류를 알 수 없어요.`);
      if (!hasText(title, 40)) errors.push(`${prefix}의 제목은 1~40자여야 해요.`);
      if (!hasText(label, 12) || !/^[A-Z0-9 -]+$/.test(label)) {
        errors.push(`${prefix}의 영문 꼬리표는 영문 대문자·숫자·공백·하이픈으로 1~12자여야 해요.`);
      }
      if (!hasText(summary, 60)) errors.push(`${prefix}의 설명은 1~60자여야 해요.`);
      if (!Array.isArray(tags) || tags.length > 4 || [...tags].some((tag) => !hasText(tag, 10))) {
        errors.push(`${prefix}의 태그는 최대 4개이고 각각 1~10자여야 해요.`);
      }
      if (!hasText(url)) errors.push(`${prefix}의 작품 링크가 비어 있어요.`);
      if (!Number.isFinite(calendarDay(date))) errors.push(`${prefix}의 날짜가 올바르지 않아요.`);
      if (note !== undefined && (typeof note !== "string" || [...note].length > 40)) {
        errors.push(`${prefix}의 참고 문구는 40자 이내의 글이어야 해요.`);
      }
    }
    return { ok: errors.length === 0, errors };
  }

  function todayString(date = new Date()) {
    const year = String(date.getFullYear()).padStart(4, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function chosung(text) {
    return text.replace(/[가-힣]/g, (syllable) => {
      const index = Math.floor((syllable.charCodeAt(0) - 0xAC00) / 588);
      return initialConsonants[index];
    });
  }

  function matchesQuery(work, query) {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return true;

    const tags = Array.isArray(work.tags) ? work.tags : [];
    const categoryLabel = categoryLabels.get(work.category) ?? "";
    const fields = [work.title, work.summary, ...tags, work.label, categoryLabel];
    const textFields = fields.map((field) => field.toLowerCase());
    const initialFields = [work.title, ...tags].map(chosung);
    return normalized.split(/\s+/).every((word) => {
      const searchFields = /^[ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ]+$/.test(word)
        ? initialFields
        : textFields;
      return searchFields.some((field) => field.includes(word));
    });
  }

  function filterWorks(works, { category, query, favorites }) {
    const favoriteIds = new Set(favorites);
    return works.filter((work) => {
      const inCategory = category === "fav" ? favoriteIds.has(work.id)
        : category === "all" || work.category === category;
      return inCategory && matchesQuery(work, query);
    });
  }

  function sortWorks(works, sortId, favorites) {
    const sorted = [...works];
    const byOrder = (a, b) => a.order - b.order;

    switch (sortId) {
      case "newest":
        return sorted.sort((a, b) => b.date.localeCompare(a.date) || byOrder(a, b));
      case "name":
        return sorted.sort((a, b) => a.title.localeCompare(b.title, "ko"));
      case "favorite": {
        const favoriteIds = new Set(favorites);
        return sorted.sort((a, b) =>
          Number(favoriteIds.has(b.id)) - Number(favoriteIds.has(a.id)) || byOrder(a, b)
        );
      }
      default:
        return sorted.sort(byOrder);
    }
  }

  function countByCategory(works, favorites) {
    const counts = { all: works.length, fav: 0, tool: 0, study: 0, game: 0, webtoon: 0 };
    const favoriteIds = new Set(favorites);
    for (const work of works) {
      if (categoryLabels.has(work.category)) counts[work.category] += 1;
      if (favoriteIds.has(work.id)) counts.fav += 1;
    }
    return counts;
  }

  function toggleFavorite(favorites, id) {
    return favorites.includes(id) ? favorites.filter((favorite) => favorite !== id) : [...favorites, id];
  }

  function isNew(work, todayStr, days = 14) {
    const age = calendarDay(todayStr) - calendarDay(work.date);
    return age >= 0 && age < days;
  }

  function defaultSaved() {
    return { version: 1, favorites: [], sort: "default" };
  }

  function parseSaved(text, validIds) {
    try {
      if (typeof text !== "string") return defaultSaved();
      const saved = JSON.parse(text);
      if (!Array.isArray(saved?.favorites)) return defaultSaved();
      if (saved.version !== undefined && saved.version !== 1) return defaultSaved();

      const allowed = new Set(validIds);
      const favorites = [...new Set(saved.favorites.filter((id) => typeof id === "string" && allowed.has(id)))];
      const sort = SORTS.some(({ id }) => id === saved.sort) ? saved.sort : "default";
      return { version: 1, favorites, sort };
    } catch {
      return defaultSaved();
    }
  }

  function serializeSaved(saved) {
    return JSON.stringify(saved);
  }

  const api = {
    CATEGORIES,
    SORTS,
    validateWorks,
    todayString,
    chosung,
    matchesQuery,
    filterWorks,
    sortWorks,
    countByCategory,
    toggleFavorite,
    isNew,
    defaultSaved,
    parseSaved,
    serializeSaved,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HubEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
