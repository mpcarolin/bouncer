// The extension's own pages (Task 21) in the built extension: the settings page shows a real
// visit's log entry and the provider's model status, onboarding shows the model ready, and the
// popup shows a tab's decision. Playwright can't open a toolbar popup, so the popup is opened in
// a tab of its own, with `?tab=` naming the tab it reports on.
import type { Settings } from "../src/core/settings.ts";
import { expect, siteOf, test } from "./fixtures.ts";

test("the settings page shows the visit's decision and the model's status", async ({
  context,
  page,
  pageUrl,
  decided,
  extensionId,
}) => {
  const site = siteOf("pages-smoke");
  await page.goto(pageUrl("custom-reject", "pages-smoke"));
  await decided(site);

  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${extensionId}/settings.html?site=${site}`);
  const line = settings.locator("table.activity tr");
  await expect(line).toHaveCount(1);
  await expect(line.locator("td").first()).toHaveText(site);
  await expect(line.locator(".result")).toHaveText("Refused ✓");

  const row = settings.locator("table.log tbody tr");
  await expect(row).toBeHidden();
  await settings.getByRole("button", { name: "Show details" }).click();
  await expect(row).toHaveCount(1);
  await expect(row).toBeVisible();
  await expect(row.locator("td").first()).toHaveText(site);
  await expect(row).toContainText("Reject all");
  await expect(row.locator("td").last()).toHaveText("dismissed");
  await expect(settings.locator(".model")).toContainText(
    "Ready. Chrome's on-device model is installed.",
  );
  await expect(settings.locator(".model")).toContainText("State: available.");
});

test("the settings page's ignore-list and On | Off write the settings the background reads", async ({
  context,
  extensionId,
  stored,
}) => {
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${extensionId}/settings.html`);
  await settings
    .getByRole("textbox", { name: "Site to ignore" })
    .fill("https://www.mybank.example/login");
  await settings.getByRole("button", { name: "Add" }).click();
  await expect(settings.locator(".sites li .name")).toHaveText(["mybank.example"]);
  await expect
    .poll(async () => ((await stored("settings")) as Settings).disabledSites)
    .toEqual(["mybank.example"]);

  await settings.getByRole("textbox", { name: "Site to ignore" }).fill("mybank.example");
  await settings.getByRole("button", { name: "Add" }).click();
  await expect(settings.getByRole("alert")).toHaveText("mybank.example is already ignored.");

  await settings.getByRole("button", { name: "Remove mybank.example" }).click();
  await expect(settings.locator(".sites li")).toHaveCount(0);
  await expect.poll(async () => ((await stored("settings")) as Settings).disabledSites).toEqual([]);

  const onOff = settings.getByRole("group", { name: "Bouncer" });
  await onOff.getByRole("button", { name: "Off" }).click();
  await expect(onOff.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => ((await stored("settings")) as Settings).enabled).toBe(false);
});

test("the onboarding page opens on install and shows the model ready", async ({
  context,
  extensionId,
}) => {
  const url = `chrome-extension://${extensionId}/onboarding.html`;
  await expect.poll(() => context.pages().map((p) => p.url())).toContain(url);
  const onboarding = context.pages().find((p) => p.url() === url);
  if (!onboarding) throw new Error("the onboarding tab went away");
  await expect(onboarding.locator("h1")).toHaveText("Bouncer");
  await expect(onboarding.locator(".model")).toContainText(
    "Ready. Chrome's on-device model is installed.",
  );
});

test("the popup shows the tab's decision, and its site button ignores the site", async ({
  context,
  page,
  pageUrl,
  decided,
  extensionId,
  serviceWorker,
  stored,
}) => {
  const site = siteOf("popup-smoke");
  const url = pageUrl("custom-reject", "popup-smoke");
  await page.goto(url);
  await decided(site);
  const tabId = await serviceWorker.evaluate(
    async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id,
    url,
  );
  if (tabId === undefined) throw new Error("no tab shows the page");
  await expect
    .poll(() =>
      serviceWorker.evaluate(
        async (k) => ((await chrome.storage.session.get(k))[k] as { state?: string })?.state,
        `page:${tabId}`,
      ),
    )
    .toBe("handled");

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator(".line .result")).toHaveText("Refused ✓");
  await expect(popup.locator(".line")).toContainText(['Clicked"Reject all"']);
  const button = popup.locator("button.site");
  await expect(button).toHaveText(`✓ ${site}`);
  await button.click();
  await expect(button).toHaveText(`✕ ${site}`);
  await expect(popup.getByText("Reload the page to apply")).toBeVisible();
  await expect
    .poll(async () => ((await stored("settings")) as Settings).disabledSites)
    .toEqual([site]);
});
