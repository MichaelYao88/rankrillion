// "Clear stats" footer control. Removes every saved Rankrillion run/stat from
// localStorage, then reloads. The sound preference key ("rankrillion.muted") does
// NOT start with "rankrillion:" so it survives a clear.
const STATS_PREFIX = "rankrillion:";

function clearStats() {
  const doomed = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(STATS_PREFIX)) doomed.push(key);
  }
  for (const key of doomed) localStorage.removeItem(key);
}

function mountClearStats() {
  const footer = document.querySelector(".site-footer");
  const line = footer && footer.querySelector("p:last-of-type");
  if (!line) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "clear-stats";
  button.textContent = "Clear stats";
  button.title = "Clear all saved runs and stats on this device";
  button.addEventListener("click", () => {
    if (window.confirm("Clear all saved Rankrillion runs and stats on this device?")) {
      clearStats();
      window.location.reload();
    }
  });

  line.append(" · ");
  line.append(button);
}

mountClearStats();
