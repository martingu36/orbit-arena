import "./styles/tailwind.generated.css";
import "./styles/hud.css";
import { MatchPhase } from "shared";
import { el } from "./ui/dom";
import { createEntryView } from "./ui/entry";
import { createHudView } from "./ui/hud";
import { createResultsView } from "./ui/results";
import { session } from "./ui/session";
import { installRoomBridge } from "./scene";

const mount = document.querySelector<HTMLDivElement>("#ui-root");
if (!mount) {
  throw new Error("Orbit Arena UI root (#ui-root) is missing from index.html.");
}

const root = el("div", "");
root.id = "orbit-ui";

const hud = createHudView();
const entry = createEntryView((options) => {
  void session.join(options);
});
const results = createResultsView({
  onRematch: () => session.requestRematch(),
  onExit: () => {
    void session.leave();
  },
});

root.append(hud.element, results.element, entry.element);
mount.append(root);

// Mounts the PixiJS arena/scene into #app whenever a room is published and
// tears it down when the room is released. Decoupled from the HUD via the
// `orbit:room` window event so the UI and scene layers stay independent.
installRoomBridge();

session.subscribe((snapshot) => {
  if (snapshot.status === "connecting") {
    entry.element.classList.remove("hidden");
    entry.setBusy(true);
    entry.setError(null);
    hud.setVisible(false);
    results.update(snapshot);
    return;
  }

  if (snapshot.status === "connected") {
    entry.setBusy(false);
    entry.element.classList.add("hidden");

    const showingResults = snapshot.state?.phase === MatchPhase.Results;
    hud.setVisible(!showingResults);
    hud.update(snapshot);
    results.update(snapshot);
    return;
  }

  entry.setBusy(false);
  entry.element.classList.remove("hidden");
  entry.setError(snapshot.status === "error" ? snapshot.error : null);
  hud.setVisible(false);
  results.update(snapshot);
  if (snapshot.status === "idle") {
    requestAnimationFrame(() => {
      entry.focus();
    });
  }
});

requestAnimationFrame(() => {
  entry.focus();
});
