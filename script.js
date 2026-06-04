document.addEventListener("DOMContentLoaded", () => {
  window.requestAnimationFrame(() => {
    initCaseFileAccordions();
  });
});

function initCaseFileAccordions() {
  const files = Array.from(document.querySelectorAll("[data-case-file]"));

  if (files.length === 0) {
    return;
  }

  const setExpanded = (file, expanded) => {
    const toggle = file.querySelector("[data-case-toggle]");
    const panel = file.querySelector("[data-case-panel]");

    if (!toggle || !panel) {
      return;
    }

    file.classList.toggle("is-open", expanded);
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.textContent = expanded ? "Close" : "Read More";
    panel.hidden = !expanded;
  };

  files.forEach((file) => {
    const toggle = file.querySelector("[data-case-toggle]");

    if (!toggle) {
      return;
    }

    setExpanded(file, false);

    toggle.addEventListener("click", () => {
      const shouldOpen = toggle.getAttribute("aria-expanded") !== "true";
      setExpanded(file, shouldOpen);
    });
  });
}
