import {
  FIRST_DATE, LAST_DATE, TOTAL_DAYS, MAX_VISIBLE_DAYS,
  STATUSES as statuses, STATUS_ORDER as statusOrder, dayIndex, dateISO, todayMSK,
  clampDay, currentPeriod, statusAt as storedStatus, summarize as summarizeSlots,
  groupCount as countSlots, bestWindows, validDuration
} from "./calendar-core.js?v=546b3d7d7159";

(() => {
  const root = document.getElementById("november-calendars");
  const find = key => root.querySelector("[data-" + key + "]");
  const dateStrip = find("dates");
  const hoursPane = find("hours");
  const calendar = hoursPane.closest(".calendar");
  const owner = find("owner");
  const peoplePicker = find("people");
  const tools = find("tools");
  const windowsPane = find("windows");
  const details = find("details");
  const feedback = find("feedback");
  const durationHours = find("duration-hours");
  const durationMinutes = find("duration-minutes");
  const limitInput = find("day-limit");
  const movesInput = find("moves");
  const lastResortInput = find("last-resort");
  const demoMode = root.hasAttribute("data-demo");
  const apiOrigin = root.dataset.apiOrigin;
  const sessionKey = "friends-calendar-november-session";
  let apiToken = apiOrigin ? sessionStorage.getItem(sessionKey) : null;
  const mobile = window.matchMedia("(max-width: 599px)");
  const demoPeople = ["Глеб", "Алиса", "Соня", "Кристина", "Лиза", "Даша"];
  let people = demoMode ? demoPeople : [];
  let marks = demoMode ? demoPeople.map(() => []) : [];
  let viewer = demoMode ? 0 : -1;
  let identity = -1;
  let saving = false;
  let signingIn = false;
  let initialized = demoMode;
  const signin = find("signin");
  const sessionNote = find("session-note");
  const dayHours = 24;
  let today = todayMSK();
  const initialPeriod = currentPeriod("month", today);
  let loading = false;
  let loadId = 0;
  let writeRevision = 0;
  let maxDays = 7;
  let columnCount = 1;
  function fittingDays() {
    const fits = Math.floor((hoursPane.clientWidth - 60) / 132);
    return mobile.matches ? 1 : Math.min(maxDays, Math.max(1, fits));
  }
  const initialDay = Math.max(initialPeriod[0], Math.min(clampDay(dayIndex(today)), initialPeriod[1]));
  const state = {
    section:"mine", person:-1, day:initialDay, brush:1, start:initialDay * 24 + 10, duration:60,
    range:false, anchor:null, from:initialPeriod[0], to:initialPeriod[1], mode:"month"
  };
  find("from").value = dateISO(state.from);
  find("to").value = dateISO(state.to);
  const dateFormatter = new Intl.DateTimeFormat("ru", {
    timeZone:"UTC", weekday:"short", day:"numeric", month:"long", year:"numeric"
  });
  function statusAt(person, index) {
    return storedStatus(marks, person, index);
  }
  let drag = null;
  let ignoreClick = false;

  function clock(minutes) {
    return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
  }

  function dateLabel(day) {
    return dateFormatter.format(new Date(dateISO(day) + "T00:00:00Z"));
  }

  function timeLabel(start, duration = 60) {
    const firstDay = Math.floor(start / 24);
    const firstMinute = start % 24 * 60;
    const endMinute = firstMinute + duration;
    const lastDay = firstDay + Math.floor(endMinute / 1440);
    const end = lastDay === firstDay ? clock(endMinute) : dateLabel(lastDay) + " " + clock(endMinute % 1440);
    return dateLabel(firstDay) + " · " + clock(firstMinute) + "–" + end;
  }

  function filters() {
    return {moves:movesInput.checked, lastResort:lastResortInput.checked, pending:find("pending").checked};
  }

  function summarize(start, duration) {
    return summarizeSlots(marks, people.length, start, duration);
  }

  function cell(index, person) {
    const editable = state.section === "mine" && person >= 0;
    const group = person === -1;
    const summary = group ? summarize(index, 60) : null;
    const status = group ? summary.tone : statusAt(person, index);
    const selected = !editable && index >= state.start && index < state.start + Math.ceil(state.duration / 60);
    const past = Math.floor(index / 24) < dayIndex(today);
    const count = group ? groupCount(summary) : null;
    const mark = group ? count.number + "/" + people.length : statuses[status].symbol;
    const label = group ? count.label + " " + count.number + " из " + people.length :
      people[person] + " · " + statuses[status].label;
    return '<button type="button" ' + (editable ? 'data-edit' : 'data-slot') + '="' + index +
      '" data-person-cell="' + person + '" data-status="' + status + '"' +
      (past ? ' data-past' : '') + (editable && (saving || loading) ? ' disabled' : '') +
      (editable ? (state.anchor === index ? ' data-preview' : '') : ' aria-pressed="' + selected + '"') +
      ' aria-label="' + timeLabel(index) + ' · ' + label + (past ? ' · Дата уже прошла' : '') + '" title="' + label + '">' +
      mark + '</button>';
  }

  function groupCount(summary) {
    return {
      number:countSlots(summary, filters()),
      label:movesInput.checked || lastResortInput.checked ? "могут" : "свободны"
    };
  }

  function renderHours() {
    if (!initialized || loading || (state.section === "mine" && viewer < 0)) {
      hoursPane.innerHTML = "";
      find("period").textContent = "";
      calendar.hidden = true;
      return;
    }
    calendar.hidden = false;
    columnCount = Math.min(fittingDays(), state.to - state.day + 1);
    const person = state.section === "mine" ? viewer : state.person;
    const columns = Array.from({length:columnCount}, (_, offset) => state.day + offset);
    const title = columns.length === 1 ? dateLabel(state.day) : dateLabel(state.day) + " — " + dateLabel(columns.at(-1));
    hoursPane.innerHTML = '<div class="hour-grid">' +
      '<span class="grid-label"></span>' +
      columns.map(day => '<strong class="grid-label"' + (day < dayIndex(today) ? ' data-past' : '') + '>' +
        new Intl.DateTimeFormat("ru", {timeZone:"UTC", weekday:"short", day:"numeric", month:"2-digit"})
          .format(new Date(dateISO(day) + "T00:00:00Z")) + '</strong>').join('') +
      Array.from({length:dayHours}, (_, hour) => '<span class="hour-label" data-hour-row="' + hour +
        '">' + clock(hour * 60) + '</span>' + columns.map(day => cell(day * dayHours + hour, person)).join('')).join('') +
      '</div>';
    find("period").textContent = title;
    hoursPane.firstElementChild.style.setProperty("--columns", columns.length);
    updateDates();
  }

  function scrollToHour(hour) {
    const row = hoursPane.querySelector('[data-hour-row="' + hour + '"]');
    row?.scrollIntoView({block:"start"});
  }

  function renderWindows() {
    const visible = initialized && !loading && state.section === "group" && state.person === -1;
    if (!visible) return;
    const duration = meetingDuration();
    if (duration === null) {
      find("results").innerHTML = "";
      return;
    }
    const windows = bestWindows(marks, people.length, state.from, state.to, duration, filters(), today);
    find("results").innerHTML = windows.length ? '<ul class="window-list">' + windows.slice(0, 5).map(window => {
      const count = groupCount(window);
      const label = count.label[0].toUpperCase() + count.label.slice(1);
      const toneLabel = window.tone === 1 ? '' : ' · ' + statuses[window.tone].label;
      return '<li><button type="button" data-window="' + window.start + '" data-status="' + window.tone +
        '" aria-pressed="' + (state.start === window.start && state.duration === duration) + '"><strong>' +
        timeLabel(window.start, duration) + '</strong><span>' + label + ' ' + count.number + '/' + people.length +
        toneLabel + '</span></button></li>';
    }).join('') +
      '</ul><p class="feedback">Подходящих будущих окон во всём выбранном периоде — ' + windows.length + '</p>' :
      '<p class="feedback">В выбранном периоде подходящих будущих окон нет.</p>';
  }

  function meetingDuration() {
    const hours = durationHours.valueAsNumber;
    const minutes = durationMinutes.valueAsNumber;
    const duration = hours * 60 + minutes;
    const valid = durationHours.validity.valid && durationMinutes.validity.valid && validDuration(duration);
    find("duration-error").textContent = valid ? "" : "Укажите длительность от 1 минуты до 24 часов, целые часы и минуты.";
    return valid ? duration : null;
  }

  function renderDetails() {
    if (!initialized || loading || state.section === "mine") {
      details.innerHTML = "";
      return;
    }
    const summary = summarize(state.start, state.duration);
    const {answers} = summary;
    const count = groupCount(summary);
    const group = state.person === -1;
    details.innerHTML = '<strong>' + timeLabel(state.start, state.duration) + (group ? ' · ' + count.label + ' ' + count.number + '/' + people.length : '') +
      '</strong><div class="answers">' + answers.map((status, index) => group || state.person === index ?
        '<span data-status="' + status + '">' + people[index] + ' · ' + statuses[status].label + '</span>' : '').join('') + '</div>';
  }

  function renderTools() {
    tools.hidden = !initialized || (state.section === "mine" && viewer < 0);
    const editable = state.section === "mine";
    tools.innerHTML = statusOrder.map(index => {
      const {label, symbol} = statuses[index];
      const caption = (symbol ? symbol + ' ' : '') + (editable && index === 0 ? "Стереть" : label);
      return editable ? '<button type="button" data-brush="' + index + '" data-status="' + index +
        '" aria-pressed="' + (state.brush === index) + '">' + caption + '</button>' :
        '<span data-status="' + index + '">' + caption + '</span>';
    }).join('') + (editable ? '<button type="button" data-range aria-pressed="' + state.range + '">Диапазон</button>' : '');
  }

  function updateDates() {
    const days = Array.from({length:Math.min(columnCount, state.to - state.day + 1)}, (_, offset) => state.day + offset);
    dateStrip.innerHTML = days.map(day => {
      const date = new Date(dateISO(day) + "T00:00:00Z");
      const weekday = date.getUTCDay();
      const short = new Intl.DateTimeFormat("ru", {timeZone:"UTC",weekday:"short"}).format(date);
      return '<button type="button" data-date="' + day + '"' +
        (weekday === 0 || weekday === 6 ? ' data-weekend' : '') + (day < dayIndex(today) ? ' data-past' : '') +
        ' aria-current="' + (day === state.day ? 'date' : 'false') + '" aria-label="' + dateLabel(day) +
        '"><span>' + short + '</span><strong>' + date.getUTCDate() + '</strong></button>';
    }).join('');
    root.querySelector('[data-step="-1"]').disabled = state.day === state.from;
    root.querySelector('[data-step="1"]').disabled = state.day + columnCount > state.to;
    find("range-label").textContent = dateLabel(state.from) + " — " + dateLabel(state.to) +
      " · на экране " + Math.min(columnCount, state.to - state.day + 1) + " из " + (state.to - state.from + 1) + " дней";
  }

  function render() {
    for (const button of root.querySelectorAll("[data-section], [data-person], [data-identity-option]")) {
      const {section, person, identityOption} = button.dataset;
      const selected = section !== undefined ? section === state.section :
        person !== undefined ? Number(person) === state.person : Number(identityOption) === (identity >= 0 ? identity : viewer);
      button.setAttribute("aria-pressed", selected);
      if (identityOption !== undefined) button.disabled = saving || signingIn || loading;
    }
    signin.hidden = demoMode || identity < 0;
    signin.querySelector("button").disabled = signingIn || loading;
    find("signout").hidden = demoMode || viewer < 0;
    find("date-controls").hidden = !initialized;
    find("quick-hours").hidden = find("date-controls").hidden;
    peoplePicker.hidden = !initialized || state.section === "mine";
    owner.textContent = state.section === "mine" ? (viewer < 0 ? "" : "Мой календарь · " + people[viewer]) :
      state.person === -1 ? "Все участники" : "Календарь · " + people[state.person];
    updateDates();
    renderTools();
    windowsPane.hidden = !initialized || loading || state.section !== "group" || state.person !== -1;
    renderHours();
    renderWindows();
    renderDetails();
  }

  function setDay(day) {
    day = Math.max(state.from, Math.min(state.to, day));
    if (state.day === day) return;
    state.day = day;
    state.start = day * dayHours + state.start % dayHours;
    state.duration = 60;
    state.anchor = null;
    feedback.textContent = "";
    render();
  }

  function rectangle(a, b) {
    const firstDay = Math.min(Math.floor(a / dayHours), Math.floor(b / dayHours));
    const lastDay = Math.max(Math.floor(a / dayHours), Math.floor(b / dayHours));
    const firstHour = Math.min(a % dayHours, b % dayHours);
    const lastHour = Math.max(a % dayHours, b % dayHours);
    const result = [];
    for (let day = firstDay; day <= lastDay; day++) {
      for (let hour = firstHour; hour <= lastHour; hour++) result.push(day * dayHours + hour);
    }
    return result;
  }

  async function paint(a, b) {
    if (viewer < 0 || saving || loading) return;
    const cells = rectangle(a, b);
    const status = state.brush;
    const participant = viewer;
    state.anchor = null;
    saving = true;
    writeRevision++;
    render();
    let confirmedPastDate;
    if (cells.some(cell => Math.floor(cell / 24) < dayIndex(todayMSK()))) {
      if (!await confirmPast()) {
        saving = false;
        feedback.textContent = "Изменения отменены.";
        render();
        return;
      }
      confirmedPastDate = todayMSK();
    }
    if (!demoMode) {
      try {
        const payload = {cells, status, participant, confirmedPastDate};
        try {
          await request("/api/marks", "PUT", payload);
        } catch (error) {
          if (error.status !== 409 || !await confirmPast()) throw error;
          payload.confirmedPastDate = error.today;
          await request("/api/marks", "PUT", payload);
        }
        for (const index of cells) marks[participant][index] = status;
      } catch (error) {
        feedback.textContent = error.message;
        return;
      } finally {
        saving = false;
        render();
      }
    }
    if (demoMode) {
      for (const index of cells) marks[participant][index] = status;
      saving = false;
    }
    feedback.textContent = (status === 0 ? "Отметки сняты" : statuses[status].label) + " · часов — " + cells.length;
    if (state.section === "mine") {
      renderHours();
      hoursPane.querySelector('[data-edit="' + b + '"]')?.focus({preventScroll:true});
    }
  }

  function confirmPast() {
    const dialog = find("past-dialog");
    dialog.returnValue = "";
    return new Promise(resolve => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "save"), {once:true});
      dialog.showModal();
    });
  }

  function selectWindow(index, duration) {
    state.start = index;
    state.duration = duration;
    const day = Math.floor(index / 24);
    if (day < state.day || day >= state.day + columnCount) state.day = day;
    renderHours();
    renderDetails();
    renderWindows();
  }

  function renderPeople() {
    const display = name => name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    find("identity").innerHTML = people.map((name, index) =>
      '<button type="button" data-identity-option="' + index + '">' + display(name) + '</button>').join('');
    peoplePicker.innerHTML = '<button type="button" data-person="-1">Все</button>' +
      people.map((name, index) => '<button type="button" data-person="' + index + '">' + display(name) + '</button>').join('');
  }

  async function request(path, method = "GET", body) {
    const headers = new Headers();
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (apiToken) headers.set("Authorization", "Bearer " + apiToken);
    const response = await fetch((apiOrigin ?? "") + path, {
      method, cache:"no-store",
      headers,
      ...(body === undefined ? {} : {body:JSON.stringify(body)})
    });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error);
      error.status = response.status;
      error.today = result.today;
      throw error;
    }
    return result;
  }

  async function load() {
    const id = ++loadId;
    const revision = writeRevision;
    loading = true;
    feedback.textContent = "Загружаем отметки выбранного периода…";
    render();
    try {
      const result = await request("/api/calendar?from=" + dateISO(state.from) + "&to=" + dateISO(state.to));
      if (id !== loadId || revision !== writeRevision) return;
      if (result.calendar?.version !== 2) throw new Error("Сервер пока не поддерживает новый диапазон дат.");
      people = result.people;
      marks = result.marks;
      viewer = result.viewer;
      initialized = true;
      sessionNote.textContent = viewer < 0 ? "Выберите своё имя и введите код приглашения." : "Вы отмечаете как " + people[viewer] + ".";
      renderPeople();
      feedback.textContent = "";
    } catch (error) {
      if (id !== loadId) return;
      initialized = false;
      sessionNote.textContent = "Календарь не загрузился. " + error.message;
    } finally {
      if (id === loadId) {
        loading = false;
        render();
      }
    }
  }

  function applyPeriod(from, to, mode) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to >= TOTAL_DAYS || from > to) {
      feedback.textContent = "Выберите период с " + FIRST_DATE + " по " + LAST_DATE + ".";
      return;
    }
    if (saving || signingIn) return;
    state.from = from;
    state.to = to;
    state.mode = mode;
    today = todayMSK();
    state.day = mode === "custom" ? from : Math.max(from, Math.min(to, clampDay(dayIndex(today))));
    state.start = state.day * 24 + 10;
    state.duration = 60;
    state.anchor = null;
    drag = null;
    find("from").value = dateISO(from);
    find("to").value = dateISO(to);
    if (demoMode) render();
    else load();
  }

  find("period-form").addEventListener("submit", event => {
    event.preventDefault();
    applyPeriod(dayIndex(find("from").value), dayIndex(find("to").value), "custom");
  });
  limitInput.addEventListener("change", () => {
    if (!limitInput.checkValidity()) {
      limitInput.reportValidity();
      return;
    }
    maxDays = Math.min(MAX_VISIBLE_DAYS, limitInput.valueAsNumber);
    updateLayout();
  });

  signin.addEventListener("submit", async event => {
    event.preventDefault();
    if (identity < 0 || signingIn || saving || loading) return;
    signingIn = true;
    render();
    const input = signin.elements.code;
    try {
      const result = await request("/api/session", "POST", {participant:identity, code:input.value});
      if (apiOrigin) {
        apiToken = result.token;
        sessionStorage.setItem(sessionKey, apiToken);
      }
      viewer = result.viewer;
      identity = -1;
      state.section = "mine";
      input.value = "";
      sessionNote.textContent = "Вы отмечаете как " + people[viewer] + ".";
    } catch (error) {
      sessionNote.textContent = error.message;
    } finally {
      signingIn = false;
      render();
    }
  });

  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    const d = button.dataset;
    if ("preset" in d) {
      const [from, to] = currentPeriod(d.preset);
      applyPeriod(from, to, d.preset);
    } else if ("identityOption" in d) {
      if (saving || signingIn || loading) return;
      identity = Number(d.identityOption);
      if (demoMode) {
        viewer = identity;
        state.section = "mine";
        sessionNote.textContent = "Вы отмечаете как " + people[viewer] + ".";
      } else {
        sessionNote.textContent = "Выбрано имя: " + people[identity] + ".";
      }
      state.anchor = null;
      feedback.textContent = "";
      render();
      if (!demoMode) signin.elements.code.focus();
    } else if ("signout" in d) {
      if (!saving && !loading && !signingIn) signOut();
    } else if ("jump" in d) {
      scrollToHour(Number(d.jump));
    } else if ("section" in d || "person" in d) {
      if ("section" in d) state.section = d.section;
      if ("person" in d) state.person = Number(d.person);
      state.anchor = null;
      feedback.textContent = "";
      render();
      if (!demoMode && state.section === "group" && !saving && !loading) refreshMarks();
    } else if ("step" in d || "date" in d) {
      if (saving || loading) return;
      setDay("step" in d ? state.day + Number(d.step) * columnCount : Number(d.date));
    } else if ("brush" in d || "range" in d) {
      const selector = "brush" in d ? '[data-brush="' + d.brush + '"]' : "[data-range]";
      if ("brush" in d) state.brush = Number(d.brush);
      else state.range = !state.range;
      state.anchor = null;
      feedback.textContent = state.range ? "Выберите первый и последний час диапазона." : "";
      renderTools();
      renderHours();
      tools.querySelector(selector).focus();
    } else if ("edit" in d) {
      if (saving || loading || ignoreClick && event.detail !== 0) return;
      const index = Number(d.edit);
      if (state.range && state.anchor === null) {
        state.anchor = index;
        button.setAttribute("data-preview", "");
        feedback.textContent = "Теперь выберите последний час диапазона.";
      } else {
        paint(state.anchor ?? index, index);
      }
    } else if ("slot" in d || "window" in d) {
      const ranked = "window" in d;
      const index = Number(ranked ? d.window : d.slot);
      const focus = ranked ? '[data-window="' + index + '"]' :
        '[data-slot="' + index + '"][data-person-cell="' + d.personCell + '"]';
      const duration = ranked ? meetingDuration() : 60;
      if (duration === null) return;
      selectWindow(index, duration);
      if (ranked) scrollToHour(index % dayHours);
      root.querySelector(focus)?.focus({preventScroll:true});
    }
  });

  hoursPane.addEventListener("pointerdown", event => {
    const button = event.target.closest("[data-edit]");
    if (!button || saving || loading || state.range || event.pointerType !== "mouse" || event.button !== 0) return;
    const anchor = Number(button.dataset.edit);
    drag = {id:event.pointerId, anchor, end:anchor};
  });

  hoursPane.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const target = event.target.closest("[data-edit]");
    if (!target) return;
    const end = Number(target.dataset.edit);
    if (end === drag.end) return;
    drag.end = end;
    const highlighted = rectangle(drag.anchor, end);
    for (const button of hoursPane.querySelectorAll("[data-edit]")) {
      button.toggleAttribute("data-preview", highlighted.includes(Number(button.dataset.edit)));
    }
  });

  window.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    const {anchor, end} = drag;
    drag = null;
    if (anchor === end) {
      hoursPane.querySelectorAll("[data-preview]").forEach(button => button.removeAttribute("data-preview"));
      return;
    }
    ignoreClick = true;
    paint(anchor, end);
    setTimeout(() => { ignoreClick = false; }, 0);
  });
  window.addEventListener("pointercancel", () => {
    if (!drag) return;
    drag = null;
    hoursPane.querySelectorAll("[data-preview]").forEach(button => button.removeAttribute("data-preview"));
  });
  windowsPane.addEventListener("change", event => {
    if (event.target === movesInput || event.target === lastResortInput) {
      renderHours();
      renderDetails();
    }
    renderWindows();
  });
  async function refreshMarks() {
    if (!saving && !loading && state.section === "group") await load();
  }

  async function signOut() {
    try {
      await request("/api/session", "DELETE");
      if (apiOrigin) {
        apiToken = null;
        sessionStorage.removeItem(sessionKey);
      }
      viewer = -1;
      identity = -1;
      state.anchor = null;
      feedback.textContent = "";
      sessionNote.textContent = "Выберите своё имя и введите код приглашения.";
      render();
    } catch (error) {
      sessionNote.textContent = error.message;
    }
  }

  function updateLayout() {
    const nextCount = Math.min(fittingDays(), state.to - state.day + 1);
    if (calendar.hidden || columnCount === nextCount) return;
    const selectedDay = Math.floor(state.start / dayHours);
    if (selectedDay >= state.day + nextCount) {
      state.start = state.day * dayHours + state.start % dayHours;
      state.duration = 60;
    }
    state.anchor = null;
    drag = null;
    render();
  }
  new ResizeObserver(updateLayout).observe(hoursPane);
  mobile.addEventListener("change", updateLayout);
  window.addEventListener("focus", () => {
    if (saving || loading || today === todayMSK()) return;
    today = todayMSK();
    render();
  });
  renderPeople();
  render();
  if (demoMode) {
    sessionNote.textContent = "Вы отмечаете как " + people[viewer] + ". Нажмите на другое имя, чтобы сменить участника.";
  }
  else load();
})();
