import type { KV } from "../core/platform.ts";
import { loadSettings, type Settings, saveSettings } from "../core/settings.ts";

/**
 * Applies one change to the stored settings. Resolves once it is saved, or once it has failed and
 * `onError` has heard why: it never rejects.
 */
export type Change = (change: (s: Settings) => void) => Promise<void>;

/**
 * Applies changes to the stored settings: load, change one field, save. Changes are queued, so
 * quick clicks can't overwrite each other, and each starts from what is stored now, so two pages
 * writing at once (the settings page and the popup) can't clobber each other's fields. The
 * background only reads the settings.
 */
export function changer(kv: KV, onError: (e: unknown) => void): Change {
  let queue: Promise<void> = Promise.resolve();
  return (change) => {
    queue = queue
      .then(async () => {
        const s = await loadSettings(kv);
        change(s);
        await saveSettings(kv, s);
      })
      .catch(onError);
    return queue;
  };
}
