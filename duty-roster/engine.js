(function (root) {
  var WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
  var HARD = 1000;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function pad4(n) {
    var s = String(Math.abs(n | 0));
    while (s.length < 4) s = '0' + s;
    return s;
  }

  function parseMonth(month) {
    if (typeof month !== 'string') return null;
    var m = /^(\d{4})-(\d{2})$/.exec(month);
    if (!m) return null;
    var y = +m[1];
    var mo = +m[2];
    if (mo < 1 || mo > 12) return null;
    if (y < 1 || y > 9999) return null;
    return { y: y, m: mo, raw: m[1] + '-' + m[2] };
  }

  function makeDate(y, m, d) {
    var dt = new Date(0);
    dt.setFullYear(y, m - 1, d);
    dt.setHours(0, 0, 0, 0);
    return dt;
  }

  function daysInMonth(y, m) {
    var dt = new Date(0);
    dt.setFullYear(y, m, 0);
    dt.setHours(0, 0, 0, 0);
    return dt.getDate();
  }

  function formatDate(y, m, d) {
    return pad4(y) + '-' + pad2(m) + '-' + pad2(d);
  }

  function dayOfDate(dateStr) {
    return +dateStr.slice(8, 10);
  }

  function weekdayOf(y, m, d) {
    return makeDate(y, m, d).getDay();
  }

  function holidaySet(holidays) {
    var set = Object.create(null);
    if (!holidays) return set;
    for (var i = 0; i < holidays.length; i++) set[holidays[i]] = true;
    return set;
  }

  function memberMap(members) {
    var map = Object.create(null);
    if (!members) return map;
    for (var i = 0; i < members.length; i++) map[members[i].id] = members[i];
    return map;
  }

  function prevOf(input, id) {
    var p = (input.prevCounts && input.prevCounts[id]) || {};
    return { total: p.total || 0, holiday: p.holiday || 0 };
  }

  function csvEscape(s) {
    if (s == null) return '';
    s = String(s);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** First in-month row wins; unknown memberId → null; out-of-month rows ignored. */
  function rosterByDate(input, roster) {
    var days = monthDays(input.month, input.holidays);
    var validDates = Object.create(null);
    for (var i = 0; i < days.length; i++) validDates[days[i].date] = true;
    var mmap = memberMap(input.members || []);
    var byDate = Object.create(null);
    var seen = Object.create(null);
    if (roster) {
      for (var r = 0; r < roster.length; r++) {
        var date = roster[r].date;
        if (!validDates[date]) continue;
        if (seen[date]) continue;
        seen[date] = true;
        var mid = roster[r].memberId;
        if (mid != null && !mmap[mid]) mid = null;
        byDate[date] = mid;
      }
    }
    return { days: days, byDate: byDate, mmap: mmap };
  }

  function parseMembers(text) {
    if (text == null) return [];
    var lines = String(text).split(/\r?\n/);
    var used = Object.create(null);
    var members = [];
    for (var i = 0; i < lines.length; i++) {
      var name = lines[i].replace(/^\s+|\s+$/g, '');
      if (!name) continue;
      var display;
      if (!used[name]) {
        display = name;
      } else {
        var k = 2;
        while (used[name + '(' + k + ')']) k++;
        display = name + '(' + k + ')';
      }
      used[display] = true;
      members.push({ id: 'm' + (members.length + 1), name: display });
    }
    return members;
  }

  function parseDates(text, month) {
    var pm = parseMonth(month);
    var dates = [];
    var errors = [];
    var seen = Object.create(null);
    if (!pm) return { dates: dates, errors: ["달 형식이 올바르지 않습니다"] };
    if (text == null || String(text).replace(/^\s+|\s+$/g, '') === '') {
      return { dates: dates, errors: errors };
    }

    var dim = daysInMonth(pm.y, pm.m);
    var tokens = String(text).split(/[\s,]+/).filter(function (t) {
      return t.length > 0;
    });

    function addDay(d, raw) {
      if (d < 1 || d > dim) {
        errors.push("'" + (raw != null ? raw : d + '일') + "'은 없는 날짜입니다");
        return;
      }
      var ds = formatDate(pm.y, pm.m, d);
      if (!seen[ds]) {
        seen[ds] = true;
        dates.push(ds);
      }
    }

    function addFull(y, m, d, raw) {
      if (y !== pm.y || m !== pm.m) {
        errors.push("'" + raw + "'은 해당 달이 아닙니다");
        return;
      }
      var max = daysInMonth(y, m);
      if (d < 1 || d > max) {
        errors.push("'" + raw + "'은 없는 날짜입니다");
        return;
      }
      var ds = formatDate(y, m, d);
      if (!seen[ds]) {
        seen[ds] = true;
        dates.push(ds);
      }
    }

    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      var rangeM = /^(\d{1,2})\s*[~\-]\s*(\d{1,2})$/.exec(tok);
      var fullM = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tok);
      var dayM = /^(\d{1,2})$/.exec(tok);
      if (rangeM) {
        var a = +rangeM[1];
        var b = +rangeM[2];
        if (a > b) {
          var tmp = a;
          a = b;
          b = tmp;
        }
        for (var d = a; d <= b; d++) addDay(d, tok);
      } else if (fullM) {
        addFull(+fullM[1], +fullM[2], +fullM[3], tok);
      } else if (dayM) {
        addDay(+dayM[1], tok);
      } else {
        errors.push("'" + tok + "'은 알 수 없는 날짜입니다");
      }
    }

    dates.sort();
    return { dates: dates, errors: errors };
  }

  function monthDays(month, holidays) {
    var pm = parseMonth(month);
    if (!pm) return [];
    var hset = holidaySet(holidays);
    var dim = daysInMonth(pm.y, pm.m);
    var out = [];
    for (var d = 1; d <= dim; d++) {
      var date = formatDate(pm.y, pm.m, d);
      var wd = weekdayOf(pm.y, pm.m, d);
      out.push({
        date: date,
        day: d,
        weekday: wd,
        isHoliday: wd === 0 || wd === 6 || !!hset[date]
      });
    }
    return out;
  }

  function validateInput(input) {
    var errors = [];
    if (!input || !input.members || input.members.length === 0) {
      errors.push('명단이 비어 있습니다');
    }
    var pm = parseMonth(input && input.month);
    if (!pm) {
      errors.push('달 형식이 올바르지 않습니다 (YYYY-MM)');
    }
    var minGap = input && input.minGap;
    if (minGap == null) minGap = 2;
    if (typeof minGap !== 'number' || minGap < 1 || minGap > 7 || (minGap | 0) !== minGap) {
      errors.push('최소 간격은 1부터 7까지여야 합니다');
    }

    var ids = Object.create(null);
    if (input && input.members) {
      for (var i = 0; i < input.members.length; i++) {
        ids[input.members[i].id] = true;
      }
    }

    if (input && input.unavailable) {
      for (var uid in input.unavailable) {
        if (!Object.prototype.hasOwnProperty.call(input.unavailable, uid)) continue;
        if (!ids[uid]) errors.push("안 되는 날에 없는 사람 '" + uid + "'이(가) 있습니다");
      }
    }
    if (input && input.prevCounts) {
      for (var pid in input.prevCounts) {
        if (!Object.prototype.hasOwnProperty.call(input.prevCounts, pid)) continue;
        if (!ids[pid]) errors.push("누적에 없는 사람 '" + pid + "'이(가) 있습니다");
      }
    }
    if (input && input.pins) {
      var dim = pm ? daysInMonth(pm.y, pm.m) : 0;
      for (var date in input.pins) {
        if (!Object.prototype.hasOwnProperty.call(input.pins, date)) continue;
        var mid = input.pins[date];
        if (!ids[mid]) errors.push("고정에 없는 사람 '" + mid + "'이(가) 있습니다");
        if (pm) {
          var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
          if (!dm || +dm[1] !== pm.y || +dm[2] !== pm.m || +dm[3] < 1 || +dm[3] > dim) {
            errors.push("고정 날짜 '" + date + "'이(가) 해당 달이 아닙니다");
          }
        }
      }
    }
    return errors;
  }

  function inspectRoster(input, roster) {
    var violations = [];
    if (!input || !roster) {
      return { violations: violations, fairTotalDiff: 0, fairHolidayDiff: 0 };
    }
    var members = input.members || [];
    var minGap = input.minGap == null ? 2 : input.minGap;
    var norm = rosterByDate(input, roster);
    var days = norm.days;
    var byDate = norm.byDate;
    var mmap = norm.mmap;
    var dayInfo = Object.create(null);
    for (var i = 0; i < days.length; i++) dayInfo[days[i].date] = days[i];

    var unavail = Object.create(null);
    if (input.unavailable) {
      for (var uid in input.unavailable) {
        if (!Object.prototype.hasOwnProperty.call(input.unavailable, uid)) continue;
        unavail[uid] = Object.create(null);
        var arr = input.unavailable[uid] || [];
        for (var u = 0; u < arr.length; u++) unavail[uid][arr[u]] = true;
      }
    }

    var pins = input.pins || {};
    var datesByMember = Object.create(null);
    for (var mi = 0; mi < members.length; mi++) datesByMember[members[mi].id] = [];

    for (var di = 0; di < days.length; di++) {
      var date = days[di].date;
      var mid = Object.prototype.hasOwnProperty.call(byDate, date) ? byDate[date] : null;

      if (pins[date] != null && mid !== pins[date]) {
        var pinName = mmap[pins[date]] ? mmap[pins[date]].name : pins[date];
        violations.push({
          type: 'pin',
          date: date,
          memberId: pins[date],
          message: dayOfDate(date) + '일 고정 당직자 ' + pinName + '이(가) 아닙니다'
        });
      }

      if (mid == null) {
        violations.push({
          type: 'empty',
          date: date,
          memberId: null,
          message: dayOfDate(date) + '일에 당직자가 없습니다'
        });
      } else {
        if (unavail[mid] && unavail[mid][date]) {
          var uname = mmap[mid] ? mmap[mid].name : mid;
          violations.push({
            type: 'unavailable',
            date: date,
            memberId: mid,
            message: dayOfDate(date) + '일 ' + uname + '은(는) 안 되는 날입니다'
          });
        }
        datesByMember[mid].push(date);
      }
    }

    for (var mid2 in datesByMember) {
      if (!Object.prototype.hasOwnProperty.call(datesByMember, mid2)) continue;
      var ds = datesByMember[mid2].slice().sort();
      for (var g = 1; g < ds.length; g++) {
        var gap = dayOfDate(ds[g]) - dayOfDate(ds[g - 1]);
        if (gap < minGap) {
          var gname = mmap[mid2] ? mmap[mid2].name : mid2;
          violations.push({
            type: 'gap',
            date: ds[g],
            memberId: mid2,
            message:
              gname +
              '의 당직 간격이 부족합니다 (' +
              dayOfDate(ds[g - 1]) +
              '일–' +
              dayOfDate(ds[g]) +
              '일)'
          });
        }
      }
    }

    var totals = [];
    var holidays = [];
    for (var si = 0; si < members.length; si++) {
      var id = members[si].id;
      var prev = prevOf(input, id);
      var tot = 0;
      var hol = 0;
      var md = datesByMember[id] || [];
      for (var ti = 0; ti < md.length; ti++) {
        tot++;
        if (dayInfo[md[ti]] && dayInfo[md[ti]].isHoliday) hol++;
      }
      totals.push(prev.total + tot);
      holidays.push(prev.holiday + hol);
    }

    var fairTotalDiff = 0;
    var fairHolidayDiff = 0;
    if (members.length > 0) {
      var tMin = Math.min.apply(null, totals);
      var tMax = Math.max.apply(null, totals);
      fairTotalDiff = tMax - tMin;
      if (fairTotalDiff > 1) {
        violations.push({
          type: 'fair-total',
          date: null,
          memberId: null,
          message: '전체 누적 횟수 차이가 ' + fairTotalDiff + '회입니다 (1회까지 허용)'
        });
      }
      var hMin = Math.min.apply(null, holidays);
      var hMax = Math.max.apply(null, holidays);
      fairHolidayDiff = hMax - hMin;
      if (fairHolidayDiff > 1) {
        violations.push({
          type: 'fair-holiday',
          date: null,
          memberId: null,
          message: '휴일 누적 횟수 차이가 ' + fairHolidayDiff + '회입니다 (1회까지 허용)'
        });
      }
    }

    return {
      violations: violations,
      fairTotalDiff: fairTotalDiff,
      fairHolidayDiff: fairHolidayDiff
    };
  }

  function checkRoster(input, roster) {
    return inspectRoster(input, roster).violations;
  }

  function scoreInspect(insp) {
    var score = 0;
    for (var v = 0; v < insp.violations.length; v++) {
      var type = insp.violations[v].type;
      if (type === 'fair-total' || type === 'fair-holiday') continue;
      score += HARD;
    }
    if (insp.fairTotalDiff > 1) score += insp.fairTotalDiff - 1;
    if (insp.fairHolidayDiff > 1) score += insp.fairHolidayDiff - 1;
    return score;
  }

  function swap(roster, dateA, dateB) {
    var copy = (roster || []).map(function (r) {
      return { date: r.date, memberId: r.memberId };
    });
    var ia = -1;
    var ib = -1;
    for (var i = 0; i < copy.length; i++) {
      if (copy[i].date === dateA) ia = i;
      if (copy[i].date === dateB) ib = i;
    }
    if (ia < 0 || ib < 0) return copy;
    var tmp = copy[ia].memberId;
    copy[ia].memberId = copy[ib].memberId;
    copy[ib].memberId = tmp;
    return copy;
  }

  function computeStats(input, roster) {
    var members = (input && input.members) || [];
    var norm = rosterByDate(input, roster);
    var days = norm.days;
    var byDate = norm.byDate;
    var dayInfo = Object.create(null);
    for (var i = 0; i < days.length; i++) dayInfo[days[i].date] = days[i];

    var byMember = Object.create(null);
    for (var mi = 0; mi < members.length; mi++) {
      byMember[members[mi].id] = [];
    }
    for (var di = 0; di < days.length; di++) {
      var date = days[di].date;
      var mid = Object.prototype.hasOwnProperty.call(byDate, date) ? byDate[date] : null;
      if (mid != null && byMember[mid]) byMember[mid].push(date);
    }

    var out = [];
    for (var j = 0; j < members.length; j++) {
      var m = members[j];
      var dates = (byMember[m.id] || []).slice().sort();
      var total = 0;
      var holiday = 0;
      var weekday = 0;
      for (var d = 0; d < dates.length; d++) {
        total++;
        if (dayInfo[dates[d]] && dayInfo[dates[d]].isHoliday) holiday++;
        else weekday++;
      }
      var prev = prevOf(input, m.id);
      out.push({
        memberId: m.id,
        name: m.name,
        total: total,
        holiday: holiday,
        weekday: weekday,
        cumTotal: prev.total + total,
        cumHoliday: prev.holiday + holiday,
        dates: dates
      });
    }
    return out;
  }

  function toCsv(input, roster) {
    var lines = ['날짜,요일,구분,당직자'];
    var norm = rosterByDate(input, roster);
    var days = norm.days;
    var byDate = norm.byDate;
    var mmap = norm.mmap;
    for (var d = 0; d < days.length; d++) {
      var day = days[d];
      var mid = Object.prototype.hasOwnProperty.call(byDate, day.date) ? byDate[day.date] : null;
      var name = mid != null && mmap[mid] ? mmap[mid].name : '';
      lines.push(
        [
          day.date,
          WEEKDAY_KO[day.weekday],
          day.isHoliday ? '휴일' : '평일',
          csvEscape(name)
        ].join(',')
      );
    }
    return lines.join('\n');
  }

  function canAssign(mid, dayIndex, assignment, minGap, unavailSets) {
    if (unavailSets[mid] && unavailSets[mid][dayIndex]) return false;
    for (var i = 0; i < assignment.length; i++) {
      if (assignment[i] !== mid) continue;
      if (Math.abs(i - dayIndex) < minGap) return false;
    }
    return true;
  }

  function buildRoster(days, assignment) {
    var roster = [];
    for (var i = 0; i < days.length; i++) {
      roster.push({ date: days[i].date, memberId: assignment[i] });
    }
    return roster;
  }

  function generate(input, options) {
    var errs = validateInput(input);
    if (errs.length) {
      return {
        ok: false,
        roster: [],
        violations: errs.map(function (message) {
          return { type: 'input', date: null, memberId: null, message: message };
        }),
        stats: [],
        score: Infinity
      };
    }

    options = options || {};
    var seed =
      options.seed != null
        ? options.seed >>> 0
        : ((Math.random() * 0x100000000) >>> 0);

    var members = input.members;
    var minGap = input.minGap == null ? 2 : input.minGap;
    var days = monthDays(input.month, input.holidays);
    var n = days.length;
    var pins = input.pins || {};
    var tStart = Date.now();

    var unavailSets = Object.create(null);
    if (input.unavailable) {
      for (var uid in input.unavailable) {
        if (!Object.prototype.hasOwnProperty.call(input.unavailable, uid)) continue;
        unavailSets[uid] = Object.create(null);
        var uarr = input.unavailable[uid] || [];
        for (var ui = 0; ui < uarr.length; ui++) {
          for (var di = 0; di < n; di++) {
            if (days[di].date === uarr[ui]) unavailSets[uid][di] = true;
          }
        }
      }
    }

    var pinned = Object.create(null);
    var baseAssign = new Array(n);
    for (var i = 0; i < n; i++) baseAssign[i] = null;

    for (var pi = 0; pi < n; pi++) {
      var pdate = days[pi].date;
      if (pins[pdate] != null) {
        baseAssign[pi] = pins[pdate];
        pinned[pi] = true;
      }
    }

    function evaluate(assign) {
      var roster = buildRoster(days, assign);
      var insp = inspectRoster(input, roster);
      return { roster: roster, violations: insp.violations, score: scoreInspect(insp) };
    }

    function candList(dayIndex, assignment) {
      var cands = [];
      for (var c = 0; c < members.length; c++) {
        var mid = members[c].id;
        if (canAssign(mid, dayIndex, assignment, minGap, unavailSets)) cands.push(mid);
      }
      return cands;
    }

    function fairnessKey(mid, dayIndex, counts, hCounts) {
      var isHol = days[dayIndex].isHoliday;
      var primary = isHol ? hCounts[mid] || 0 : counts[mid] || 0;
      var secondary = counts[mid] || 0;
      var h = hCounts[mid] || 0;
      return primary * 1000000 + secondary * 1000 + h;
    }

    function sortCandidates(cands, dayIndex, counts, hCounts, randFn) {
      var keyed = cands.map(function (mid) {
        return { mid: mid, key: fairnessKey(mid, dayIndex, counts, hCounts), r: randFn() };
      });
      keyed.sort(function (a, b) {
        return a.key - b.key || a.r - b.r;
      });
      return keyed.map(function (x) {
        return x.mid;
      });
    }

    function initCounts(assignment) {
      var counts = Object.create(null);
      var hCounts = Object.create(null);
      for (var mi = 0; mi < members.length; mi++) {
        var prev = prevOf(input, members[mi].id);
        counts[members[mi].id] = prev.total;
        hCounts[members[mi].id] = prev.holiday;
      }
      for (var ai = 0; ai < n; ai++) {
        if (assignment[ai] == null) continue;
        counts[assignment[ai]] = (counts[assignment[ai]] || 0) + 1;
        if (days[ai].isHoliday) hCounts[assignment[ai]] = (hCounts[assignment[ai]] || 0) + 1;
      }
      return { counts: counts, hCounts: hCounts };
    }

    var open = [];
    for (var oi = 0; oi < n; oi++) {
      if (!pinned[oi]) open.push(oi);
    }

    function deriveRestartSeed(base, restartIndex) {
      var x = (base ^ Math.imul(restartIndex + 1, 0x9e3779b9)) >>> 0;
      x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
      x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
      return (x ^ (x >>> 16)) >>> 0;
    }

    function cumTotals(assignment) {
      var counts = Object.create(null);
      var hCounts = Object.create(null);
      for (var mi = 0; mi < members.length; mi++) {
        var prev = prevOf(input, members[mi].id);
        counts[members[mi].id] = prev.total;
        hCounts[members[mi].id] = prev.holiday;
      }
      for (var ai = 0; ai < n; ai++) {
        if (assignment[ai] == null) continue;
        counts[assignment[ai]]++;
        if (days[ai].isHoliday) hCounts[assignment[ai]]++;
      }
      return { counts: counts, hCounts: hCounts };
    }

    function searchOnce(randFn, allowBacktrack, deadline) {
      var greedy = baseAssign.slice();
      var gc = initCounts(greedy);
      var order = open.slice().sort(function (a, b) {
        return candList(a, greedy).length - candList(b, greedy).length || a - b;
      });
      for (var gi = 0; gi < order.length; gi++) {
        var gDay = order[gi];
        if (greedy[gDay] != null) continue;
        var gCands = sortCandidates(candList(gDay, greedy), gDay, gc.counts, gc.hCounts, randFn);
        if (gCands.length === 0) {
          greedy[gDay] = null;
          continue;
        }
        var pick = gCands[0];
        greedy[gDay] = pick;
        gc.counts[pick] = (gc.counts[pick] || 0) + 1;
        if (days[gDay].isHoliday) gc.hCounts[pick] = (gc.hCounts[pick] || 0) + 1;
      }

      var localBest = evaluate(greedy);
      var current = greedy.slice();
      var currentScore = localBest.score;

      var attempts = Math.min(8000, Math.max(600, n * members.length * 16));
      for (var t = 0; t < attempts && currentScore > 0; t++) {
        if (Date.now() > deadline) break;
        var next = current.slice();
        var mode = randFn();
        if (mode < 0.3) {
          var a = Math.floor(randFn() * n);
          var b = Math.floor(randFn() * n);
          if (a === b || pinned[a] || pinned[b]) continue;
          var tmp = next[a];
          next[a] = next[b];
          next[b] = tmp;
        } else if (mode < 0.5) {
          var dIdx = Math.floor(randFn() * n);
          if (pinned[dIdx]) continue;
          var saved = next[dIdx];
          next[dIdx] = null;
          var cands2 = candList(dIdx, next);
          next[dIdx] = saved;
          if (cands2.length === 0) continue;
          next[dIdx] = cands2[Math.floor(randFn() * cands2.length)];
        } else if (mode < 0.7) {
          var x = Math.floor(randFn() * n);
          var y = Math.floor(randFn() * n);
          var z = Math.floor(randFn() * n);
          if (x === y || y === z || x === z) continue;
          if (pinned[x] || pinned[y] || pinned[z]) continue;
          var vx = next[x];
          next[x] = next[z];
          next[z] = next[y];
          next[y] = vx;
        } else {
          // Fairness repair: move a day from a high-count member to a low-count member
          var ct = cumTotals(next);
          var useHoliday = randFn() < 0.5;
          var highId = null;
          var lowId = null;
          var highVal = -Infinity;
          var lowVal = Infinity;
          for (var fi = 0; fi < members.length; fi++) {
            var fid = members[fi].id;
            var val = useHoliday ? ct.hCounts[fid] : ct.counts[fid];
            if (val > highVal) {
              highVal = val;
              highId = fid;
            }
            if (val < lowVal) {
              lowVal = val;
              lowId = fid;
            }
          }
          if (!highId || !lowId || highId === lowId || highVal - lowVal <= 1) continue;
          var candDays = [];
          for (var fd = 0; fd < n; fd++) {
            if (pinned[fd] || next[fd] !== highId) continue;
            if (useHoliday && !days[fd].isHoliday) continue;
            if (!useHoliday && days[fd].isHoliday) continue;
            next[fd] = null;
            if (canAssign(lowId, fd, next, minGap, unavailSets)) candDays.push(fd);
            next[fd] = highId;
          }
          if (candDays.length === 0) {
            for (var fd2 = 0; fd2 < n; fd2++) {
              if (pinned[fd2] || next[fd2] !== highId) continue;
              next[fd2] = null;
              if (canAssign(lowId, fd2, next, minGap, unavailSets)) candDays.push(fd2);
              next[fd2] = highId;
            }
          }
          if (candDays.length === 0) continue;
          next[candDays[Math.floor(randFn() * candDays.length)]] = lowId;
        }

        var ev2 = evaluate(next);
        if (ev2.score <= currentScore) {
          current = next;
          currentScore = ev2.score;
          if (ev2.score < localBest.score) localBest = ev2;
          if (ev2.score === 0) break;
        }
      }

      // Backtrack only for hard violations (score >= HARD), not fairness-only
      if (
        allowBacktrack &&
        localBest.score >= HARD &&
        open.length <= 40 &&
        Date.now() < deadline
      ) {
        var nodes = 0;
        var nodeLimit = Math.min(40000, Math.max(2000, open.length * members.length * 20));
        var decided = new Array(n);
        for (var di0 = 0; di0 < n; di0++) decided[di0] = !!pinned[di0];
        var work = baseAssign.slice();
        var startCounts = initCounts(work);

        function bt(assignment, counts, hCounts) {
          if (localBest.score === 0) return true;
          if (Date.now() > deadline || nodes++ > nodeLimit) return false;

          var remaining = [];
          for (var ri = 0; ri < open.length; ri++) {
            if (!decided[open[ri]]) remaining.push(open[ri]);
          }
          if (remaining.length === 0) {
            var ev = evaluate(assignment);
            if (ev.score < localBest.score) localBest = ev;
            return ev.score === 0;
          }

          var bestDay = remaining[0];
          var bestCands = candList(bestDay, assignment);
          for (var r = 1; r < remaining.length; r++) {
            var day = remaining[r];
            var cs = candList(day, assignment);
            if (
              cs.length < bestCands.length ||
              (cs.length === bestCands.length && day < bestDay)
            ) {
              bestDay = day;
              bestCands = cs;
            }
          }

          decided[bestDay] = true;
          if (bestCands.length === 0) {
            assignment[bestDay] = null;
            var okEmpty = bt(assignment, counts, hCounts);
            decided[bestDay] = false;
            return okEmpty;
          }

          var ordered = sortCandidates(bestCands, bestDay, counts, hCounts, randFn);
          for (var ci = 0; ci < ordered.length; ci++) {
            var mid = ordered[ci];
            assignment[bestDay] = mid;
            counts[mid] = (counts[mid] || 0) + 1;
            if (days[bestDay].isHoliday) hCounts[mid] = (hCounts[mid] || 0) + 1;

            if (bt(assignment, counts, hCounts)) return true;

            counts[mid]--;
            if (days[bestDay].isHoliday) hCounts[mid]--;
            assignment[bestDay] = null;
            if (Date.now() > deadline) {
              decided[bestDay] = false;
              return false;
            }
          }
          decided[bestDay] = false;
          return false;
        }

        bt(work, startCounts.counts, startCounts.hCounts);
      }

      return localBest;
    }

    var deadline = tStart + 480;
    var maxRestarts = 16;
    var bestResult = null;

    for (var restart = 0; restart < maxRestarts; restart++) {
      if (Date.now() > deadline) break;
      var runSeed = restart === 0 ? seed : deriveRestartSeed(seed, restart);
      var runRand = mulberry32(runSeed);
      var result = searchOnce(runRand, restart === 0, deadline);
      if (!bestResult || result.score < bestResult.score) bestResult = result;
      if (bestResult.score === 0) break;
    }

    var stats = computeStats(input, bestResult.roster);
    return {
      ok: bestResult.violations.length === 0,
      roster: bestResult.roster,
      violations: bestResult.violations,
      stats: stats,
      score: bestResult.score
    };
  }

  var api = {
    parseMembers: parseMembers,
    parseDates: parseDates,
    monthDays: monthDays,
    validateInput: validateInput,
    generate: generate,
    checkRoster: checkRoster,
    swap: swap,
    computeStats: computeStats,
    toCsv: toCsv
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DutyEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
