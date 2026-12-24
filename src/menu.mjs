// Right-side hamburger menu (archive/history, how to play, about).
const toggle = document.getElementById("menuToggle");
const panel = document.getElementById("siteMenu");
const scrim = document.getElementById("menuScrim");

if (toggle && panel && scrim) {
  const setOpen = open => {
    panel.hidden = !open;
    scrim.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    toggle.classList.toggle("is-open", open);
    document.body.classList.toggle("menu-open", open);
    if (open) panel.querySelector("a")?.focus();
  };
  toggle.addEventListener("click", () => setOpen(panel.hidden));
  scrim.addEventListener("click", () => setOpen(false));
  panel.querySelectorAll("a").forEach(a => a.addEventListener("click", () => setOpen(false)));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !panel.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
}
