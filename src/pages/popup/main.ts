import { chromePage } from "../../platform/chrome/page.ts";
import { renderPopup } from "./render.ts";

const root = document.getElementById("app");
if (!root) throw new Error("popup has no #app");
// `?tab=<id>` reports on that tab instead of the active one: for the e2e tests, which open this
// page in a tab of its own. Nothing in the product passes it.
const tab = new URLSearchParams(location.search).get("tab");
await renderPopup(root, chromePage(), {
  tabId: tab && /^\d+$/.test(tab) ? Number(tab) : undefined,
});
