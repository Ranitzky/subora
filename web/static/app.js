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
  const edit = $("#edit");
  if (edit) {
    const f = edit.elements;
    const parseAmount = (v) => {
      const s = v.trim().replace(",", ".");
      return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(parseFloat(s) * 100) : 0;
    };
    const addPeriod = (iso, count, unit) => {
      const [y, m, d] = iso.split("-").map(Number);
      if (!y || !m || !d || count < 1) return "";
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
    const cycleUnit = () => (f.cycle.value === "custom" ? f.unit.value : f.cycle.value.split("-")[1]);
    let customTrialUnit = !!f.trial_end?.value;
    function syncTrialEnd() {
      if (!f.trial_every || !f.trial_end) return;
      const n = Number(f.trial_every.value);
      if (Number.isInteger(n) && n >= 1 && n <= 365 && f.anchor.value) {
        f.trial_end.value = addPeriod(f.anchor.value, n, f.trial_unit.value);
      }
    }
    function fields(e) {
      $("#custom").hidden = f.cycle.value !== "custom";
      if (!f.trial) return;
      const target = e?.target;
      if (target === f.trial_unit) customTrialUnit = true;
      if ((target === f.cycle || target === f.unit) && !customTrialUnit && f.trial_unit) {
        f.trial_unit.value = cycleUnit();
      }
      if (target === f.trial_end && f.trial_every) {
        f.trial_every.value = "";
      }
      if (
        target === f.trial_every ||
        target === f.trial_unit ||
        target === f.anchor ||
        target === f.cycle ||
        target === f.unit
      ) {
        syncTrialEnd();
      }
      const on = f.trial.checked;
      const paid = on && parseAmount(f.trial_amount.value) > 0;
      const free = on && !paid;
      $("#price-label").hidden = on;
      $("#regular-price-label").hidden = !on;
      if ($("#effective-wrap")) $("#effective-wrap").hidden = on;
      $("#due-label").hidden = free;
      $("#trial-label").hidden = !free;
      $("#trial-fields").hidden = !on;
      $("#trial-mode-wrap").hidden = !paid;
      $("#trial-free-hint").hidden = paid;
      $("#trial-paid").hidden = !paid;
      f.trial_amount.disabled = !on;
      f.trial_mode.disabled = !paid;
      f.trial_every.disabled = !paid;
      f.trial_unit.disabled = !paid;
      f.trial_end.disabled = !paid;
      f.trial_end.required = paid;
      if (paid) {
        if (f.trial_mode.value === "once" && f.id.value && f.since?.value) {
          f.trial_end.min = addPeriod(f.since.value, 1, "day");
        } else if (!f.id.value && !f.since?.value && f.anchor.value) {
          f.trial_end.min = addPeriod(f.anchor.value, 1, "day");
        } else {
          f.trial_end.min = f.anchor.value;
        }
      } else {
        f.trial_end.removeAttribute("min");
      }
    }
    edit.addEventListener("input", fields);
    edit.addEventListener("change", fields);
    fields();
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
