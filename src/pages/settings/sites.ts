import type { KV } from "../../core/platform.ts";
import { loadSettings, sameSite, siteFromInput } from "../../core/settings.ts";
import type { Change } from "../changer.ts";
import { errorText, h } from "../dom.ts";

/**
 * Fills `card` with the ignore-list (`disabledSites`): each site with Remove, and a box to add
 * one. Typed input is normalised to a site (`https://www.x.com/path` is `x.com`); input that isn't
 * a site, or a site already listed, is refused with the reason beside the box. `current`, the
 * site the page was opened for, is highlighted if it's listed. Every change re-renders from what
 * is stored, so the list shows what the background will read.
 */
export async function mountSites(
  card: HTMLElement,
  kv: KV,
  change: Change,
  current?: string,
): Promise<void> {
  const { disabledSites } = await loadSettings(kv);
  const rerender = () =>
    mountSites(card, kv, change, current).catch((e) => {
      error.textContent = `Couldn't show the list: ${errorText(e)}. Reload this page.`;
    });

  const items = disabledSites.map((site) => {
    const remove = h(
      "button",
      { type: "button", class: "link", "aria-label": `Remove ${site}` },
      "Remove",
    );
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      await change((s) => {
        s.disabledSites = s.disabledSites.filter((d) => !sameSite(d, site));
      });
      await rerender();
    });
    const here = current !== undefined && current !== "" && sameSite(site, current);
    return h(
      "li",
      here ? { class: "entry current", "aria-current": "true" } : { class: "entry" },
      h("span", { class: "name" }, site),
      remove,
    );
  });

  const input = h("input", {
    type: "text",
    placeholder: "example.com",
    "aria-label": "Site to ignore",
    "aria-describedby": "add-site-error",
    autocomplete: "off",
    spellcheck: "false",
  });
  const error = h("p", { class: "error", id: "add-site-error", role: "alert" });
  const refuse = (why: string) => {
    error.textContent = why;
    input.setAttribute("aria-invalid", "true");
    input.focus();
  };
  input.addEventListener("input", () => {
    error.textContent = "";
    input.removeAttribute("aria-invalid");
  });
  const form = h("form", {}, input, h("button", { type: "submit" }, "Add"));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const site = siteFromInput(input.value);
    if (!site) return refuse(`"${input.value.trim()}" isn't a site. Type a name like example.com.`);
    if (disabledSites.some((d) => sameSite(d, site))) return refuse(`${site} is already ignored.`);
    await change((s) => {
      if (!s.disabledSites.some((d) => sameSite(d, site))) s.disabledSites.push(site);
    });
    await rerender();
  });

  card.replaceChildren(
    h(
      "p",
      { class: "intro" },
      "Bouncer leaves banners alone on these sites. In the popup, click the site's name to add or remove it here.",
    ),
    items.length === 0
      ? h("p", { class: "empty" }, "No ignored sites.")
      : h("ul", { class: "list" }, ...items),
    h("div", { class: "add" }, form, error),
  );
}
