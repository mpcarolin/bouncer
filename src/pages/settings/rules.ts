import type { LearnedRule, LearnedRules, LearnedStage } from "../../core/learned.ts";
import { errorText, h } from "../dom.ts";

/** What a stage does: the toggles it sets, then the control it clicks. */
function describeStage(stage: LearnedStage): string {
  const n = stage.toggles?.length ?? 0;
  const toggles = n ? `${n} ${n === 1 ? "toggle" : "toggles"}, ` : "";
  return `${toggles}click "${stage.target.text}"`;
}

const summary = (r: LearnedRule): string =>
  [r.stage1, r.stage2]
    .filter((s): s is LearnedStage => s !== undefined)
    .map(describeStage)
    .join(", ");

/**
 * Fills `card` with the learned rules, each with Forget. Forgetting removes only that site's
 * rule: the index is the background's to write.
 */
export async function mountRules(card: HTMLElement, rules: LearnedRules): Promise<void> {
  const rows = await rules.list();
  const status = h("p", { class: "failed", role: "status" });
  const items = rows.map((r) => {
    const forget = h(
      "button",
      { type: "button", class: "link", "aria-label": `Forget the rule for ${r.site}` },
      "Forget",
    );
    forget.addEventListener("click", async () => {
      forget.disabled = true;
      try {
        await rules.removeRuleOnly(r.site);
        await mountRules(card, rules);
      } catch (e) {
        forget.disabled = false;
        status.textContent = `Couldn't forget the rule for ${r.site}: ${errorText(e)}`;
      }
    });
    return h(
      "li",
      { class: "entry", title: `Learned ${new Date(r.createdAt).toLocaleDateString()}` },
      h(
        "span",
        {},
        h("span", { class: "name" }, r.site),
        h("span", { class: "what" }, ` · ${summary(r)}`),
      ),
      forget,
    );
  });
  card.replaceChildren(
    h(
      "p",
      { class: "intro" },
      "When the model refuses a banner, Bouncer saves the clicks as a rule so next time is instant. They're kept on this device.",
    ),
    items.length === 0
      ? h("p", { class: "empty" }, "No learned rules yet.")
      : h("ul", { class: "list rules" }, ...items),
    status,
  );
}
