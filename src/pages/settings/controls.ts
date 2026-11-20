import type { KV } from "../../core/platform.ts";
import { loadSettings, type Settings } from "../../core/settings.ts";
import type { Change } from "../changer.ts";
import { h } from "../dom.ts";
import { enabledControl } from "../on-off.ts";

/** Fills `box` with the global On | Off. */
export async function mountEnabled(box: HTMLElement, kv: KV, change: Change): Promise<void> {
  const settings = await loadSettings(kv);
  box.replaceChildren(enabledControl(settings.enabled, change));
}

let rows = 0;

/** A row of the card: a title, a one-line explanation, and a `<select>` on the right. */
function selectRow<T extends string>(
  title: string,
  explanation: string,
  options: readonly (readonly [T, string])[],
  current: T,
  onPick: (value: T) => void,
): HTMLElement {
  const id = `row-${++rows}`;
  const select = h("select", { "aria-labelledby": `${id}-t`, "aria-describedby": `${id}-d` });
  for (const [value, text] of options) {
    const option = h("option", { value }, text);
    option.selected = value === current;
    select.append(option);
  }
  select.addEventListener("change", () => onPick(select.value as T));
  return h(
    "div",
    { class: "item" },
    h("div", { class: "t", id: `${id}-t` }, title),
    h("div", { class: "d", id: `${id}-d` }, explanation),
    h("div", { class: "ctl" }, select),
  );
}

/** Fills `card` with what Bouncer does when a banner can't simply be refused. */
export async function mountBehaviour(card: HTMLElement, kv: KV, change: Change): Promise<void> {
  const settings = await loadSettings(kv);
  const set = (apply: (s: Settings) => void) => void change(apply);
  card.replaceChildren(
    selectRow(
      'Offers only "Close"',
      "Some banners have no reject button, only an ×.",
      [
        ["click", "Click Close"],
        ["leave", "Leave it"],
      ],
      settings.closeAction,
      (value) =>
        set((s) => {
          s.closeAction = value;
        }),
    ),
    selectRow(
      "Offers no way to refuse",
      '"Agree" clicks the banner\'s OK or Agree button, which accepts its cookies.',
      [
        ["leave", "Leave it"],
        ["agree", "Agree to dismiss"],
      ],
      settings.agreeToDismiss ? "agree" : "leave",
      (value) =>
        set((s) => {
          s.agreeToDismiss = value === "agree";
        }),
    ),
    selectRow(
      "Can't be dismissed",
      "Bouncer hid or clicked something, but couldn't confirm the banner went away.",
      [
        ["restore", "Put it back"],
        ["keep_hidden", "Keep it hidden"],
      ],
      settings.onFailed,
      (value) =>
        set((s) => {
          s.onFailed = value;
        }),
    ),
  );
}

/** Fills `box` with the switch that keeps the on-device model loaded. */
export async function mountKeepWarm(box: HTMLElement, kv: KV, change: Change): Promise<void> {
  const settings = await loadSettings(kv);
  const input = h("input", {
    type: "checkbox",
    role: "switch",
    class: "switch",
    "aria-labelledby": "keep-warm-t",
    "aria-describedby": "keep-warm-d",
  });
  input.checked = settings.keepModelWarm;
  input.addEventListener("change", () => {
    const on = input.checked;
    void change((s) => {
      s.keepModelWarm = on;
    });
  });
  box.replaceChildren(
    h("div", { class: "t", id: "keep-warm-t" }, "Keep it loaded"),
    h(
      "div",
      { class: "d", id: "keep-warm-d" },
      "Skips the ~10 s load before the first AI decision. The model stays in memory while Chrome is open.",
    ),
    h("div", { class: "ctl" }, input),
  );
}
