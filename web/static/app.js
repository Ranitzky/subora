"use strict";

const $ = (selector) => document.querySelector(selector);
if ($("#zones") && Intl.supportedValuesOf) {
  for (const zone of Intl.supportedValuesOf("timeZone")) $("#zones").append(new Option(zone, zone));
}
const setupPreferences = $("#setup-preferences");
if (setupPreferences) {
  const { theme, language } = setupPreferences.elements;
  theme.addEventListener("change", () => {
    document.documentElement.dataset.theme = theme.value;
    const url = new URL(location.href);
    url.searchParams.set("theme", theme.value);
    history.replaceState(null, "", url);
  });
  language.addEventListener("change", () => {
    const preferences = new URLSearchParams({ language: language.value, theme: theme.value });
    location.replace("/?" + preferences);
  });
}
for (const zone of document.querySelectorAll("[data-browser-zone]")) {
  zone.value = Intl.DateTimeFormat().resolvedOptions().timeZone || zone.value;
}
$("#skip-password")?.addEventListener("click", (event) => {
  event.preventDefault();
  $("#passwordless").requestSubmit();
});
$("#back")?.addEventListener("click", () => (history.length > 1 ? history.back() : location.assign("/")));

const panel = $("dialog");
if (panel) {
  panel.showModal();
  let dirty = false;
  const leave = (event) => {
    if (dirty && !confirm(document.body.dataset.unsaved)) {
      event.preventDefault();
      return false;
    }
    dirty = false;
    return true;
  };
  panel.addEventListener("input", (e) => {
    if (e.target.closest("[data-watch]")) dirty = true;
  });
  panel.addEventListener("click", (e) => {
    if (e.target.closest("a:not([target])")) leave(e);
    if (e.target === panel) {
      const { left, right, top, bottom } = panel.getBoundingClientRect();
      const outside = e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
      if (outside && leave(e)) location.replace(panel.dataset.base);
    }
  });
  panel.addEventListener("cancel", (e) => {
    e.preventDefault();
    if (leave(e)) location.replace(panel.dataset.back);
  });
  panel.addEventListener("submit", (e) => {
    if (e.submitter?.dataset.confirm && !confirm(e.submitter.dataset.confirm)) return e.preventDefault();
    if (!e.target.matches("[data-watch]") && !leave(e)) return;
    dirty = false;
  });
  window.addEventListener("beforeunload", (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  const parseAmount = (v) => {
    const s = v.trim().replace(",", ".");
    return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(parseFloat(s) * 100) : 0;
  };
  const addPeriod = (iso, count, unit) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return "";
    let dt;
    if (unit === "day") dt = new Date(Date.UTC(y, m - 1, d + count));
    else if (unit === "week") dt = new Date(Date.UTC(y, m - 1, d + count * 7));
    else {
      const months = unit === "year" ? count * 12 : count;
      const last = new Date(Date.UTC(y, m - 1 + months + 1, 0));
      dt = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate())));
    }
    return dt.toISOString().slice(0, 10);
  };
  function watchDateError(form, input, error, tooEarly = () => error.dataset.tooEarly) {
    function showError() {
      const message = input.validity.rangeUnderflow ? tooEarly() : input.validationMessage;
      error.hidden = !message;
      error.textContent = message;
      if (message) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
    input.addEventListener("invalid", (event) => {
      event.preventDefault();
      showError();
      if (input === form.querySelector(":invalid")) {
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: "center" });
      }
    });
    return () => {
      if (!error.hidden) showError();
    };
  }
  const edit = $("#edit");
  if (edit) {
    const f = edit.elements;
    const startMinimum = f.since.min;
    const refreshStartError = watchDateError(edit, f.since, $("#start-error"));
    f.since.addEventListener("input", () => {
      f.since.min = f.since.value === f.since.defaultValue ? startMinimum : f.since.dataset.minStart;
      refreshStartError();
    });
    const trialEndError = $("#trial-end-error");
    const refreshTrialEndError = f.trial_end && watchDateError(edit, f.trial_end, trialEndError, () =>
      f.trial_end.value <= f.since.value ? trialEndError.dataset.tooEarly : trialEndError.dataset.beforeToday,
    );
    const preview = $("#schedule-preview");
    const today = preview?.dataset.today || "";
    const cycleUnit = () => (f.cycle.value === "custom" ? f.unit.value : f.cycle.value.split("-")[1]);
    let customTrialUnit = !!f.trial_end?.value;
    const defaultTrialDuration = (since, unit) => {
      if (!since) return 1;
      for (let n = 1; n <= 365; n++) {
        const end = addPeriod(since, n, unit);
        if (end && end >= today && end > since) return n;
      }
      return 1;
    };
    function syncTrialEnd() {
      if (!f.trial_every || !f.trial_end) return;
      const n = Number(f.trial_every.value);
      if (Number.isInteger(n) && n >= 1 && n <= 365 && f.since.value) {
        f.trial_end.value = addPeriod(f.since.value, n, f.trial_unit.value);
      }
    }
    const scheduleFields = ["since", "cycle", "every", "unit", "anchor", "trial", "trial_amount", "trial_mode", "trial_every", "trial_unit", "trial_end"];
    let previewTimer, previewRequest;
    function updatePreview() {
      clearTimeout(previewTimer);
      previewRequest?.abort();
      previewTimer = setTimeout(async () => {
        const request = new AbortController();
        previewRequest = request;
        const data = new FormData(edit);
        const body = new URLSearchParams();
        for (const key of ["csrf", "id", ...scheduleFields]) {
          if (data.has(key)) body.set(key, data.get(key));
        }
        try {
          const response = await fetch("/subscription/preview", { method: "POST", body, signal: request.signal });
          const text = response.ok ? await response.text() : "";
          if (!request.signal.aborted) preview.textContent = text;
        } catch {
          if (!request.signal.aborted) preview.textContent = "";
        }
      }, 120);
    }
    function fields(e) {
      $("#custom").hidden = f.cycle.value !== "custom";
      if (f.since.value) {
        if (f.effective) f.effective.min = f.since.value;
        if (f.anchor) f.anchor.min = f.since.value > today ? f.since.value : today;
      }
      if (f.trial) {
        const target = e?.target;
        if (target === f.trial_unit) customTrialUnit = true;
        if ((target === f.cycle || target === f.unit) && !customTrialUnit && f.trial_unit) {
          f.trial_unit.value = cycleUnit();
        }
        if (target === f.trial_end && f.trial_every) {
          f.trial_every.value = "";
        }
        if ((target === f.trial || !target) && f.trial.checked && !f.trial_end.value) {
          if (!f.trial_every.value) {
            f.trial_every.value = String(defaultTrialDuration(f.since.value, f.trial_unit.value));
          }
          syncTrialEnd();
        }
        if (
          target === f.trial_every ||
          target === f.trial_unit ||
          target === f.since ||
          target === f.cycle ||
          target === f.unit
        ) {
          syncTrialEnd();
        }
        const on = f.trial.checked;
        const paid = on && parseAmount(f.trial_amount.value) > 0;
        $("#price-label").hidden = on;
        $("#regular-price-label").hidden = !on;
        if ($("#effective-wrap")) $("#effective-wrap").hidden = on;
        if ($("#anchor-wrap")) $("#anchor-wrap").hidden = on;
        if (f.anchor) f.anchor.disabled = on;
        $("#trial-fields").hidden = !on;
        $("#trial-mode-wrap").hidden = !paid;
        $("#trial-free-hint").hidden = paid;
        f.trial_amount.disabled = !on;
        f.trial_mode.disabled = !paid;
        f.trial_every.disabled = !on;
        f.trial_unit.disabled = !on;
        f.trial_end.disabled = !on;
        f.trial_end.required = on;
        if (on && f.since.value) {
          const minEnd = addPeriod(f.since.value, 1, "day");
          f.trial_end.min = f.id.value && minEnd < today ? today : minEnd;
        } else {
          f.trial_end.removeAttribute("min");
        }
        refreshTrialEndError();
      }
      if (preview && scheduleFields.includes(e?.target.name)) updatePreview();
    }
    edit.addEventListener("input", fields);
    edit.addEventListener("change", fields);
    fields();
  }
  const periodForm = $("#period-form");
  if (periodForm) {
    const pf = periodForm.elements;
    const refreshPeriodFromError = watchDateError(periodForm, pf.period_from, $("#period-from-error"));
    const refreshPeriodUntilError = watchDateError(periodForm, pf.period_until, $("#period-until-error"));
    function syncPeriod(e) {
      const target = e?.target;
      if (target === pf.period_until) pf.period_every.value = "";
      if (target === pf.period_every || target === pf.period_unit || target === pf.period_from) {
        const n = Number(pf.period_every.value);
        if (Number.isInteger(n) && n >= 1 && n <= 365 && pf.period_from.value) {
          pf.period_until.value = addPeriod(pf.period_from.value, n, pf.period_unit.value);
        }
      }
      const paid = parseAmount(pf.period_amount.value) > 0;
      $("#period-mode-wrap").hidden = !paid;
      $("#period-free-hint").hidden = paid;
      pf.period_mode.disabled = !paid;
      if (pf.period_from.value) {
        pf.period_until.min = addPeriod(pf.period_from.value, 1, "day");
      } else {
        pf.period_until.removeAttribute("min");
      }
      refreshPeriodFromError();
      refreshPeriodUntilError();
    }
    periodForm.addEventListener("input", syncPeriod);
    periodForm.addEventListener("change", syncPeriod);
    syncPeriod();
  }
  $("#display")?.addEventListener("change", (e) => {
    const form = e.currentTarget;
    document.documentElement.dataset.theme = form.elements.theme.value;
    document.documentElement.dataset.accent = form.elements.accent.value;
    form.requestSubmit();
  });
  if ($("#feed")) $("#feed").value = new URL($("#feed").value, location.origin).href;
  document.querySelectorAll("input[required]").forEach((input) =>
    input.addEventListener("invalid", () => {
      const details = input.closest("details");
      if (details) details.open = true;
    }),
  );
}
const filter = $("#filter");
if (filter) {
  const toggle = $("#filters");
  const show = (on) => {
    toggle.setAttribute("aria-expanded", on);
    $("#selectors").classList.toggle("show", on);
  };
  show([...filter.querySelectorAll("select")].some((s) => s.selectedIndex > 0));
  toggle.addEventListener("click", () => show(toggle.getAttribute("aria-expanded") !== "true"));
  let timer, controller;
  filter.addEventListener("input", () => {
    clearTimeout(timer);
    controller?.abort();
    timer = setTimeout(async () => {
      controller = new AbortController();
      const url = new URL(filter.action);
      url.search = new URLSearchParams(new FormData(filter));
      try {
        const res = await fetch(url, { signal: controller.signal });
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        if (!doc.querySelector("#results")) return location.assign(url);
        $("#results").replaceWith(doc.querySelector("#results"));
        history.replaceState(null, "", url);
      } catch (e) {
        if (e.name !== "AbortError") location.assign(url);
      }
    }, 180);
  });
}
