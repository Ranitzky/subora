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
    function fields() {
      $("#custom").hidden = f.cycle.value !== "custom";
      $("#due-label").hidden = !!f.trial?.checked;
      $("#trial-label").hidden = !f.trial?.checked;
    }
    edit.addEventListener("input", fields);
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
