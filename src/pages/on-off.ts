import type { Change } from "./changer.ts";
import { h } from "./dom.ts";

export type OnOff = HTMLElement & {
  /** Shows a value read from elsewhere, without calling `onPick`. */
  set(on: boolean): void;
};

/**
 * The On | Off segmented control: a labelled group of two toggle buttons, the chosen one pressed
 * (`aria-pressed`). A click on the unpressed one shows the pick at once and tells `onPick`.
 */
export function onOff(label: string, on: boolean, onPick: (on: boolean) => void): OnOff {
  const onButton = h("button", { type: "button" }, "On");
  const offButton = h("button", { type: "button" }, "Off");
  const set = (value: boolean) => {
    onButton.setAttribute("aria-pressed", String(value));
    offButton.setAttribute("aria-pressed", String(!value));
  };
  const group = Object.assign(
    h("div", { class: "seg", role: "group", "aria-label": label }, onButton, offButton),
    { set },
  );
  set(on);
  const pick = (value: boolean) => {
    if (onButton.getAttribute("aria-pressed") === String(value)) return;
    set(value);
    onPick(value);
  };
  onButton.addEventListener("click", () => pick(true));
  offButton.addEventListener("click", () => pick(false));
  return group;
}

/**
 * The control for `settings.enabled`, Bouncer's global switch. `then` runs once the change is
 * saved (or has failed and the changer's `onError` has heard why): a page re-renders from it.
 */
export function enabledControl(enabled: boolean, change: Change, then?: () => void): OnOff {
  return onOff("Bouncer", enabled, (on) => {
    void change((s) => {
      s.enabled = on;
    }).then(then);
  });
}
