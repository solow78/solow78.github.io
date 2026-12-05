(function () {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var MAP_WIDTH = 720;
  var PLAY_INTERVAL_MS = 1600;
  var RESIZE_DELAY_MS = 150;
  var NARROW_SCALE_THRESHOLD = 0.75;
  var RECOVERY_URL = "https://www.rv.or.kr/read_recovery.php";
  var OPENBIBLE_URL = "https://www.openbible.info/geo/";

  var VIEW_TITLES = {
    galilee: "갈릴리 바다 주변",
    jerusalem: "예루살렘 주변"
  };

  var engine = window.GospelEngine;
  var geo = window.GOSPEL_GEO;
  var data = window.GOSPEL_DATA && window.GOSPEL_DATA.mark;

  var mapEl = document.getElementById("map");
  var mapErrorEl = document.querySelector(".map-error");
  var chapterSelectEl = document.getElementById("chapter-select");
  var viewButtonsEl = document.getElementById("view-buttons");
  var btnPrevEl = document.getElementById("btn-prev");
  var btnPlayEl = document.getElementById("btn-play");
  var btnNextEl = document.getElementById("btn-next");
  var stopListEl = document.getElementById("stop-list");
  var infoCardEl = document.getElementById("info-card");
  var legendEl = document.getElementById("legend");
  var notesEl = document.getElementById("notes");

  var state = {
    chapter: null,
    view: "all",
    selectedOrder: null,
    stops: [],
    isPlaying: false,
    playTimer: null,
    resizeTimer: null,
    lastMapWidth: 0
  };

  function clearEl(el) {
    while (el && el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function createEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function createSvgEl(tag, attrs, text) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v !== undefined && v !== null && v !== "") {
          el.setAttribute(k, String(v));
        }
      }
    }
    if (text !== undefined && text !== null) {
      el.textContent = String(text);
    }
    return el;
  }

  function getViewBbox(viewName) {
    var preset = engine.VIEWS && engine.VIEWS[viewName];
    return preset || geo.bbox;
  }

  function isPointVisible(x, y, proj, pad) {
    var p = pad === undefined ? 0 : pad;
    return x >= p && x <= proj.width - p && y >= p && y <= proj.height - p;
  }

  function findStopByOrder(order) {
    if (order === null || order === undefined) return null;
    for (var i = 0; i < state.stops.length; i++) {
      if (state.stops[i].order === order) return state.stops[i];
    }
    return null;
  }

  function findStopIndex(order) {
    if (order === null || order === undefined) return -1;
    for (var i = 0; i < state.stops.length; i++) {
      if (state.stops[i].order === order) return i;
    }
    return -1;
  }

  function getCertaintyClass(certainty) {
    if (certainty === "확실") return "badge-cert-sure";
    if (certainty === "추정") return "badge-cert-est";
    return "badge-cert-disputed";
  }

  function getModeClass(mode) {
    if (mode === "배") return "badge-mode-boat";
    if (mode === "시작") return "badge-mode-start";
    return "badge-mode-walk";
  }

  function getLineColor(mode) {
    if (engine.LINE_STYLE && engine.LINE_STYLE[mode] && engine.LINE_STYLE[mode].color) {
      return engine.LINE_STYLE[mode].color;
    }
    return "#b03a2e";
  }

  function getDashArray(certainty) {
    if (engine.DASH && typeof engine.DASH[certainty] === "string") {
      return engine.DASH[certainty];
    }
    return "";
  }

  /* 장 선택 옵션 채우기 */
  function populateChapters() {
    clearEl(chapterSelectEl);
    var allOpt = createEl("option", null, "전체");
    allOpt.value = "";
    chapterSelectEl.appendChild(allOpt);

    var chList = engine.chapters(data);
    for (var i = 0; i < chList.length; i++) {
      var ch = chList[i];
      var opt = createEl("option", null, ch + "장");
      opt.value = String(ch);
      chapterSelectEl.appendChild(opt);
    }
  }

  /* 보기 버튼 활성 표시 동기화 */
  function updateViewButtons() {
    var btns = viewButtonsEl.querySelectorAll("button[data-view]");
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      var active = btn.getAttribute("data-view") === state.view;
      if (active) {
        btn.classList.add("is-active");
        btn.setAttribute("aria-pressed", "true");
      } else {
        btn.classList.remove("is-active");
        btn.setAttribute("aria-pressed", "false");
      }
    }
  }

  /* 이전/다음/재생 버튼 상태 동기화 */
  function updatePlaybackControls() {
    var total = state.stops.length;
    var idx = findStopIndex(state.selectedOrder);
    var atEnd = total > 0 && idx >= total - 1;

    btnPrevEl.disabled = total === 0 || idx <= 0;
    btnNextEl.disabled = total === 0 || (idx !== -1 && idx >= total - 1);
    btnPlayEl.disabled = total === 0 || (!state.isPlaying && atEnd);

    if (state.isPlaying) {
      btnPlayEl.textContent = "일시정지";
      btnPlayEl.classList.add("is-playing");
      btnPlayEl.setAttribute("aria-pressed", "true");
    } else {
      btnPlayEl.textContent = "재생";
      btnPlayEl.classList.remove("is-playing");
      btnPlayEl.setAttribute("aria-pressed", "false");
    }
  }

  /* 재생 제어 */
  function stopPlay() {
    if (state.playTimer !== null) {
      window.clearInterval(state.playTimer);
      state.playTimer = null;
    }
    state.isPlaying = false;
    updatePlaybackControls();
  }

  function advancePlayStep() {
    if (state.stops.length === 0) {
      stopPlay();
      return;
    }
    var idx = findStopIndex(state.selectedOrder);
    var nextIdx = idx === -1 ? 0 : idx + 1;
    if (nextIdx >= state.stops.length) {
      stopPlay();
      return;
    }
    selectStop(state.stops[nextIdx].order, { fromPlay: true });
    if (nextIdx >= state.stops.length - 1) {
      stopPlay();
    }
  }

  function startPlay() {
    if (state.stops.length === 0) return;

    var idx = findStopIndex(state.selectedOrder);
    if (idx >= state.stops.length - 1) return;

    state.isPlaying = true;
    updatePlaybackControls();

    if (idx === -1) {
      selectStop(state.stops[0].order, { fromPlay: true });
      if (state.stops.length <= 1) {
        stopPlay();
        return;
      }
    }

    state.playTimer = window.setInterval(advancePlayStep, PLAY_INTERVAL_MS);
  }

  function togglePlay() {
    if (state.isPlaying) {
      stopPlay();
    } else {
      startPlay();
    }
  }

  /* SPEC-polish §4.2 자동 보기 전환: jerusalem -> galilee -> all (inView 사용) */
  function ensureViewForPlace(place) {
    if (!place || typeof engine.inView !== "function") return;
    var nextView = "all";
    if (engine.VIEWS && engine.VIEWS.jerusalem && engine.inView(place, engine.VIEWS.jerusalem)) {
      nextView = "jerusalem";
    } else if (engine.VIEWS && engine.VIEWS.galilee && engine.inView(place, engine.VIEWS.galilee)) {
      nextView = "galilee";
    }
    state.view = nextView;
    updateViewButtons();
  }

  function focusElementNoScroll(el) {
    if (!el || typeof el.focus !== "function") return;
    try {
      el.focus({ preventScroll: true });
    } catch (err) {
      el.focus();
    }
  }

  function focusMapPlace(placeId) {
    if (!mapEl || !placeId) return;
    var markers = mapEl.querySelectorAll(".place-marker[data-place]");
    for (var i = 0; i < markers.length; i++) {
      if (markers[i].getAttribute("data-place") === placeId) {
        focusElementNoScroll(markers[i]);
        break;
      }
    }
  }

  function focusMapCluster(viewName) {
    if (!mapEl || !viewName) return;
    var badges = mapEl.querySelectorAll(".cluster-badge[data-view]");
    for (var i = 0; i < badges.length; i++) {
      if (badges[i].getAttribute("data-view") === viewName) {
        focusElementNoScroll(badges[i]);
        break;
      }
    }
  }

  function focusViewButton(viewName) {
    if (!viewButtonsEl || !viewName) return;
    var btns = viewButtonsEl.querySelectorAll("button[data-view]");
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].getAttribute("data-view") === viewName) {
        focusElementNoScroll(btns[i]);
        break;
      }
    }
  }

  function selectStop(order, options) {
    var opts = options || {};
    if (!opts.fromPlay && state.isPlaying) {
      stopPlay();
    }

    var stop = findStopByOrder(order);
    if (!stop) return;

    state.selectedOrder = stop.order;
    var place = data.places[stop.place];
    if (place) {
      ensureViewForPlace(place);
    }

    highlightStopListItem(stop.order);
    renderMap();
    if (opts.restorePlaceFocus) {
      focusMapPlace(opts.restorePlaceFocus);
    }
    renderInfoCard();
    updatePlaybackControls();
  }

  function goPrev() {
    if (state.isPlaying) stopPlay();
    if (state.stops.length === 0) return;
    var idx = findStopIndex(state.selectedOrder);
    if (idx > 0) {
      selectStop(state.stops[idx - 1].order);
    }
  }

  function goNext() {
    if (state.isPlaying) stopPlay();
    if (state.stops.length === 0) return;
    var idx = findStopIndex(state.selectedOrder);
    if (idx === -1) {
      selectStop(state.stops[0].order);
    } else if (idx < state.stops.length - 1) {
      selectStop(state.stops[idx + 1].order);
    }
  }

  /* 장소 목록 렌더링 */
  function renderStopList() {
    clearEl(stopListEl);

    if (state.stops.length === 0) {
      var emptyLi = createEl("li", "stop-empty", "선택한 장에 기록된 장소가 없습니다.");
      stopListEl.appendChild(emptyLi);
      return;
    }

    for (var i = 0; i < state.stops.length; i++) {
      (function (stop) {
        var li = createEl("li", "stop-item");
        li.setAttribute("data-order", String(stop.order));
        li.setAttribute("tabindex", "0");
        li.setAttribute("role", "button");

        if (state.selectedOrder === stop.order) {
          li.classList.add("is-selected");
          li.setAttribute("aria-current", "step");
        }

        var orderBadge = createEl("span", "stop-order", stop.order);
        var body = createEl("div", "stop-body");
        var head = createEl("div", "stop-head");
        var refEl = createEl("span", "stop-ref", engine.formatRef(stop));
        var placeEl = createEl("span", "stop-place", stop.placeText);
        var eventEl = createEl("p", "stop-event", stop.event);

        head.appendChild(refEl);
        head.appendChild(placeEl);
        body.appendChild(head);
        body.appendChild(eventEl);

        li.appendChild(orderBadge);
        li.appendChild(body);

        li.addEventListener("click", function () {
          selectStop(stop.order);
        });

        li.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            selectStop(stop.order);
          }
        });

        stopListEl.appendChild(li);
      })(state.stops[i]);
    }
  }

  function scrollListItemIntoView(item) {
    if (!stopListEl || !item) return;
    var listRect = stopListEl.getBoundingClientRect();
    var itemRect = item.getBoundingClientRect();
    if (!listRect || !itemRect || listRect.height <= 0) return;

    var relTop = itemRect.top - listRect.top;
    var relBottom = itemRect.bottom - listRect.top;
    if (relTop < 0) {
      stopListEl.scrollTop += relTop;
    } else if (relBottom > stopListEl.clientHeight) {
      stopListEl.scrollTop += relBottom - stopListEl.clientHeight;
    }
  }

  function highlightStopListItem(order) {
    var items = stopListEl.querySelectorAll("li[data-order]");
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var isMatch = Number(item.getAttribute("data-order")) === order;
      if (isMatch) {
        item.classList.add("is-selected");
        item.setAttribute("aria-current", "step");
        scrollListItemIntoView(item);
      } else {
        item.classList.remove("is-selected");
        item.removeAttribute("aria-current");
      }
    }
  }

  /* 정보 카드 렌더링 */
  function renderInfoCard() {
    clearEl(infoCardEl);
    var stop = findStopByOrder(state.selectedOrder);

    if (!stop) {
      var sum = engine.summary(data);
      var heading = createEl("h2", "section-heading", (data.title || "여정") + " 여정 개요");
      var guide = createEl(
        "p",
        "info-guide",
        "목록이나 지도 위 장소를 선택하거나 재생 버튼을 눌러 기록 순서대로 이동 경로를 살펴보세요."
      );

      infoCardEl.appendChild(heading);
      infoCardEl.appendChild(guide);

      if (!sum) {
        infoCardEl.appendChild(
          createEl("p", "summary-breakdown", "자료 형식 오류로 요약 수치를 표시할 수 없습니다.")
        );
        return;
      }

      var grid = createEl("div", "summary-grid");

      var boxStops = createEl("div", "summary-box");
      boxStops.appendChild(createEl("span", "summary-box-label", "전체 기록 구간"));
      boxStops.appendChild(createEl("span", "summary-box-value", sum.stops + "개"));

      var boxPlaces = createEl("div", "summary-box");
      boxPlaces.appendChild(createEl("span", "summary-box-label", "방문 장소"));
      boxPlaces.appendChild(createEl("span", "summary-box-value", sum.places + "곳"));

      grid.appendChild(boxStops);
      grid.appendChild(boxPlaces);

      var modeLine = createEl(
        "p",
        "summary-breakdown",
        "이동 방법 — 시작 " +
          sum.mode["시작"] +
          " · 도보 " +
          sum.mode["도보"] +
          " · 배 " +
          sum.mode["배"]
      );
      var certLine = createEl(
        "p",
        "summary-breakdown",
        "위치 확실도 — 확실 " +
          sum.certainty["확실"] +
          " · 추정 " +
          sum.certainty["추정"] +
          " · 논란 " +
          sum.certainty["논란"]
      );

      infoCardEl.appendChild(grid);
      infoCardEl.appendChild(modeLine);
      infoCardEl.appendChild(certLine);

      if (state.chapter !== null) {
        var filterLine = createEl(
          "p",
          "summary-breakdown",
          "현재 보기: " + state.chapter + "장 (" + state.stops.length + "개 구간)"
        );
        infoCardEl.appendChild(filterLine);
      }
      return;
    }

    var place = data.places[stop.place];

    var topRow = createEl("div", "info-top");
    topRow.appendChild(createEl("span", "order-pill", "순서 " + stop.order + " / " + data.stops.length));
    topRow.appendChild(createEl("span", "ref-text", engine.formatRef(stop)));
    infoCardEl.appendChild(topRow);

    var titleEl = createEl("h2", "info-place", stop.placeText);
    if (place && place.name && place.name !== stop.placeText) {
      titleEl.appendChild(createEl("span", "info-place-std", "(" + place.name + ")"));
    }
    infoCardEl.appendChild(titleEl);

    infoCardEl.appendChild(createEl("p", "info-event", stop.event));

    var badges = createEl("div", "badge-row");
    badges.appendChild(createEl("span", "badge " + getModeClass(stop.mode), "이동: " + stop.mode));
    badges.appendChild(
      createEl("span", "badge " + getCertaintyClass(stop.certainty), "확실도: " + stop.certainty)
    );
    if (stop.kind) {
      badges.appendChild(createEl("span", "badge badge-kind", stop.kind));
    }
    infoCardEl.appendChild(badges);

    if (place && place.note) {
      infoCardEl.appendChild(createEl("p", "info-detail", "장소 참고: " + place.note));
    }

    if (stop.gathered && stop.gathered.length > 0) {
      infoCardEl.appendChild(
        createEl("p", "info-detail", "모여든 지역: " + stop.gathered.join(", "))
      );
    }

    if (stop.parallels && stop.parallels.length > 0) {
      infoCardEl.appendChild(
        createEl("p", "info-detail", "평행 기록: " + stop.parallels.join(", "))
      );
    }

    if (stop.parallelNote) {
      var parallelBox = createEl("div", "info-subblock");
      parallelBox.appendChild(createEl("h3", "info-subblock-title", "다른 복음서의 장소 정보"));
      parallelBox.appendChild(createEl("p", "info-subblock-text", stop.parallelNote));
      infoCardEl.appendChild(parallelBox);
    }

    var actions = createEl("div", "info-actions");
    var readLink = createEl("a", "read-link", "본문 읽기");
    readLink.setAttribute("href", RECOVERY_URL);
    readLink.setAttribute("target", "_blank");
    readLink.setAttribute("rel", "noopener");
    actions.appendChild(readLink);
    infoCardEl.appendChild(actions);
  }

  /* 현재 SVG 표시 배율 k = 화면폭 / viewBox폭 계산 */
  function measureMapScale(proj) {
    var rect = mapEl ? mapEl.getBoundingClientRect() : null;
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0) {
      return 1;
    }
    state.lastMapWidth = rect.width;
    var k = rect.width / proj.width;
    if (Number.isFinite(rect.height) && rect.height > 0 && proj.height > 0) {
      var kh = rect.height / proj.height;
      if (kh > 0 && kh < k) k = kh;
    }
    return k > 0.05 ? k : 1;
  }

  function svgPx(screenPx, k) {
    return screenPx / k;
  }

  function estimateTextWidth(text, fontSize) {
    var w = 0;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      var code = text.charCodeAt(i);
      if (code >= 0xac00 && code <= 0xd7a3) {
        w += fontSize * 0.98;
      } else if (ch === " " || ch === "·") {
        w += fontSize * 0.44;
      } else {
        w += fontSize * 0.64;
      }
    }
    return w;
  }

  /* 지도 SVG defs (배 화살표 마커 — 화면 기준 크기 고정) */
  function buildMapDefs(k) {
    var defs = createSvgEl("defs");
    var boatColor = getLineColor("배");
    var arrowSize = svgPx(9, k).toFixed(1);
    var dimSize = svgPx(8, k).toFixed(1);

    var markerActive = createSvgEl("marker", {
      id: "arrow-boat",
      viewBox: "0 0 10 10",
      refX: "15",
      refY: "5",
      markerWidth: arrowSize,
      markerHeight: arrowSize,
      orient: "auto",
      markerUnits: "userSpaceOnUse"
    });
    markerActive.appendChild(
      createSvgEl("path", {
        d: "M 0 1.2 L 9.5 5 L 0 8.8 L 2.2 5 Z",
        fill: boatColor
      })
    );

    var markerDim = createSvgEl("marker", {
      id: "arrow-boat-dim",
      viewBox: "0 0 10 10",
      refX: "15",
      refY: "5",
      markerWidth: dimSize,
      markerHeight: dimSize,
      orient: "auto",
      markerUnits: "userSpaceOnUse"
    });
    markerDim.appendChild(
      createSvgEl("path", {
        d: "M 0 1.2 L 9.5 5 L 0 8.8 L 2.2 5 Z",
        fill: boatColor,
        "fill-opacity": "0.28"
      })
    );

    defs.appendChild(markerActive);
    defs.appendChild(markerDim);
    return defs;
  }

  /* 위경도 은은한 격자선 (projector + toPath 사용) */
  function buildGridLines(bbox, proj) {
    var group = createSvgEl("g", { class: "layer-grid", "aria-hidden": "true" });
    var span = bbox.east - bbox.west;
    var step = span > 1 ? 0.5 : span > 0.2 ? 0.1 : 0.01;

    var startLon = Math.ceil(bbox.west / step) * step;
    for (var lon = startLon; lon < bbox.east; lon += step) {
      var dLon = engine.toPath(
        [
          [lon, bbox.south],
          [lon, bbox.north]
        ],
        proj,
        false
      );
      if (dLon) {
        group.appendChild(
          createSvgEl("path", {
            d: dLon,
            class: "map-grid-line",
            "vector-effect": "non-scaling-stroke"
          })
        );
      }
    }

    var startLat = Math.ceil(bbox.south / step) * step;
    for (var lat = startLat; lat < bbox.north; lat += step) {
      var dLat = engine.toPath(
        [
          [bbox.west, lat],
          [bbox.east, lat]
        ],
        proj,
        false
      );
      if (dLat) {
        group.appendChild(
          createSvgEl("path", {
            d: dLat,
            class: "map-grid-line",
            "vector-effect": "non-scaling-stroke"
          })
        );
      }
    }

    return group;
  }

  /* 겹침 판정 및 라벨 배치 (현재 k 기준 SVG 단위로 계산) */
  function boxesOverlap(a, b) {
    return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
  }

  function makeTextBox(tx, ty, text, fontSize, anchor, pad) {
    var w = estimateTextWidth(text, fontSize);
    var x1 = anchor === "start" ? tx : anchor === "end" ? tx - w : tx - w / 2;
    var x2 = x1 + w;
    var y1 = ty - fontSize * 0.92;
    var y2 = ty + fontSize * 0.28;
    return {
      x1: x1 - pad,
      y1: y1 - pad,
      x2: x2 + pad,
      y2: y2 + pad
    };
  }

  function hasOverlapWithAny(box, list) {
    for (var i = 0; i < list.length; i++) {
      if (boxesOverlap(box, list[i])) return true;
    }
    return false;
  }

  function chooseLabelPlacement(px, py, text, fontSize, proj, k, placedBoxes, isArea, mustPlace) {
    var pad = svgPx(3, k);
    var margin = svgPx(6, k);
    var offsetR = svgPx(isArea ? 22 : 9, k);
    var lineStep = fontSize * 1.15;

    var candidates = [
      { dx: offsetR, dy: fontSize * 0.35, anchor: "start" },
      { dx: -offsetR, dy: fontSize * 0.35, anchor: "end" },
      { dx: 0, dy: -(offsetR + fontSize * 0.35), anchor: "middle" },
      { dx: 0, dy: offsetR + fontSize * 1.05, anchor: "middle" },
      { dx: offsetR, dy: -offsetR * 0.85, anchor: "start" },
      { dx: -offsetR, dy: -offsetR * 0.85, anchor: "end" },
      { dx: offsetR, dy: offsetR + fontSize * 0.85, anchor: "start" },
      { dx: -offsetR, dy: offsetR + fontSize * 0.85, anchor: "end" },
      { dx: offsetR * 1.4, dy: -lineStep, anchor: "start" },
      { dx: -offsetR * 1.4, dy: -lineStep, anchor: "end" },
      { dx: offsetR * 1.4, dy: lineStep + fontSize * 0.4, anchor: "start" },
      { dx: -offsetR * 1.4, dy: lineStep + fontSize * 0.4, anchor: "end" }
    ];

    var best = null;
    var bestOverlapCount = Infinity;
    var bestScore = Infinity;

    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      var tx = px + c.dx;
      var ty = py + c.dy;
      var box = makeTextBox(tx, ty, text, fontSize, c.anchor, pad);

      /* 화면 안으로 클램프 (mustPlace이거나 살짝 걸린 경우) */
      if (box.x1 < margin) {
        var shiftR = margin - box.x1;
        tx += shiftR;
        box.x1 += shiftR;
        box.x2 += shiftR;
      } else if (box.x2 > proj.width - margin) {
        var shiftL = box.x2 - (proj.width - margin);
        tx -= shiftL;
        box.x1 -= shiftL;
        box.x2 -= shiftL;
      }
      if (box.y1 < margin) {
        var shiftD = margin - box.y1;
        ty += shiftD;
        box.y1 += shiftD;
        box.y2 += shiftD;
      } else if (box.y2 > proj.height - margin) {
        var shiftU = box.y2 - (proj.height - margin);
        ty -= shiftU;
        box.y1 -= shiftU;
        box.y2 -= shiftU;
      }

      var overlaps = 0;
      for (var j = 0; j < placedBoxes.length; j++) {
        if (boxesOverlap(box, placedBoxes[j])) overlaps++;
      }

      var score = overlaps * 100 + i * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestOverlapCount = overlaps;
        best = {
          x: tx,
          y: ty,
          anchor: c.anchor,
          box: box
        };
      }
      if (overlaps === 0) break;
    }

    if (!mustPlace && bestOverlapCount > 0) {
      return null;
    }

    placedBoxes.push(best.box);
    return best;
  }

  function showMapError(message) {
    if (!mapErrorEl) return;
    mapErrorEl.textContent = message;
    mapErrorEl.hidden = false;
  }

  function hideMapError() {
    if (!mapErrorEl) return;
    mapErrorEl.textContent = "";
    mapErrorEl.hidden = true;
  }

  /* 장소 마커·이름 클릭 시 해당 장소의 stop 선택 (여러 번 방문하거나 같은 좌표면 순환) */
  function handlePlaceClick(placeId, orders, options) {
    if (!orders || orders.length === 0) return;
    var opts = options || {};
    var currentPos = orders.indexOf(state.selectedOrder);
    var targetOrder =
      currentPos !== -1 && orders.length > 1
        ? orders[(currentPos + 1) % orders.length]
        : orders[0];
    var targetStop = findStopByOrder(targetOrder);
    var focusPlaceId = opts.restoreFocus
      ? (targetStop ? targetStop.place : placeId)
      : null;
    selectStop(targetOrder, focusPlaceId ? { restorePlaceFocus: focusPlaceId } : null);
  }

  /* 묶음 표지 클릭 / Enter: 해당 보기로 전환 (선택·재생 상태 유지) */
  function switchViewOnly(nextView, options) {
    if (!nextView || nextView === state.view) return;
    var opts = options || {};
    state.view = nextView;
    updateViewButtons();
    renderMap();
    if (opts.focusViewButton) {
      focusViewButton(nextView);
    }
  }

  /* 묶음 표지가 모든 장소 점 클릭 영역과 기존 라벨을 피하는 가장 가까운 빈자리 찾기 */
  function chooseClusterBadgePlacement(anchorX, anchorY, rectW, rectH, proj, k, placedBoxes, dotAvoidBoxes) {
    var margin = svgPx(8, k);
    var clearPad = svgPx(4, k);

    function makeCandidateBox(cx, cy) {
      return {
        x1: cx - rectW / 2 - clearPad,
        y1: cy - rectH / 2 - clearPad,
        x2: cx + rectW / 2 + clearPad,
        y2: cy + rectH / 2 + clearPad
      };
    }

    function isInsideMap(cx, cy) {
      return (
        cx - rectW / 2 >= margin &&
        cx + rectW / 2 <= proj.width - margin &&
        cy - rectH / 2 >= margin &&
        cy + rectH / 2 <= proj.height - margin
      );
    }

    var bestClean = null;
    var bestCleanDist = Infinity;
    var bestFallback = null;
    var bestFallbackScore = Infinity;

    function testPosition(cx, cy) {
      if (!isInsideMap(cx, cy)) return;
      var box = makeCandidateBox(cx, cy);
      var dotHit = hasOverlapWithAny(box, dotAvoidBoxes);
      var labelHit = hasOverlapWithAny(box, placedBoxes);
      var dx = cx - anchorX;
      var dy = cy - anchorY;
      var dist2 = dx * dx + dy * dy;

      if (!dotHit && !labelHit) {
        if (dist2 < bestCleanDist) {
          bestCleanDist = dist2;
          bestClean = { x: cx, y: cy, box: box };
        }
      } else {
        var score = (dotHit ? 1e9 : 0) + (labelHit ? 1e6 : 0) + dist2;
        if (score < bestFallbackScore) {
          bestFallbackScore = score;
          bestFallback = { x: cx, y: cy, box: box };
        }
      }
    }

    /* 1차: 방향성 오프셋 후보(서/남/북/동 및 대각선) */
    var xOffsets = [
      0,
      -(rectW * 0.55 + svgPx(18, k)),
      -(rectW * 0.65 + svgPx(32, k)),
      -(rectW * 0.8 + svgPx(48, k)),
      rectW * 0.55 + svgPx(18, k),
      rectW * 0.65 + svgPx(32, k)
    ];
    var yOffsets = [
      0,
      -(rectH * 0.9 + svgPx(14, k)),
      rectH * 0.9 + svgPx(14, k),
      -(rectH * 1.6 + svgPx(24, k)),
      rectH * 1.6 + svgPx(24, k),
      -(rectH * 2.4 + svgPx(34, k)),
      rectH * 2.4 + svgPx(34, k)
    ];

    for (var xi = 0; xi < xOffsets.length; xi++) {
      for (var yi = 0; yi < yOffsets.length; yi++) {
        testPosition(anchorX + xOffsets[xi], anchorY + yOffsets[yi]);
      }
    }

    /* 2차: 1차에서 못 찾으면 주변 영역 그리드 탐색으로 반드시 빈자리 확보 */
    if (!bestClean) {
      var minCx = margin + rectW / 2;
      var maxCx = proj.width - margin - rectW / 2;
      var minCy = Math.max(margin + rectH / 2, anchorY - svgPx(180, k));
      var maxCy = Math.min(proj.height - margin - rectH / 2, anchorY + svgPx(180, k));
      var stepX = Math.max(svgPx(16, k), (maxCx - minCx) / 14);
      var stepY = Math.max(svgPx(14, k), rectH * 0.55);

      for (var cy = minCy; cy <= maxCy; cy += stepY) {
        for (var cx = minCx; cx <= maxCx; cx += stepX) {
          testPosition(cx, cy);
        }
      }
    }

    var chosen = bestClean || bestFallback;
    if (!chosen) {
      var clampedX = Math.max(margin + rectW / 2, Math.min(proj.width - margin - rectW / 2, anchorX));
      var clampedY = Math.max(margin + rectH / 2, Math.min(proj.height - margin - rectH / 2, anchorY));
      chosen = { x: clampedX, y: clampedY, box: makeCandidateBox(clampedX, clampedY) };
    }
    return chosen;
  }

  /* 지도 전체 렌더링 — SPEC §5.2 + SPEC-polish §4.1~§4.4 준수 */
  function renderMap() {
    var bbox = getViewBbox(state.view);
    var proj = engine.projector(bbox, MAP_WIDTH);
    if (!proj || proj.error) {
      var reason = proj && proj.error ? proj.error : "지도 좌표를 계산할 수 없습니다.";
      showMapError("지도를 그릴 수 없습니다: " + reason);
      return;
    }

    hideMapError();
    clearEl(mapEl);

    mapEl.setAttribute("viewBox", "0 0 " + proj.width + " " + proj.height);

    var k = measureMapScale(proj);
    var isNarrow = k < NARROW_SCALE_THRESHOLD;

    var haloWidth = svgPx(3.5, k).toFixed(2);
    var fontPlace = svgPx(13, k);
    var fontPlaceSelected = svgPx(15, k);
    var fontCluster = svgPx(13, k);
    var fontRegion = svgPx(13, k);
    var fontWater = svgPx(12, k);
    var fontDetail = svgPx(11, k);

    mapEl.appendChild(buildMapDefs(k));

    /* 전체 보기일 때 묶음 계산 (SPEC-polish §4.1) */
    var clusterList = [];
    var clusteredPlaces = {};
    if (state.view === "all" && typeof engine.clusters === "function") {
      clusterList = engine.clusters(data, state.stops) || [];
      for (var clIdx = 0; clIdx < clusterList.length; clIdx++) {
        var clPlaces = clusterList[clIdx].places || [];
        for (var cpIdx = 0; cpIdx < clPlaces.length; cpIdx++) {
          clusteredPlaces[clPlaces[cpIdx]] = true;
        }
      }
    }

    /* 1. 바탕 */
    var bgLayer = createSvgEl("g", { class: "layer-bg" });
    bgLayer.appendChild(
      createSvgEl("rect", {
        x: 0,
        y: 0,
        width: proj.width,
        height: proj.height,
        class: "map-bg"
      })
    );
    bgLayer.appendChild(buildGridLines(bbox, proj));
    mapEl.appendChild(bgLayer);

    /* 2. 지역 (색, 점선 테두리 — 이름은 묶음 표지·장소 이름과 겹치지 않게 나중에 배치할 목록에 수집) */
    var regionsLayer = createSvgEl("g", { class: "layer-regions" });
    var regionLabelsLayer = createSvgEl("g", { class: "layer-region-labels" });
    var pendingBgLabels = [];
    var regions = geo.regions || [];
    for (var r = 0; r < regions.length; r++) {
      var reg = regions[r];
      var regPath = engine.toPath(reg.poly, proj, true);
      if (regPath) {
        regionsLayer.appendChild(
          createSvgEl("path", {
            d: regPath,
            fill: reg.color,
            class: "region-poly",
            "data-region": reg.id,
            "vector-effect": "non-scaling-stroke"
          })
        );
      }
      if (reg.label && reg.label.length >= 2) {
        var rlx = proj.x(reg.label[0]);
        var rly = proj.y(reg.label[1]);
        if (isPointVisible(rlx, rly, proj, svgPx(14, k))) {
          pendingBgLabels.push({
            layer: regionLabelsLayer,
            x: rlx,
            y: rly,
            text: reg.name,
            fontSize: fontRegion,
            className: "region-label",
            anchor: "middle"
          });
        }
      }
    }
    mapEl.appendChild(regionsLayer);

    /* 3. 바다 · 호수 */
    var watersLayer = createSvgEl("g", { class: "layer-waters" });
    var waters = geo.waters || [];
    for (var w = 0; w < waters.length; w++) {
      var water = waters[w];
      var waterPath = engine.toPath(water.poly, proj, true);
      if (waterPath) {
        watersLayer.appendChild(
          createSvgEl("path", {
            d: waterPath,
            class: "water-poly water-" + (water.kind || "sea"),
            "data-water": water.id,
            "vector-effect": "non-scaling-stroke"
          })
        );
      }
      if (water.label && water.label.length >= 2) {
        var wlx = proj.x(water.label[0]);
        var wly = proj.y(water.label[1]);
        if (isPointVisible(wlx, wly, proj, svgPx(14, k))) {
          pendingBgLabels.push({
            layer: watersLayer,
            x: wlx,
            y: wly,
            text: water.name,
            fontSize: fontWater,
            className: "water-label",
            anchor: "middle"
          });
        }
      }
    }
    mapEl.appendChild(watersLayer);

    /* 4. 요단강 */
    var riversLayer = createSvgEl("g", { class: "layer-rivers" });
    var rivers = geo.rivers || [];
    for (var rv = 0; rv < rivers.length; rv++) {
      var river = rivers[rv];
      var riverPath = engine.toPath(river.line, proj, false);
      if (riverPath) {
        riversLayer.appendChild(
          createSvgEl("path", {
            d: riverPath,
            class: "river-line",
            "data-river": river.id,
            "vector-effect": "non-scaling-stroke"
          })
        );
      }
      if (!isNarrow && river.label && river.label.length >= 2) {
        var rvx = proj.x(river.label[0]);
        var rvy = proj.y(river.label[1]);
        if (isPointVisible(rvx, rvy, proj, svgPx(14, k))) {
          pendingBgLabels.push({
            layer: riversLayer,
            x: rvx + svgPx(7, k),
            y: rvy,
            text: river.name,
            fontSize: fontDetail,
            className: "river-label",
            anchor: "start"
          });
        }
      }
    }
    mapEl.appendChild(riversLayer);
    mapEl.appendChild(regionLabelsLayer); /* 기획자 수정(12-05, 사용자 허락): 지역 이름을 바다·강 위로 */

    /* 4.5. 예루살렘 보기의 윤곽 (SPEC-polish §4.3: 지역·물 위, 경로선 아래) */
    var detailLayer = null;
    var pendingJerusalemLabels = [];
    if (state.view === "jerusalem" && geo.detail && geo.detail.jerusalem) {
      var jDetail = geo.detail.jerusalem;
      detailLayer = createSvgEl("g", { class: "layer-jerusalem-detail" });

      if (jDetail.templeMount) {
        var tmPath = engine.toPath(jDetail.templeMount, proj, true);
        if (tmPath) {
          detailLayer.appendChild(
            createSvgEl("path", {
              d: tmPath,
              class: "jerusalem-temple-mount",
              fill: "#d9c7a0",
              stroke: "#8a6a44",
              "stroke-width": "1.5",
              "vector-effect": "non-scaling-stroke"
            })
          );
        }
      }

      if (jDetail.walls) {
        var wallsPath = engine.toPath(jDetail.walls, proj, true);
        if (wallsPath) {
          detailLayer.appendChild(
            createSvgEl("path", {
              d: wallsPath,
              class: "jerusalem-walls",
              fill: "none",
              stroke: "#8a6a44",
              "stroke-width": "2",
              "stroke-dasharray": "5 3",
              "vector-effect": "non-scaling-stroke"
            })
          );
        }
      }

      if (jDetail.kidron) {
        var kidronPath = engine.toPath(jDetail.kidron, proj, false);
        if (kidronPath) {
          detailLayer.appendChild(
            createSvgEl("path", {
              d: kidronPath,
              class: "jerusalem-kidron",
              fill: "none",
              stroke: "#5a8db5",
              "stroke-width": "1.5",
              "vector-effect": "non-scaling-stroke"
            })
          );
        }
      }

      var jLabels = jDetail.labels || [];
      var jMarginCheck = svgPx(6, k);
      for (var jl = 0; jl < jLabels.length; jl++) {
        var lbl = jLabels[jl];
        var jlx = proj.x(lbl.lon);
        var jly = proj.y(lbl.lat);
        if (!isPointVisible(jlx, jly, proj, jMarginCheck)) continue;
        pendingJerusalemLabels.push({
          name: lbl.name,
          x: jlx,
          y: jly
        });
      }

      mapEl.appendChild(detailLayer);
    }

    /* 5. 도시 (작은 회색 점; 좁은 화면 k < 0.75에서는 이름 생략) */
    var citiesLayer = createSvgEl("g", { class: "layer-cities" });
    var cities = geo.cities || [];
    var cityDotR = svgPx(3, k).toFixed(1);
    for (var c = 0; c < cities.length; c++) {
      var city = cities[c];
      var cx = proj.x(city.lon);
      var cy = proj.y(city.lat);
      if (!isPointVisible(cx, cy, proj, svgPx(8, k))) continue;

      citiesLayer.appendChild(
        createSvgEl("circle", {
          cx: cx.toFixed(1),
          cy: cy.toFixed(1),
          r: cityDotR,
          class: "city-dot",
          "vector-effect": "non-scaling-stroke"
        })
      );
      if (!isNarrow) {
        pendingBgLabels.push({
          layer: citiesLayer,
          x: cx + svgPx(6, k),
          y: cy + fontDetail * 0.35,
          text: city.name,
          fontSize: fontDetail,
          className: "city-label",
          anchor: "start"
        });
      }
    }
    mapEl.appendChild(citiesLayer);

    /* 6. 경로선 */
    var routesLayer = createSvgEl("g", { class: "layer-routes" });
    var dimRoutes = createSvgEl("g", { class: "routes-dim-group" });
    var activeRoutes = createSvgEl("g", { class: "routes-active-group" });

    var segs = engine.segments(data, state.stops);
    var hasSelection = state.selectedOrder !== null;

    for (var s = 0; s < segs.length; s++) {
      var seg = segs[s];
      if (seg.samePlace) continue;

      var fromPlace = data.places[seg.fromPlace];
      var toPlace = data.places[seg.toPlace];
      if (!fromPlace || !toPlace) continue;

      var segPath = engine.toPath(
        [
          [fromPlace.lon, fromPlace.lat],
          [toPlace.lon, toPlace.lat]
        ],
        proj,
        false
      );
      if (!segPath) continue;

      var isDim = hasSelection && seg.to > state.selectedOrder;
      var isCurrent = hasSelection && seg.to === state.selectedOrder;

      var routeClass = "route-line";
      if (hasSelection) {
        if (isDim) {
          routeClass += " route-dim";
        } else {
          routeClass += " route-active";
          if (isCurrent) routeClass += " route-current";
        }
      }

      var attrs = {
        d: segPath,
        class: routeClass,
        stroke: getLineColor(seg.mode),
        "stroke-dasharray": getDashArray(seg.certainty),
        "vector-effect": "non-scaling-stroke",
        "data-from": seg.from,
        "data-to": seg.to,
        "data-mode": seg.mode
      };

      if (seg.mode === "배") {
        attrs["marker-end"] = isDim ? "url(#arrow-boat-dim)" : "url(#arrow-boat)";
      }

      var lineEl = createSvgEl("path", attrs);
      if (isDim) {
        dimRoutes.appendChild(lineEl);
      } else {
        activeRoutes.appendChild(lineEl);
      }
    }

    routesLayer.appendChild(dimRoutes);
    routesLayer.appendChild(activeRoutes);
    mapEl.appendChild(routesLayer);

    /* 7. 장소 점 & 8. 장소 이름 + 묶음 표지 */
    var clusterLeadersLayer = createSvgEl("g", { class: "layer-cluster-leaders", "aria-hidden": "true" });
    var placesLayer = createSvgEl("g", { class: "layer-places" });
    var labelsLayer = createSvgEl("g", { class: "layer-place-labels" });
    var clustersLayer = createSvgEl("g", { class: "layer-clusters" });

    var visits = engine.placeVisits(data, state.stops) || {};
    var selectedStop = findStopByOrder(state.selectedOrder);
    var selectedPlaceId = selectedStop ? selectedStop.place : null;

    var placeIds = Object.keys(visits);
    placeIds.sort(function (a, b) {
      if (a === selectedPlaceId) return 1;
      if (b === selectedPlaceId) return -1;
      var pa = data.places[a];
      var pb = data.places[b];
      var areaA = pa && pa.area ? 0 : 1;
      var areaB = pb && pb.area ? 0 : 1;
      return areaA - areaB;
    });

    /* 동일 좌표에 겹친 장소들끼리 점 클릭 시 순환할 수 있도록 좌표 키별 주문 목록 수집 */
    var coordOrdersMap = {};
    for (var co = 0; co < placeIds.length; co++) {
      var cid = placeIds[co];
      var cp = data.places[cid];
      if (!cp) continue;
      var coordKey = cp.lat + "," + cp.lon;
      if (!coordOrdersMap[coordKey]) coordOrdersMap[coordKey] = [];
      var cOrders = visits[cid] || [];
      for (var ci = 0; ci < cOrders.length; ci++) {
        coordOrdersMap[coordKey].push(cOrders[ci]);
      }
    }
    var coordKeys = Object.keys(coordOrdersMap);
    for (var ck = 0; ck < coordKeys.length; ck++) {
      coordOrdersMap[coordKeys[ck]].sort(function (a, b) {
        return a - b;
      });
    }

    var dotRNormal = svgPx(5, k).toFixed(1);
    var dotRSelected = svgPx(7, k).toFixed(1);
    var ringRSelected = svgPx(11.5, k).toFixed(1);
    var areaR = svgPx(state.view === "all" ? 18 : 24, k).toFixed(1);
    var dotAvoidPad = svgPx(11, k);
    var dotAvoidSelectedPad = svgPx(14, k);

    var visibleForLabels = [];
    var dotAvoidBoxes = [];

    for (var p = 0; p < placeIds.length; p++) {
      (function (placeId) {
        var place = data.places[placeId];
        var orders = visits[placeId];
        if (!place || !orders || orders.length === 0) return;

        var px = proj.x(place.lon);
        var py = proj.y(place.lat);
        if (!isPointVisible(px, py, proj, -svgPx(10, k))) return;

        var sharedOrders = coordOrdersMap[place.lat + "," + place.lon] || orders;

        var isSelected = placeId === selectedPlaceId;
        var hitR = isSelected ? dotAvoidSelectedPad : dotAvoidPad;
        dotAvoidBoxes.push({
          x1: px - hitR,
          y1: py - hitR,
          x2: px + hitR,
          y2: py + hitR
        });

        var isVisited = false;
        if (hasSelection) {
          for (var idxOrd = 0; idxOrd < orders.length; idxOrd++) {
            if (orders[idxOrd] <= state.selectedOrder) {
              isVisited = true;
              break;
            }
          }
        }
        var isDimPlace = hasSelection && !isVisited;

        var markerG = createSvgEl("g", {
          class: "place-marker" + (isSelected ? " is-selected" : ""),
          "data-place": placeId,
          tabindex: "0",
          role: "button",
          "aria-label": place.name + " (순서 " + orders.join(", ") + ")"
        });

        markerG.appendChild(
          createSvgEl("title", null, place.name + " (" + orders.join("·") + ")")
        );

        if (place.area) {
          var areaClass = "place-area";
          if (isSelected) areaClass += " is-selected";
          else if (isDimPlace) areaClass += " is-dim";

          markerG.appendChild(
            createSvgEl("circle", {
              cx: px.toFixed(1),
              cy: py.toFixed(1),
              r: areaR,
              class: areaClass,
              "vector-effect": "non-scaling-stroke"
            })
          );
        } else {
          if (isSelected) {
            markerG.appendChild(
              createSvgEl("circle", {
                cx: px.toFixed(1),
                cy: py.toFixed(1),
                r: ringRSelected,
                class: "place-selected-ring",
                "vector-effect": "non-scaling-stroke"
              })
            );
          }
          var dotClass = "place-dot";
          if (isSelected) dotClass += " is-selected";
          else if (isDimPlace) dotClass += " is-dim";
          else if (isVisited) dotClass += " is-visited";

          markerG.appendChild(
            createSvgEl("circle", {
              cx: px.toFixed(1),
              cy: py.toFixed(1),
              r: isSelected ? dotRSelected : dotRNormal,
              class: dotClass,
              "vector-effect": "non-scaling-stroke"
            })
          );
        }

        markerG.addEventListener("click", function () {
          handlePlaceClick(placeId, sharedOrders);
        });
        markerG.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handlePlaceClick(placeId, orders, { restoreFocus: true });
          }
        });

        placesLayer.appendChild(markerG);

        /* 전체 보기 묶음에 든 장소는 이름을 생략 (선택된 장소는 항상 표시) */
        var hideByCluster = state.view === "all" && clusteredPlaces[placeId] && !isSelected;
        if (!hideByCluster && isPointVisible(px, py, proj, 0)) {
          visibleForLabels.push({
            placeId: placeId,
            place: place,
            orders: orders,
            px: px,
            py: py,
            isSelected: isSelected,
            isDim: isDimPlace
          });
        }
      })(placeIds[p]);
    }

    /* 충돌 검사 박스 목록: 선택 장소 이름 -> 묶음 표지 -> 예루살렘 윤곽 이름 -> 일반 장소 이름 -> 배경 라벨 */
    var placedBoxes = [];

    /* 1) 선택 장소 이름 최우선 배치 (절대 생략 안 함) */
    visibleForLabels.sort(function (a, b) {
      if (a.isSelected && !b.isSelected) return -1;
      if (!a.isSelected && b.isSelected) return 1;
      return a.orders[0] - b.orders[0];
    });

    var labelNodes = [];
    for (var lsIdx = 0; lsIdx < visibleForLabels.length; lsIdx++) {
      (function (item) {
        if (!item.isSelected) return;
        var labelText = item.place.name + " " + item.orders.join("·");
        var pos = chooseLabelPlacement(
          item.px,
          item.py,
          labelText,
          fontPlaceSelected,
          proj,
          k,
          placedBoxes,
          !!item.place.area,
          true
        );
        var labelEl = createSvgEl(
          "text",
          {
            x: pos.x.toFixed(1),
            y: pos.y.toFixed(1),
            "text-anchor": pos.anchor,
            "font-size": fontPlaceSelected.toFixed(2),
            "stroke-width": haloWidth,
            class: "place-label is-selected",
            "data-place-label": item.placeId,
            role: "button"
          },
          labelText
        );
        labelEl.addEventListener("click", function () {
          handlePlaceClick(item.placeId, item.orders);
        });
        labelNodes.push({ isSelected: true, el: labelEl });
      })(visibleForLabels[lsIdx]);
    }

    /* 2) 전체 보기 묶음 표지 배치 — 모든 장소 점 클릭 영역을 피해 빈자리에 두고 평균 위치까지 지시선 연결 */
    var badgePadX = svgPx(11, k);
    var badgePadY = svgPx(6, k);

    for (var bIdx = 0; bIdx < clusterList.length; bIdx++) {
      (function (cl) {
        var anchorX = proj.x(cl.lon);
        var anchorY = proj.y(cl.lat);
        var viewTitle = VIEW_TITLES[cl.view] || cl.view;
        var badgeText = viewTitle + " " + cl.count + "곳";

        var textW = estimateTextWidth(badgeText, fontCluster);
        var rectW = textW + badgePadX * 2;
        var rectH = fontCluster * 1.4 + badgePadY * 2;
        var rx = rectH / 2;

        var chosen = chooseClusterBadgePlacement(
          anchorX,
          anchorY,
          rectW,
          rectH,
          proj,
          k,
          placedBoxes,
          dotAvoidBoxes
        );
        var bx = chosen.x;
        var by = chosen.y;
        placedBoxes.push(chosen.box);

        /* 표지가 평균 위치에서 이동한 경우 짧은 지시선으로 평균 위치 연결 */
        var moveDist = Math.hypot(bx - anchorX, by - anchorY);
        if (moveDist > svgPx(4, k)) {
          clusterLeadersLayer.appendChild(
            createSvgEl("line", {
              x1: anchorX.toFixed(1),
              y1: anchorY.toFixed(1),
              x2: bx.toFixed(1),
              y2: by.toFixed(1),
              class: "cluster-leader",
              "vector-effect": "non-scaling-stroke"
            })
          );
        }

        var badgeG = createSvgEl("g", {
          class: "cluster-badge",
          "data-view": cl.view,
          tabindex: "0",
          role: "button",
          "aria-label": badgeText
        });
        badgeG.appendChild(
          createSvgEl("rect", {
            x: (bx - rectW / 2).toFixed(1),
            y: (by - rectH / 2).toFixed(1),
            width: rectW.toFixed(1),
            height: rectH.toFixed(1),
            rx: rx.toFixed(1),
            ry: rx.toFixed(1),
            class: "cluster-badge-bg",
            "vector-effect": "non-scaling-stroke"
          })
        );
        badgeG.appendChild(
          createSvgEl(
            "text",
            {
              x: bx.toFixed(1),
              y: (by + fontCluster * 0.36).toFixed(1),
              "text-anchor": "middle",
              "font-size": fontCluster.toFixed(2),
              "stroke-width": haloWidth,
              class: "cluster-badge-text"
            },
            badgeText
          )
        );

        badgeG.addEventListener("click", function () {
          switchViewOnly(cl.view);
        });
        badgeG.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            switchViewOnly(cl.view, { focusViewButton: true });
          }
        });

        clustersLayer.appendChild(badgeG);
      })(clusterList[bIdx]);
    }

    /* 2.5) 예루살렘 윤곽 이름 배치 — 선택 장소 이름과 겹치지 않는 후보로 이동, 빈자리 없으면 생략 */
    if (detailLayer && pendingJerusalemLabels.length > 0) {
      var jPad = svgPx(3, k);
      var jMargin = svgPx(6, k);
      for (var pjl = 0; pjl < pendingJerusalemLabels.length; pjl++) {
        var jItem = pendingJerusalemLabels[pjl];
        var jCandidates = [
          { dx: 0, dy: 0, anchor: "middle" },
          { dx: svgPx(6, k), dy: 0, anchor: "start" },
          { dx: -svgPx(6, k), dy: 0, anchor: "end" },
          { dx: 0, dy: -fontDetail * 1.25, anchor: "middle" },
          { dx: 0, dy: fontDetail * 1.35, anchor: "middle" },
          { dx: svgPx(8, k), dy: -fontDetail * 1.15, anchor: "start" },
          { dx: -svgPx(8, k), dy: -fontDetail * 1.15, anchor: "end" },
          { dx: svgPx(8, k), dy: fontDetail * 1.25, anchor: "start" },
          { dx: -svgPx(8, k), dy: fontDetail * 1.25, anchor: "end" },
          { dx: 0, dy: -fontDetail * 2.4, anchor: "middle" },
          { dx: 0, dy: fontDetail * 2.5, anchor: "middle" }
        ];

        var jChosen = null;
        for (var jc = 0; jc < jCandidates.length; jc++) {
          var cand = jCandidates[jc];
          var jtx = jItem.x + cand.dx;
          var jty = jItem.y + cand.dy;
          var jBox = makeTextBox(jtx, jty, jItem.name, fontDetail, cand.anchor, jPad);
          if (jBox.x1 < jMargin) {
            var jShiftR = jMargin - jBox.x1;
            jtx += jShiftR;
            jBox.x1 += jShiftR;
            jBox.x2 += jShiftR;
          } else if (jBox.x2 > proj.width - jMargin) {
            var jShiftL = jBox.x2 - (proj.width - jMargin);
            jtx -= jShiftL;
            jBox.x1 -= jShiftL;
            jBox.x2 -= jShiftL;
          }
          if (jBox.y1 < jMargin || jBox.y2 > proj.height - jMargin) {
            continue;
          }
          if (!hasOverlapWithAny(jBox, placedBoxes)) {
            jChosen = { x: jtx, y: jty, anchor: cand.anchor, box: jBox };
            break;
          }
        }

        if (jChosen) {
          detailLayer.appendChild(
            createSvgEl(
              "text",
              {
                x: jChosen.x.toFixed(1),
                y: jChosen.y.toFixed(1),
                "text-anchor": jChosen.anchor,
                "font-size": fontDetail.toFixed(2),
                "stroke-width": haloWidth,
                class: "jerusalem-detail-label"
              },
              jItem.name
            )
          );
          placedBoxes.push(jChosen.box);
        }
      }
    }

    /* 3) 나머지 장소 이름 배치 (겹치면 생략 — 점은 남음) */
    for (var l = 0; l < visibleForLabels.length; l++) {
      (function (item) {
        if (item.isSelected) return;
        var labelText = item.place.name + " " + item.orders.join("·");
        var pos = chooseLabelPlacement(
          item.px,
          item.py,
          labelText,
          fontPlace,
          proj,
          k,
          placedBoxes,
          !!item.place.area,
          false
        );
        if (!pos) return;

        var lblClass = "place-label";
        if (item.isDim) lblClass += " is-dim";

        var labelEl = createSvgEl(
          "text",
          {
            x: pos.x.toFixed(1),
            y: pos.y.toFixed(1),
            "text-anchor": pos.anchor,
            "font-size": fontPlace.toFixed(2),
            "stroke-width": haloWidth,
            class: lblClass,
            "data-place-label": item.placeId,
            role: "button"
          },
          labelText
        );
        labelEl.addEventListener("click", function () {
          handlePlaceClick(item.placeId, item.orders);
        });

        labelNodes.push({
          isSelected: false,
          el: labelEl
        });
      })(visibleForLabels[l]);
    }

    for (var ln = 0; ln < labelNodes.length; ln++) {
      if (!labelNodes[ln].isSelected) {
        labelsLayer.appendChild(labelNodes[ln].el);
      }
    }
    for (var ls = 0; ls < labelNodes.length; ls++) {
      if (labelNodes[ls].isSelected) {
        labelsLayer.appendChild(labelNodes[ls].el);
      }
    }

    /* 4) 배경 라벨(지역·바다·강·도시)은 위 라벨들과 겹치지 않는 것만 배치 */
    var bgPad = svgPx(2, k);
    for (var bgIdx = 0; bgIdx < pendingBgLabels.length; bgIdx++) {
      var bgl = pendingBgLabels[bgIdx];
      var bglBox = makeTextBox(bgl.x, bgl.y, bgl.text, bgl.fontSize, bgl.anchor, bgPad);
      if (
        bglBox.x1 < svgPx(2, k) ||
        bglBox.x2 > proj.width - svgPx(2, k) ||
        bglBox.y1 < svgPx(2, k) ||
        bglBox.y2 > proj.height - svgPx(2, k)
      ) {
        continue;
      }
      if (hasOverlapWithAny(bglBox, placedBoxes)) continue;
      placedBoxes.push(bglBox);
      bgl.layer.appendChild(
        createSvgEl(
          "text",
          {
            x: bgl.x.toFixed(1),
            y: bgl.y.toFixed(1),
            "text-anchor": bgl.anchor,
            "font-size": bgl.fontSize.toFixed(2),
            "stroke-width": haloWidth,
            class: bgl.className
          },
          bgl.text
        )
      );
    }

    mapEl.appendChild(clusterLeadersLayer);
    mapEl.appendChild(placesLayer);
    mapEl.appendChild(labelsLayer);
    mapEl.appendChild(clustersLayer);
  }

  /* 지도 크기 변경 시 150ms 디바운스로 글자 크기·겹침 재계산 (포커스 보존) */
  function scheduleResizeRender() {
    if (state.resizeTimer !== null) {
      window.clearTimeout(state.resizeTimer);
    }
    state.resizeTimer = window.setTimeout(function () {
      state.resizeTimer = null;
      if (!mapEl) return;
      var rect = mapEl.getBoundingClientRect();
      if (rect && rect.width > 0 && Math.abs(rect.width - state.lastMapWidth) >= 1) {
        var active = document.activeElement;
        var savedPlace = null;
        var savedClusterView = null;
        if (active && mapEl.contains(active)) {
          if (active.classList && active.classList.contains("place-marker")) {
            savedPlace = active.getAttribute("data-place");
          } else if (active.classList && active.classList.contains("cluster-badge")) {
            savedClusterView = active.getAttribute("data-view");
          }
        }

        renderMap();

        if (savedPlace) {
          focusMapPlace(savedPlace);
        } else if (savedClusterView) {
          focusMapCluster(savedClusterView);
        }
      }
    }, RESIZE_DELAY_MS);
  }

  /* 범례 렌더링 */
  function createLineSwatch(color, dash, withArrow) {
    var svg = createSvgEl("svg", {
      class: "legend-svg",
      width: "38",
      height: "14",
      viewBox: "0 0 38 14",
      "aria-hidden": "true"
    });
    var endX = withArrow ? 30 : 35;
    svg.appendChild(
      createSvgEl("line", {
        x1: "2",
        y1: "7",
        x2: String(endX),
        y2: "7",
        stroke: color,
        "stroke-width": "2.6",
        "stroke-linecap": "round",
        "stroke-dasharray": dash || ""
      })
    );
    if (withArrow) {
      svg.appendChild(
        createSvgEl("path", {
          d: "M 28 3 L 36 7 L 28 11 L 30 7 Z",
          fill: color
        })
      );
    }
    return svg;
  }

  function createRegionSwatch(color) {
    var svg = createSvgEl("svg", {
      class: "legend-svg",
      width: "16",
      height: "16",
      viewBox: "0 0 16 16",
      "aria-hidden": "true"
    });
    svg.appendChild(
      createSvgEl("rect", {
        x: "1",
        y: "1",
        width: "14",
        height: "14",
        rx: "3",
        fill: color,
        stroke: "#8d7b62",
        "stroke-width": "1"
      })
    );
    return svg;
  }

  function renderLegend() {
    clearEl(legendEl);

    var title = createEl("h2", "section-heading", "범례");
    legendEl.appendChild(title);

    /* 이동 방법 */
    var modeSection = createEl("div", "legend-section");
    modeSection.appendChild(createEl("h3", "legend-group-title", "이동 방법"));
    var modeRow = createEl("div", "legend-lines");

    var walkItem = createEl("span", "legend-item");
    walkItem.appendChild(createLineSwatch(getLineColor("도보"), "", false));
    walkItem.appendChild(createEl("span", null, "도보 (빨강)"));
    modeRow.appendChild(walkItem);

    var boatItem = createEl("span", "legend-item");
    boatItem.appendChild(createLineSwatch(getLineColor("배"), "", true));
    boatItem.appendChild(createEl("span", null, "배 이동 (파랑 · 끝 화살표)"));
    modeRow.appendChild(boatItem);

    modeSection.appendChild(modeRow);
    legendEl.appendChild(modeSection);

    /* 확실도 선 모양 */
    var certSection = createEl("div", "legend-section");
    certSection.appendChild(createEl("h3", "legend-group-title", "위치 · 경로 확실도"));
    var certRow = createEl("div", "legend-lines");

    var certSpecs = [
      { key: "확실", label: "확실 (실선)" },
      { key: "추정", label: "추정 (점선)" },
      { key: "논란", label: "논란 (촘촘한 점선)" }
    ];

    for (var i = 0; i < certSpecs.length; i++) {
      var cs = certSpecs[i];
      var certItem = createEl("span", "legend-item");
      certItem.appendChild(createLineSwatch("#5c4e3e", getDashArray(cs.key), false));
      certItem.appendChild(createEl("span", null, cs.label));
      certRow.appendChild(certItem);
    }

    certSection.appendChild(certRow);
    legendEl.appendChild(certSection);

    /* 지역 색 + 이름 + 다스린 사람 */
    var regionSection = createEl("div", "legend-section");
    regionSection.appendChild(createEl("h3", "legend-group-title", "1세기 지역과 다스린 사람"));
    var regionList = createEl("ul", "legend-regions");

    var regions = geo.regions || [];
    for (var r = 0; r < regions.length; r++) {
      var reg = regions[r];
      var li = createEl("li", "legend-region-item");
      li.appendChild(createRegionSwatch(reg.color));

      var textBox = createEl("span", "legend-region-text");
      textBox.appendChild(createEl("span", "legend-region-name", reg.name));
      textBox.appendChild(createEl("span", "legend-region-ruler", " — " + reg.ruler));

      li.appendChild(textBox);
      regionList.appendChild(li);
    }

    regionSection.appendChild(regionList);
    legendEl.appendChild(regionSection);
  }

  /* 일러두기 · 출처 렌더링 */
  function renderNotes() {
    clearEl(notesEl);

    notesEl.appendChild(createEl("h2", "section-heading", "일러두기 · 출처"));

    var ul = createEl("ul", "notes-list");
    var dataNotes = data.notes || [];
    for (var i = 0; i < dataNotes.length; i++) {
      ul.appendChild(createEl("li", null, dataNotes[i]));
    }
    ul.appendChild(createEl("li", null, "선은 실제 길이 아니라 기록 순서를 잇는 직선입니다."));
    if (geo.caveat) {
      ul.appendChild(createEl("li", null, geo.caveat));
    }
    if (geo.detail && geo.detail.jerusalem && geo.detail.jerusalem.caveat) {
      ul.appendChild(createEl("li", null, geo.detail.jerusalem.caveat));
    }
    ul.appendChild(
      createEl("li", null, "지명 표기는 신약 회복역을 따랐습니다. 본문은 회복역 사이트에서 읽으세요.")
    );
    notesEl.appendChild(ul);

    if (geo.source) {
      notesEl.appendChild(createEl("p", "notes-meta", "지도 자료: " + geo.source));
    }
    if (data.coordSource) {
      notesEl.appendChild(createEl("p", "notes-meta", "좌표 기준: " + data.coordSource));
    }

    var creditP = createEl("p", "notes-meta");
    creditP.appendChild(document.createTextNode("출처: "));
    var obLink = createEl("a", "notes-link", "OpenBible.info");
    obLink.setAttribute("href", OPENBIBLE_URL);
    obLink.setAttribute("target", "_blank");
    obLink.setAttribute("rel", "noopener");
    creditP.appendChild(obLink);
    creditP.appendChild(
      document.createTextNode(
        ', "Bible Geocoding Data" (CC BY 4.0). 원 자료에서 소수 셋째 자리로 반올림하고 필요한 장소·물 경계만 골라 썼습니다.'
      )
    );
    notesEl.appendChild(creditP);
  }

  /* 이벤트 연결 */
  function bindEvents() {
    chapterSelectEl.addEventListener("change", function () {
      stopPlay();
      var val = chapterSelectEl.value;
      state.chapter = val === "" ? null : Number(val);
      state.selectedOrder = null;
      state.view = "all";
      state.stops = engine.stopsInChapter(data, state.chapter);

      updateViewButtons();
      renderStopList();
      renderMap();
      renderInfoCard();
      updatePlaybackControls();
    });

    viewButtonsEl.addEventListener("click", function (e) {
      var target = e.target;
      while (target && target !== viewButtonsEl && target.tagName !== "BUTTON") {
        target = target.parentNode;
      }
      if (!target || target === viewButtonsEl) return;

      var nextView = target.getAttribute("data-view");
      switchViewOnly(nextView);
    });

    btnPrevEl.addEventListener("click", goPrev);
    btnNextEl.addEventListener("click", goNext);
    btnPlayEl.addEventListener("click", togglePlay);

    document.addEventListener("keydown", function (e) {
      var target = e.target;
      var tag = target && target.tagName ? target.tagName.toUpperCase() : "";
      var isFormField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if (e.key === "ArrowLeft") {
        if (!isFormField) {
          e.preventDefault();
          goPrev();
        }
        return;
      }

      if (e.key === "ArrowRight") {
        if (!isFormField) {
          e.preventDefault();
          goNext();
        }
        return;
      }

      if (e.code === "Space" || e.key === " ") {
        var isInteractive =
          isFormField ||
          tag === "BUTTON" ||
          tag === "A" ||
          (target && target.getAttribute && target.getAttribute("role") === "button");
        if (!isInteractive) {
          e.preventDefault();
          togglePlay();
        }
      }
    });

    window.addEventListener("resize", scheduleResizeRender);
    if (typeof window.ResizeObserver === "function" && mapEl) {
      var ro = new window.ResizeObserver(scheduleResizeRender);
      ro.observe(mapEl);
    }
  }

  function init() {
    if (!engine || !geo || !data) {
      if (infoCardEl) {
        clearEl(infoCardEl);
        infoCardEl.appendChild(
          createEl("p", "info-guide", "지도 자료 또는 계산 엔진을 불러오지 못했습니다.")
        );
      }
      return;
    }

    if (typeof engine.validate === "function") {
      var issues = engine.validate(data, geo);
      if (issues && issues.length > 0 && window.console && console.warn) {
        console.warn("자료 검증 경고:", issues);
      }
    }

    populateChapters();
    state.stops = engine.stopsInChapter(data, null);

    updateViewButtons();
    renderStopList();
    renderMap();
    renderInfoCard();
    renderLegend();
    renderNotes();
    updatePlaybackControls();
    bindEvents();
  }

  init();
})();
