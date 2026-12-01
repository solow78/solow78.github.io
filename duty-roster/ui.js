(function () {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const engine = window.DutyEngine;
  if (!engine) {
    const error = byId("engine-error");
    error.textContent = "engine.js를 불러오지 못했어요";
    error.hidden = false;
    return;
  }

  const storageKey = "duty-roster-v1";
  const cumulativeFields = ["cumTotal", "cumHoliday"];
  const statsFields = ["total", "holiday", "weekday", ...cumulativeFields];
  const form = byId("roster-form");
  const monthField = byId("month");
  const membersField = byId("members");
  const holidaysField = byId("holidays");
  const gapField = byId("min-gap");
  const addPin = byId("add-pin");
  const resultPanel = byId("result");
  const inputErrors = byId("input-errors");
  const calendarRows = byId("calendar-rows");
  const undoButton = byId("undo-swap");
  const copyFallback = byId("copy-fallback");
  const csvText = byId("csv-text");
  const status = byId("action-status");
  const dateFields = new Map([[holidaysField, byId("holidays-error")]]);
  let members;
  let selectedDate = null;
  let previousRoster = null;
  let lastSeed;

  function defaultDraft() {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return {
      month: next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0"),
      membersText: "",
      holidaysText: "",
      minGap: "2",
      unavailable: {},
      pins: [],
      prevCounts: {}
    };
  }

  function readSavedState() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey));
      return saved && typeof saved === "object" ? saved : {};
    } catch {
      return {};
    }
  }

  const saved = readSavedState();
  let draft = { ...defaultDraft(), ...saved.draft };
  let result = saved.result ?? null;

  function saveState() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ draft, result }));
    } catch {
      // Storage can be blocked or full, including on file URLs.
    }
  }

  function node(tag, value, className) {
    const element = document.createElement(tag);
    if (value !== undefined) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function showMessages(listId, messages) {
    byId(listId).replaceChildren(...messages.map((message) => node("li", message)));
  }

  function updateResultControls() {
    const stale = result !== null && result.draftKey !== JSON.stringify(draft);
    byId("stale-result").hidden = !stale;
    byId("calendar-tools").hidden = stale;
    undoButton.disabled = stale || previousRoster === null;
    for (const button of selectionButtons()) button.disabled = stale;
  }

  function draftChanged() {
    inputErrors.hidden = true;
    if (selectedDate !== null) {
      selectedDate = null;
      renderSelection();
    }
    updateResultControls();
    saveState();
  }

  function getDateParts(field) {
    let parsed = { dates: [], errors: [] };
    if (draft.month && field.value.trim()) parsed = engine.parseDates(field.value, draft.month);
    const errors = [...parsed.errors];
    if (field.dataset.singleDate && parsed.dates.length > 1) {
      errors.push("고정 당직 한 줄에는 날짜 하나만 적어 주세요.");
    }
    return { dates: parsed.dates, errors };
  }

  function showFieldErrors(field, errors) {
    const message = dateFields.get(field);
    message.textContent = errors.join("\n");
    message.hidden = errors.length === 0;
    if (errors.length) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
  }

  function refreshDateErrors() {
    for (const field of dateFields.keys()) {
      showFieldErrors(field, getDateParts(field).errors);
    }
  }

  function makeDateField(id, value, placeholder, onInput) {
    const input = node("input");
    input.type = "text";
    input.value = value;
    input.placeholder = placeholder;
    input.autocomplete = "off";

    const message = node("p", undefined, "field-error");
    message.id = id + "-error";
    message.hidden = true;
    input.setAttribute("aria-describedby", message.id);
    dateFields.set(input, message);
    input.addEventListener("input", () => {
      onInput(input.value);
      showFieldErrors(input, getDateParts(input).errors);
      draftChanged();
    });
    return { input, message };
  }

  function memberHeader(name) {
    const header = node("th", name);
    header.scope = "row";
    return header;
  }

  function makeCountField(member, key, headerId) {
    const input = node("input");
    input.type = "number";
    input.min = "0";
    input.step = "1";
    input.placeholder = "0";
    input.value = draft.prevCounts[member.id]?.[key] ?? "";
    input.setAttribute("aria-labelledby", headerId + " previous-" + key);
    input.addEventListener("input", () => {
      const counts = (draft.prevCounts[member.id] ??= { total: "", holiday: "" });
      counts[key] = input.validity.badInput ? "-" : input.value;
      if (!counts.total && !counts.holiday) delete draft.prevCounts[member.id];
      draftChanged();
    });
    return input;
  }

  function renderMemberTables() {
    const unavailableRows = byId("unavailable-rows");
    const previousRows = byId("previous-rows");
    for (const field of unavailableRows.querySelectorAll("input")) dateFields.delete(field);
    unavailableRows.replaceChildren();
    previousRows.replaceChildren();
    for (const member of members) {
      const row = node("tr");
      const name = memberHeader(member.name);
      name.id = "unavailable-name-" + member.id;
      const cell = node("td");
      const field = makeDateField(
        "unavailable-" + member.id,
        draft.unavailable[member.id] ?? "",
        "예: 5, 8~10",
        (value) => {
          if (value) draft.unavailable[member.id] = value;
          else delete draft.unavailable[member.id];
        }
      );
      field.input.setAttribute("aria-labelledby", name.id + " unavailable-column");
      field.input.setAttribute("aria-describedby", "dates-hint " + field.message.id);
      cell.append(field.input, field.message);
      row.append(name, cell);
      unavailableRows.append(row);

      const previousRow = node("tr");
      const previousName = memberHeader(member.name);
      previousName.id = "previous-name-" + member.id;
      const total = node("td");
      const holiday = node("td");
      total.append(makeCountField(member, "total", previousName.id));
      holiday.append(makeCountField(member, "holiday", previousName.id));
      previousRow.append(previousName, total, holiday);
      previousRows.append(previousRow);
    }

    const hasMembers = members.length > 0;
    byId("member-count").textContent = hasMembers ? members.length + "명" : "";
    byId("unavailable-table").hidden = !hasMembers;
    byId("previous-table").hidden = !hasMembers;
    byId("unavailable-empty").hidden = hasMembers;
    byId("previous-empty").hidden = hasMembers;
    addPin.disabled = !hasMembers;
  }

  function renderPins() {
    const rows = byId("pin-rows");
    for (const field of rows.querySelectorAll("input")) dateFields.delete(field);
    rows.replaceChildren();
    draft.pins.forEach((pin, index) => {
      const row = node("div", undefined, "pin-row");
      const number = index + 1;
      const date = makeDateField("pin-" + number, pin.date, "예: 10", (value) => {
        pin.date = value;
      });
      date.input.setAttribute("aria-label", "고정 당직 " + number + " 날짜");
      date.input.dataset.singleDate = "true";
      const dateCell = node("div", undefined, "field");
      dateCell.append(date.input, date.message);

      const select = node("select");
      select.setAttribute("aria-label", "고정 당직 " + number + " 당직자");
      const placeholder = node("option", "당직자 선택");
      placeholder.value = "";
      select.append(placeholder);
      for (const member of members) {
        const option = node("option", member.name);
        option.value = member.id;
        select.append(option);
      }
      select.value = pin.memberId;
      select.addEventListener("change", () => {
        pin.memberId = select.value;
        showFieldErrors(date.input, getDateParts(date.input).errors);
        draftChanged();
      });

      const remove = node("button", "삭제", "button button-secondary button-small");
      remove.type = "button";
      remove.setAttribute("aria-label", "고정 당직 " + number + " 삭제");
      remove.addEventListener("click", () => {
        draft.pins.splice(index, 1);
        renderPins();
        (rows.children[index]?.querySelector("input") ?? addPin).focus();
        draftChanged();
      });
      row.append(dateCell, select, remove);
      rows.append(row);
      showFieldErrors(date.input, getDateParts(date.input).errors);
    });
  }

  function memberKeys(text) {
    // Keep literal names distinct from suffixes the engine generates for duplicates.
    return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  }

  function updateMembers(previousText) {
    const next = engine.parseMembers(draft.membersText);
    const oldKeys = memberKeys(previousText);
    const newKeys = memberKeys(draft.membersText);
    if (oldKeys.length === newKeys.length && oldKeys.every((name, index) => name === newKeys[index])) return;

    // Engine IDs follow line order. Move inputs by name before adopting new IDs.
    const newIdsByName = new Map();
    next.forEach((member, index) => {
      const name = newKeys[index];
      const ids = newIdsByName.get(name) ?? [];
      ids.push(member.id);
      newIdsByName.set(name, ids);
    });
    const ids = new Map(members.map((member, index) => [member.id, newIdsByName.get(oldKeys[index])?.shift()]));
    const remap = (entries) => Object.fromEntries(
      Object.entries(entries).filter(([id]) => ids.get(id)).map(([id, value]) => [ids.get(id), value])
    );
    draft.unavailable = remap(draft.unavailable);
    draft.prevCounts = remap(draft.prevCounts);
    draft.pins = draft.pins
      .filter((pin) => !pin.memberId || ids.get(pin.memberId))
      .map((pin) => ({ ...pin, memberId: ids.get(pin.memberId) ?? "" }));
    if (next.length === 0) draft.pins = [];
    members = next;
    renderMemberTables();
    renderPins();
    refreshDateErrors();
  }

  function applyDraft() {
    monthField.value = draft.month;
    draft.month = monthField.value;
    membersField.value = draft.membersText;
    holidaysField.value = draft.holidaysText;
    gapField.value = draft.minGap;
    members = engine.parseMembers(draft.membersText);
    renderMemberTables();
    renderPins();
    refreshDateErrors();
  }

  function collectInput() {
    const input = {
      month: draft.month,
      members,
      holidays: [],
      unavailable: {},
      pins: {},
      prevCounts: {},
      minGap: Number(draft.minGap)
    };
    const errors = [];
    const parsedFields = new Map();
    for (const field of dateFields.keys()) {
      const parsed = getDateParts(field);
      parsedFields.set(field, parsed);
      showFieldErrors(field, parsed.errors);
      if (parsed.errors.length) errors.push(...parsed.errors);
    }
    input.holidays = parsedFields.get(holidaysField).dates;
    byId("unavailable-rows").querySelectorAll("input").forEach((field, index) => {
      const { dates } = parsedFields.get(field);
      if (dates.length) input.unavailable[members[index].id] = dates;
    });
    byId("pin-rows").querySelectorAll("input").forEach((field, index) => {
      const pin = draft.pins[index];
      if (!field.value.trim() && !pin.memberId) return;
      const { dates, errors: dateErrors } = parsedFields.get(field);
      if (dateErrors.length || !draft.month) return;

      const [date] = dates;
      let error;
      if (!date || !pin.memberId) error = "고정 당직의 날짜와 당직자를 모두 입력해 주세요.";
      else if (Object.hasOwn(input.pins, date)) error = date + "에 고정 당직이 중복됩니다.";
      if (error) {
        showFieldErrors(field, [error]);
        errors.push(error);
      } else {
        input.pins[date] = pin.memberId;
      }
    });
    for (const member of members) {
      const counts = draft.prevCounts[member.id];
      if (!counts) continue;
      const total = Number(counts.total);
      const holiday = Number(counts.holiday);
      if ([total, holiday].some((count) => !Number.isSafeInteger(count) || count < 0)) {
        errors.push(member.name + "의 누적 횟수는 0 이상의 정수로 입력해 주세요.");
      } else {
        input.prevCounts[member.id] = { total, holiday };
      }
    }
    return { input, errors: [...engine.validateInput(input), ...new Set(errors)] };
  }

  function selectionButtons() {
    return calendarRows.querySelectorAll("button[data-date]");
  }

  function renderSelection() {
    for (const button of selectionButtons()) {
      button.setAttribute("aria-pressed", String(button.dataset.date === selectedDate));
    }
  }

  function renderCalendar(violations) {
    const { input, roster } = result;
    const days = engine.monthDays(input.month, input.holidays);
    const assignments = new Map(roster.map((entry) => [entry.date, entry.memberId]));
    const names = new Map(input.members.map((member) => [member.id, member.name]));
    const warningDates = new Set(violations.map((entry) => entry.date));
    const cells = [];
    for (let index = 0; index < days[0]?.weekday; index++) {
      cells.push(node("td", undefined, "outside"));
    }
    for (const day of days) {
      const name = names.get(assignments.get(day.date));
      const cell = node("td");
      const hasWarning = warningDates.has(day.date);
      if (day.isHoliday) cell.classList.add("holiday");
      if (hasWarning) cell.classList.add("has-violation");
      if (name === undefined) cell.classList.add("unassigned");
      const button = node("button", undefined, "calendar-day");
      button.type = "button";
      button.dataset.date = day.date;
      const details = [day.date, day.isHoliday ? "휴일" : "평일", name ?? "미배정"];
      if (hasWarning) details.push("편성 조건 위반");
      const dayNumber = node("span", day.day, "day-number");
      const dayName = node("span", name ?? "미배정", "day-name");
      dayNumber.setAttribute("aria-hidden", "true");
      dayName.setAttribute("aria-hidden", "true");
      button.append(node("span", details.join(", "), "visually-hidden"), dayNumber, dayName);
      cell.append(button);
      cells.push(cell);
    }
    while (cells.length % 7) cells.push(node("td", undefined, "outside"));
    const rows = [];
    for (let index = 0; index < cells.length; index += 7) {
      const row = node("tr");
      row.append(...cells.slice(index, index + 7));
      rows.push(row);
    }
    calendarRows.replaceChildren(...rows);
    renderSelection();
  }

  function renderStats() {
    const stats = engine.computeStats(result.input, result.roster);
    const extremes = new Map();
    for (const field of cumulativeFields) {
      const values = stats.map((entry) => entry[field]);
      const min = Math.min(...values);
      const max = Math.max(...values);
      if (max - min > 1) extremes.set(field, [min, max]);
    }
    byId("stats-hint").hidden = extremes.size === 0;
    const rows = stats.map((entry) => {
      const row = node("tr");
      const header = memberHeader();
      header.append(node("span", entry.name, "stats-name"));
      row.append(header);
      for (const field of statsFields) {
        const value = entry[field];
        const cell = node("td", value);
        if (extremes.get(field)?.includes(value)) cell.classList.add("stats-extreme");
        row.append(cell);
      }
      return row;
    });
    byId("stats-rows").replaceChildren(...rows);

    const printStats = byId("print-stats");
    const columns = Math.min(3, Math.max(1, Math.ceil(rows.length / 22)));
    const perColumn = Math.ceil(rows.length / columns);
    printStats.style.setProperty("--print-columns", columns);
    printStats.style.setProperty("--print-row-height", Math.min(5, 168 / (perColumn + 2)) + "mm");
    printStats.replaceChildren();
    const heading = byId("stats-table").tHead;
    for (let column = 0; column < columns; column++) {
      const table = node("table", undefined, "data-table stats-table");
      const body = node("tbody");
      body.append(...rows.slice(column * perColumn, (column + 1) * perColumn).map((row) => row.cloneNode(true)));
      table.append(heading.cloneNode(true), body);
      printStats.append(table);
    }
  }

  function renderResult(violations) {
    const [year, month] = result.input.month.split("-");
    byId("result-month").textContent = year + "년 " + Number(month) + "월";
    byId("roster-warnings").hidden = violations.length === 0;
    showMessages("warning-list", violations.map((violation) => violation.message));
    renderCalendar(violations);
    renderStats();
    copyFallback.hidden = true;
    updateResultControls();
    resultPanel.hidden = false;
  }

  function generate(options) {
    const { input, errors } = collectInput();
    let generated;
    if (!errors.length) {
      generated = engine.generate(input, options);
      errors.push(...generated.violations.filter((entry) => entry.type === "input").map((entry) => entry.message));
    }
    if (errors.length) {
      showMessages("input-error-list", errors);
      inputErrors.hidden = false;
      inputErrors.focus();
      return;
    }

    inputErrors.hidden = true;
    selectedDate = null;
    previousRoster = null;
    result = { input, roster: generated.roster, draftKey: JSON.stringify(draft) };
    renderResult(generated.violations);
    status.textContent = "";
    saveState();
    byId("result-title").focus();
  }

  function setRoster(roster, message) {
    result.roster = roster;
    selectedDate = null;
    renderResult(engine.checkRoster(result.input, roster));
    status.textContent = message;
    saveState();
  }

  function copyWithSelection() {
    copyFallback.hidden = false;
    csvText.focus();
    csvText.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }

  async function copyCsv() {
    const csv = engine.toCsv(result.input, result.roster);
    csvText.value = csv;
    let copied = false;
    try {
      await navigator.clipboard.writeText(csv);
      copied = true;
    } catch {
      copied = copyWithSelection();
    }
    copyFallback.hidden = copied;
    if (copied) byId("copy-csv").focus();
    status.textContent = copied ? "CSV를 복사했습니다." : "";
  }

  function downloadCsv() {
    const csv = engine.toCsv(result.input, result.roster);
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = node("a");
    link.href = url;
    link.download = "당직표-" + result.input.month + ".csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = "CSV 내려받기를 시작했습니다.";
  }

  monthField.addEventListener("input", () => {
    draft.month = monthField.value;
    refreshDateErrors();
    draftChanged();
  });
  membersField.addEventListener("input", () => {
    const previousText = draft.membersText;
    draft.membersText = membersField.value;
    updateMembers(previousText);
    draftChanged();
  });
  holidaysField.addEventListener("input", () => {
    draft.holidaysText = holidaysField.value;
    showFieldErrors(holidaysField, getDateParts(holidaysField).errors);
    draftChanged();
  });
  gapField.addEventListener("input", () => {
    draft.minGap = gapField.value;
    draftChanged();
  });
  addPin.addEventListener("click", () => {
    draft.pins.push({ date: "", memberId: "" });
    renderPins();
    byId("pin-rows").lastElementChild.querySelector("input").focus();
    draftChanged();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    generate();
  });
  byId("reshuffle").addEventListener("click", () => {
    const seed = window.crypto.getRandomValues(new Uint32Array(1))[0];
    lastSeed = seed === lastSeed ? (seed + 1) >>> 0 : seed;
    generate({ seed: lastSeed });
  });
  byId("load-example").addEventListener("click", () => {
    draft = {
      ...defaultDraft(),
      month: "2027-03",
      membersText: ["김하늘", "박도윤", "이서윤", "최지호", "정유진", "한서준", "윤하린", "오민재"].join("\n"),
      holidaysText: "1",
      unavailable: { m1: "5, 8~10", m3: "12", m5: "22~24" },
      pins: [{ date: "10", memberId: "m2" }]
    };
    applyDraft();
    draftChanged();
    monthField.focus();
  });
  calendarRows.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-date]");
    if (!button || button.disabled) return;
    const date = button.dataset.date;
    if (!selectedDate || selectedDate === date) {
      selectedDate = selectedDate ? null : date;
      renderSelection();
      return;
    }

    previousRoster = result.roster;
    setRoster(engine.swap(previousRoster, selectedDate, date), "두 날짜의 당직자를 맞바꿨습니다.");
    calendarRows.querySelector('[data-date="' + date + '"]')?.focus();
  });
  undoButton.addEventListener("click", () => {
    if (undoButton.disabled) return;
    const roster = previousRoster;
    previousRoster = null;
    setRoster(roster, "마지막 맞바꾸기를 되돌렸습니다.");
    byId("result-title").focus();
  });
  byId("copy-csv").addEventListener("click", copyCsv);
  byId("download-csv").addEventListener("click", downloadCsv);
  byId("print-roster").addEventListener("click", () => window.print());

  function restoreResult() {
    try {
      const { input, roster } = result;
      if (Array.isArray(roster) && engine.validateInput(input).length === 0) {
        const days = engine.monthDays(input.month, input.holidays);
        if (roster.length === days.length && days.every((day, index) => day.date === roster[index]?.date)) {
          renderResult(engine.checkRoster(input, roster));
          return;
        }
      }
    } catch {
      // A saved result can contain malformed input or roster data.
    }
    result = null;
    saveState();
  }

  applyDraft();
  form.hidden = false;
  byId("load-example").disabled = false;
  if (result !== null) restoreResult();
})();
