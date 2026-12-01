import { expect, type Page } from "@playwright/test";

export interface Write {
  method: string;
  path: string;
  body: unknown;
}

/**
 * Records each Rule write the page sends from now on (and each preview),
 * with its body: the mock answers in a service worker, where Playwright
 * doesn't see request bodies. Call it before the first `goto`.
 */
export async function recordRuleWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const writes: Write[] = [];
    Object.assign(globalThis, { ruleWrites: writes });
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (input instanceof Request && input.method !== "GET") {
        const path = new URL(input.url).pathname;
        if (/\/(rules(\/[^/]+)?|rule-previews)$/.test(path)) {
          const text = await input.clone().text();
          writes.push({
            method: input.method,
            path,
            body: text === "" ? undefined : (JSON.parse(text) as unknown),
          });
        }
      }
      return original(input, init);
    };
  });
}

/** Every Rule write the page has sent with `method`, previews left out. */
export const writesOf = async (page: Page, method: string): Promise<Write[]> =>
  (await page.evaluate(() => (globalThis as unknown as { ruleWrites: Write[] }).ruleWrites)).filter(
    (write) => write.method === method && !write.path.endsWith("/rule-previews"),
  );

/** The last Rule write the page sent with `method`, once there is one. */
export async function lastWrite(page: Page, method: string): Promise<Write> {
  let found: Write | undefined;
  await expect
    .poll(async () => {
      found = (await writesOf(page, method)).at(-1);
      return found;
    })
    .toBeDefined();
  if (found === undefined) {
    throw new Error(`No ${method}`);
  }
  return found;
}

/** How many Rule writes the page has sent, previews left out. */
export const writeCount = async (page: Page): Promise<number> =>
  (await page.evaluate(() => (globalThis as unknown as { ruleWrites: Write[] }).ruleWrites)).filter(
    (write) => !write.path.endsWith("/rule-previews"),
  ).length;
