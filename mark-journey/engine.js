(function (root) {
  "use strict";

  const CERTAINTIES = ["확실", "추정", "논란"];
  const MODES = ["시작", "도보", "배"];
  const KINDS = ["머무심", "경유", "지역"];
  const BOOK_ABBR = { mark: "막", matthew: "마", luke: "눅", john: "요" };
  const VIEWS = {
    all: null,
    galilee: { west: 35.25, east: 35.80, south: 32.65, north: 33.00 },
    jerusalem: { west: 35.215, east: 35.265, south: 31.762, north: 31.790 },
  };
  const LINE_STYLE = {
    "도보": { color: "#b03a2e" },
    "배": { color: "#1f5f99" },
    "시작": { color: "#b03a2e" },
  };
  const DASH = { "확실": "", "추정": "7 5", "논란": "2 5" };
  const MAX_CHAPTERS_PER_STOP = 1000;

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function hasOwn(record, key) {
    return Object.prototype.hasOwnProperty.call(record, key);
  }

  function isPositiveInteger(value) {
    return Number.isSafeInteger(value) && value > 0;
  }

  function parseRef(ref) {
    if (typeof ref !== "string") return null;
    const match = /^([0-9]+):([0-9]+)$/.exec(ref);
    if (!match) return null;

    const chapter = Number(match[1]);
    const verse = Number(match[2]);
    return isPositiveInteger(chapter) && isPositiveInteger(verse) ? { chapter, verse } : null;
  }

  function compareParsedRefs(a, b) {
    return Math.sign(a.chapter - b.chapter || a.verse - b.verse);
  }

  function compareRef(a, b) {
    const first = parseRef(a);
    const second = parseRef(b);
    return first && second ? compareParsedRefs(first, second) : 0;
  }

  function readRange(stop) {
    if (!isRecord(stop)) return null;
    const start = parseRef(stop.ref);
    const end = parseRef(stop.refEnd);
    return start && end && compareParsedRefs(start, end) <= 0 ? { start, end } : null;
  }

  function formatRef(stop) {
    const range = readRange(stop);
    if (!range || typeof stop.gospel !== "string" || !stop.gospel) return null;

    const book = hasOwn(BOOK_ABBR, stop.gospel) ? BOOK_ABBR[stop.gospel] : stop.gospel;
    const { start, end } = range;
    const first = `${book} ${start.chapter}:${start.verse}`;
    if (compareParsedRefs(start, end) === 0) return first;
    const last = start.chapter === end.chapter ? end.verse : `${end.chapter}:${end.verse}`;
    return `${first}-${last}`;
  }

  function isValidBBox(bbox) {
    if (!isRecord(bbox)) return false;
    const { west, east, south, north } = bbox;
    return [west, east, south, north].every(Number.isFinite) && east > west && north > south;
  }

  function validate(data, geo) {
    if (!isRecord(data) || !Array.isArray(data.stops)) {
      return ["방문 기록(stops)은 배열이어야 합니다."];
    }
    if (!isRecord(data.places)) {
      return ["장소 목록(places)은 객체여야 합니다."];
    }

    const problems = [];
    for (const [index, stop] of data.stops.entries()) {
      const label = `${index + 1}번째 방문 기록`;
      if (!isRecord(stop)) {
        problems.push(`${label}은 객체여야 합니다.`);
        continue;
      }

      if (stop.order !== index + 1) {
        problems.push(`${label}의 순번(order)은 ${index + 1}이어야 합니다.`);
      }
      const start = parseRef(stop.ref);
      const end = parseRef(stop.refEnd);
      if (!start) problems.push(`${label}의 시작 장절(ref)이 올바르지 않습니다.`);
      if (!end) problems.push(`${label}의 끝 장절(refEnd)이 올바르지 않습니다.`);
      if (start && end && compareParsedRefs(start, end) > 0) {
        problems.push(`${label}의 끝 장절이 시작 장절보다 앞섭니다.`);
      }
      if (typeof stop.place !== "string" || !hasOwn(data.places, stop.place)) {
        problems.push(`${label}의 장소(place)가 장소 목록에 없습니다.`);
      }
      if (!MODES.includes(stop.mode)) problems.push(`${label}의 이동 방법(mode)이 올바르지 않습니다.`);
      if (!CERTAINTIES.includes(stop.certainty)) problems.push(`${label}의 확실도(certainty)가 올바르지 않습니다.`);
      if (!KINDS.includes(stop.kind)) problems.push(`${label}의 유형(kind)이 올바르지 않습니다.`);
      if (index === 0 && stop.mode !== MODES[0]) {
        problems.push("첫 방문 기록의 이동 방법은 '시작'이어야 합니다.");
      }
      if (index > 0 && stop.mode === MODES[0]) {
        problems.push(`${label}의 이동 방법에 '시작'을 쓸 수 없습니다.`);
      }
    }

    const bbox = isRecord(geo) && isValidBBox(geo.bbox) ? geo.bbox : null;
    if (geo !== undefined && !bbox) problems.push("지도의 좌표 범위(bbox)가 올바르지 않습니다.");
    for (const [id, place] of Object.entries(data.places)) {
      if (!isRecord(place)) {
        problems.push(`장소 '${id}'의 정보는 객체여야 합니다.`);
        continue;
      }

      const { lat, lon, locCertainty } = place;
      if (!Number.isFinite(lat) || lat < 29 || lat > 35) {
        problems.push(`장소 '${id}'의 위도(lat)는 29~35 사이의 숫자여야 합니다.`);
      }
      if (!Number.isFinite(lon) || lon < 33 || lon > 38) {
        problems.push(`장소 '${id}'의 경도(lon)는 33~38 사이의 숫자여야 합니다.`);
      }
      if (!CERTAINTIES.includes(locCertainty)) {
        problems.push(`장소 '${id}'의 위치 확실도(locCertainty)가 올바르지 않습니다.`);
      }
      if (bbox && Number.isFinite(lat) && Number.isFinite(lon) &&
          (lon < bbox.west || lon > bbox.east || lat < bbox.south || lat > bbox.north)) {
        problems.push(`장소 '${id}'의 좌표가 지도 범위(bbox) 밖에 있습니다.`);
      }
    }
    if (geo !== undefined) {
      if (!isRecord(geo) || !Array.isArray(geo.regions)) {
        problems.push("지역 목록(regions)은 배열이어야 합니다.");
      } else {
        for (const [index, region] of geo.regions.entries()) {
          if (!isRecord(region) || !Array.isArray(region.poly) || region.poly.length < 3) {
            problems.push(`${index + 1}번째 지역의 경계(poly)에는 점이 3개 이상 필요합니다.`);
          }
        }
      }
    }
    return problems;
  }

  function stopsInChapter(data, chapter) {
    if (!isRecord(data) || !Array.isArray(data.stops)) return [];
    if (chapter != null && !isPositiveInteger(chapter)) return [];

    const stops = chapter == null ? Array.from(data.stops) : data.stops.filter((stop) => {
      const range = readRange(stop);
      return range && range.start.chapter <= chapter && chapter <= range.end.chapter;
    });
    if (stops.some((stop) => !isRecord(stop) || !isPositiveInteger(stop.order))) return [];
    return stops.sort((a, b) => a.order - b.order);
  }

  function chapters(data) {
    if (!isRecord(data) || !Array.isArray(data.stops)) return [];

    const included = new Set();
    for (const stop of data.stops) {
      const range = readRange(stop);
      if (!range || range.end.chapter - range.start.chapter >= MAX_CHAPTERS_PER_STOP) continue;
      for (let chapter = range.start.chapter; chapter <= range.end.chapter; chapter++) {
        included.add(chapter);
      }
    }
    return Array.from(included).sort((a, b) => a - b);
  }

  function projector(bbox, width) {
    if (!isValidBBox(bbox)) return { error: "지도의 좌표 범위(bbox)가 올바르지 않습니다." };
    if (!Number.isFinite(width) || width <= 0) return { error: "지도 너비는 양수여야 합니다." };

    const { west, east, south, north } = bbox;
    const lonSpan = east - west;
    const latSpan = north - south;
    const k = Math.cos(((north + south) / 2) * Math.PI / 180);
    if (k <= 1e-12) return { error: "지도의 높이를 계산할 수 없습니다." };

    const height = Math.round(width * latSpan / (lonSpan * k));
    if (!Number.isFinite(height) || height <= 0) return { error: "지도의 높이를 계산할 수 없습니다." };
    return {
      width,
      height,
      x: (lon) => Number.isFinite(lon) ? (lon - west) / lonSpan * width : null,
      y: (lat) => Number.isFinite(lat) ? (north - lat) / latSpan * height : null,
    };
  }

  function toPath(points, proj, closed) {
    if (!Array.isArray(points) || !proj || typeof proj.x !== "function" || typeof proj.y !== "function") return "";

    const commands = [];
    for (const point of points) {
      if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return "";
      const x = proj.x(point[0]);
      const y = proj.y(point[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return "";
      const command = commands.length === 0 ? "M" : "L";
      commands.push(`${command} ${x.toFixed(1)},${y.toFixed(1)}`);
    }
    if (commands.length === 0) return "";
    if (closed) commands.push("Z");
    return commands.join(" ");
  }

  function hasVisit(stop) {
    return isRecord(stop) && isPositiveInteger(stop.order) && typeof stop.place === "string";
  }

  function segments(data, stops) {
    if (!Array.isArray(stops) || stops.length < 2) return [];

    const result = [];
    for (let index = 1; index < stops.length; index++) {
      const from = stops[index - 1];
      const to = stops[index];
      if (!hasVisit(from) || !hasVisit(to) || !MODES.includes(to.mode)) return [];

      const fromCertainty = CERTAINTIES.indexOf(from.certainty);
      const toCertainty = CERTAINTIES.indexOf(to.certainty);
      if (fromCertainty < 0 || toCertainty < 0) return [];
      result.push({
        from: from.order,
        to: to.order,
        fromPlace: from.place,
        toPlace: to.place,
        mode: to.mode,
        certainty: CERTAINTIES[Math.max(fromCertainty, toCertainty)],
        samePlace: from.place === to.place,
      });
    }
    return result;
  }

  function placeVisits(data, stops = data?.stops) {
    if (!Array.isArray(stops)) return null;

    const visits = new Map();
    for (const stop of stops) {
      if (!hasVisit(stop)) return null;
      if (!visits.has(stop.place)) visits.set(stop.place, []);
      visits.get(stop.place).push(stop.order);
    }
    for (const orders of visits.values()) orders.sort((a, b) => a - b);
    return Object.fromEntries(visits);
  }

  function summary(data) {
    if (!isRecord(data) || !Array.isArray(data.stops)) return null;

    const places = new Set();
    const certainty = Object.fromEntries(CERTAINTIES.map((value) => [value, 0]));
    const mode = Object.fromEntries(MODES.map((value) => [value, 0]));
    for (const stop of data.stops) {
      if (!isRecord(stop) || typeof stop.place !== "string" ||
          !CERTAINTIES.includes(stop.certainty) || !MODES.includes(stop.mode)) return null;
      places.add(stop.place);
      certainty[stop.certainty]++;
      mode[stop.mode]++;
    }
    return { stops: data.stops.length, places: places.size, certainty, mode };
  }

  function padRange(min, max, minSpan) {
    const span = max - min;
    const padding = Math.max(span * 0.15, (minSpan - span) / 2);
    return [min - padding, max + padding];
  }

  function fitBounds(data, stops, minSpan = 0.03) {
    if (!Array.isArray(stops) || stops.length === 0 ||
        !isRecord(data) || !isRecord(data.places) ||
        !Number.isFinite(minSpan) || minSpan <= 0) return null;

    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    for (const stop of stops) {
      if (!isRecord(stop) || typeof stop.place !== "string" || !hasOwn(data.places, stop.place)) return null;
      const place = data.places[stop.place];
      if (!isRecord(place) || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) return null;
      west = Math.min(west, place.lon);
      east = Math.max(east, place.lon);
      south = Math.min(south, place.lat);
      north = Math.max(north, place.lat);
    }
    [west, east] = padRange(west, east, minSpan);
    [south, north] = padRange(south, north, minSpan);
    return { west, east, south, north };
  }

  function inView(place, bbox) {
    if (!isRecord(place) || !isValidBBox(bbox)) return false;

    const { lon, lat } = place;
    return Number.isFinite(lon) && Number.isFinite(lat) &&
      lon >= bbox.west && lon <= bbox.east && lat >= bbox.south && lat <= bbox.north;
  }

  function clusters(data, stops) {
    if (!isRecord(data) || !isRecord(data.places)) return [];
    const selectedStops = stops === undefined ? data.stops : stops;
    if (!Array.isArray(selectedStops)) return [];

    const result = [];
    for (const view of ["galilee", "jerusalem"]) {
      const bbox = VIEWS[view];
      const ids = new Set();
      let longitudeSum = 0;
      let latitudeSum = 0;

      for (const stop of selectedStops) {
        if (!isRecord(stop) || typeof stop.place !== "string") continue;
        const id = stop.place;
        if (ids.has(id) || !hasOwn(data.places, id)) continue;

        const place = data.places[id];
        if (!inView(place, bbox)) continue;
        ids.add(id);
        longitudeSum += place.lon;
        latitudeSum += place.lat;
      }

      const count = ids.size;
      if (count >= 2) {
        result.push({
          view,
          count,
          places: Array.from(ids),
          lon: longitudeSum / count,
          lat: latitudeSum / count,
        });
      }
    }
    return result;
  }

  var GospelEngine = {
    CERTAINTIES, MODES, KINDS, BOOK_ABBR, VIEWS, LINE_STYLE, DASH,
    parseRef, compareRef, formatRef, validate, stopsInChapter, chapters, projector,
    toPath, segments, placeVisits, summary, fitBounds,
    inView, clusters,
  };
  root.GospelEngine = GospelEngine;
  if (typeof module !== "undefined" && module.exports) module.exports = GospelEngine;
})(typeof globalThis !== "undefined" ? globalThis : this);
