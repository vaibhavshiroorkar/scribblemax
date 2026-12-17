// Phone tests, run once on WebKit (iPhone) and once on Chromium (Android).
// Each test drives two players in separate browser contexts, the same as two
// phones in the same room.
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

interface Player {
  context: BrowserContext;
  page: Page;
}

type ContextOptions = NonNullable<Parameters<Browser["newContext"]>[0]>;

/**
 * Options for another phone of the project's model. Contexts made with
 * browser.newContext do not inherit the config's `use`, so pass it along.
 */
function phone(info: TestInfo): ContextOptions {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = info.project.use;
  return { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL };
}

/** A second phone of the same model as the test's project. */
async function newPhone(browser: Browser, options: ContextOptions) {
  const context = await browser.newContext(options);
  return { context, page: await context.newPage() };
}

async function hostAndGuest(browser: Browser, options: ContextOptions) {
  const host: Player = await newPhone(browser, options);
  const guest: Player = await newPhone(browser, options);
  await host.page.goto("/");
  await host.page.getByLabel("Your name").fill("Ana");
  await host.page.getByRole("button", { name: "Create a room" }).click();
  await expect(host.page.getByText("Invite friends")).toBeVisible();
  await guest.page.goto(host.page.url());
  await guest.page.getByLabel("Your name").fill("Ben");
  await guest.page.getByRole("button", { name: "Join game" }).click();
  await expect(host.page.getByText("Ben joined.")).toBeVisible();
  return { host, guest };
}

/** Start the game and have the host pick the first word; returns the word. */
async function startTurn(host: Page, guest: Page): Promise<string> {
  await host.getByRole("button", { name: "Start game" }).click();
  const first = host.locator(".choice").first();
  const wordEl = first.locator(".choice-text");
  const word =
    (await wordEl.count()) > 0
      ? (await wordEl.innerText()).trim()
      : ((await first.getAttribute("data-word")) ?? (await first.innerText())).trim();
  await first.click();
  await expect(guest.getByText("Guess this")).toBeVisible();
  return word;
}

/** No page scroll, and the given elements fully inside the visible screen. */
async function fitsOnScreen(page: Page, selectors: string[]) {
  return page.evaluate((sels) => {
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const doc = document.documentElement;
    const problems: string[] = [];
    if (doc.scrollHeight > vh + 1) problems.push(`page scrolls: ${doc.scrollHeight} > ${vh}`);
    if (doc.scrollWidth > vw + 1)
      problems.push(`page scrolls sideways: ${doc.scrollWidth} > ${vw}`);
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) {
        problems.push(`${sel} missing`);
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > vh + 1 || r.right > vw + 1) {
        problems.push(`${sel} off screen (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);
      }
    }
    return problems;
  }, selectors);
}

test("a full turn fits on the phone screen and scores a guess", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  const word = await startTurn(host.page, guest.page);

  expect(
    await fitsOnScreen(host.page, [".canvas-viewport", ".toolbar", ".chat-form input"]),
  ).toEqual([]);
  // No (you) tag: your own chip is marked by its color instead.
  await expect(host.page.locator(".player.me")).not.toContainText("(you)");
  expect(await fitsOnScreen(guest.page, [".canvas-viewport", ".chat-form input"])).toEqual([]);

  // The drawer draws; the stroke shows up on the guesser's board.
  const board = host.page.locator(".canvas-viewport");
  const box = (await board.boundingBox())!;
  await host.page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await host.page.mouse.down();
  await host.page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 12 });
  await host.page.mouse.up();
  await expect.poll(() => inkOn(guest.page)).toBeGreaterThan(100);

  // Keyboard open: the visible screen shrinks; board and guess box stay in view.
  const size = guest.page.viewportSize()!;
  const shrunk = Math.round(size.height * 0.58);
  await guest.page.setViewportSize({ width: size.width, height: shrunk });
  // The browser fires its resize event a moment after the viewport changes
  // (later on Chromium than on WebKit); measure once the layout has followed.
  await expect
    .poll(() =>
      guest.page.evaluate(() => document.documentElement.style.getPropertyValue("--app-h")),
    )
    .toBe(`${shrunk}px`);
  await guest.page.locator(".chat-form input").focus();
  await expect(guest.page.locator("html")).toHaveAttribute("data-kb", "open");
  expect(await fitsOnScreen(guest.page, [".canvas-viewport", ".chat-form input"])).toEqual([]);

  const input = guest.page.locator(".chat-form input");
  await input.fill(word.toUpperCase());
  await input.press("Enter");
  await expect(host.page.getByText("Ben guessed the word!")).toBeVisible();

  await host.context.close();
  await guest.context.close();
});

test("the name box does not make iOS zoom in", async ({ page }) => {
  await page.goto("/");
  const fontSize = await page
    .getByLabel("Your name")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16);
});

test("guess box: no autocorrect, no autocapitalize, 16px or larger", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  const input = guest.page.locator(".chat-form input");
  await expect(input).toHaveAttribute("autocorrect", "off");
  await expect(input).toHaveAttribute("autocapitalize", "off");
  await expect(input).toHaveAttribute("spellcheck", "false");
  const fontSize = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16);
  await host.context.close();
  await guest.context.close();
});

// iOS often discards a tab in the background and reloads it when the player
// returns. The browser keeps the seat token, so the player must get the same
// seat back. (Playwright's offline mode cannot test this: it leaves an open
// WebSocket untouched.)
test("a phone that reloads mid-game comes back as the same player", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);
  await host.page.locator(".player").first().waitFor();

  await guest.page.reload();
  // A quick reload says nothing in chat; the seat is simply still Ben's.
  await expect(guest.page.locator(".player.me")).toContainText("Ben");
  await expect(host.page.locator(".player")).toHaveCount(2);
  await expect(guest.page.getByText("Guess this")).toBeVisible();

  await host.context.close();
  await guest.context.close();
});

test("the server answers heartbeats", async ({ page }) => {
  await page.goto("/");
  const code = await page.evaluate(async () => {
    const res = await fetch("/api/rooms", { method: "POST" });
    return ((await res.json()) as { code: string }).code;
  });
  const reply = await page.evaluate(
    (c) =>
      new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(`${location.origin.replace("http", "ws")}/api/rooms/${c}/ws`);
        ws.onopen = () => ws.send("ping");
        ws.onmessage = (e) => {
          resolve(String(e.data));
          ws.close();
        };
        ws.onerror = () => reject(new Error("socket error"));
        setTimeout(() => reject(new Error("no reply")), 5_000);
      }),
    code,
  );
  expect(reply).toBe("pong");
});

test("the app can be added to the home screen", async ({ page, request }) => {
  await page.goto("/");
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(manifestHref!)).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.some((i: { sizes: string }) => i.sizes === "512x512")).toBe(true);
  for (const icon of ["/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"]) {
    const res = await request.get(icon);
    expect(res.status(), icon).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
  }
});

/** Skip the join card, as a tab that already entered this room would. */
async function asReturningPlayer(context: BrowserContext, code: string, name: string) {
  await context.addInitScript(
    ([c, n]) => {
      localStorage.setItem(`smx.entered.${c}`, "1");
      localStorage.setItem(
        "smx.profile",
        JSON.stringify({ name: n, avatar: { color: 2, eyes: 1, mouth: 0, extra: 0 } }),
      );
    },
    [code, name],
  );
}

test("Leave lobby frees the seat and goes home", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await guest.page.getByRole("button", { name: "Leave lobby" }).click();
  await expect(guest.page.getByRole("button", { name: "Create a room" })).toBeVisible();
  await expect(host.page.getByText("Ben left.")).toBeVisible();
  await expect(host.page.locator(".player")).toHaveCount(1);
  await host.context.close();
  await guest.context.close();
});

test("a room that no longer exists says so instead of reconnecting forever", async ({
  browser,
}, info) => {
  const { context, page } = await newPhone(browser, phone(info));
  await asReturningPlayer(context, "ZZZZZZ", "Late");
  await page.goto("/r/ZZZZZZ");
  await expect(page.getByText("This room has closed or expired.")).toBeVisible({ timeout: 15_000 });
  await context.close();
});

test("a full room says so instead of hanging on Joining", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await host.page.getByLabel("Max players").selectOption("2");
  const code = host.page.url().split("/r/")[1]!;
  const third = await newPhone(browser, phone(info));
  await asReturningPlayer(third.context, code, "Cy");
  await third.page.goto(`/r/${code}`);
  await expect(third.page.getByText("This room is full.")).toBeVisible();
  await Promise.all([host.context.close(), guest.context.close(), third.context.close()]);
});

/** Dark pixels on the page's board, to tell a drawing from a blank one. */
function inkOn(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector("canvas")!;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let inked = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) inked++;
    return inked;
  });
}

test("clear takes a second tap, and undo brings the drawing back", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);
  const box = (await host.page.locator(".canvas-viewport").boundingBox())!;
  await host.page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await host.page.mouse.down();
  await host.page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 12 });
  await host.page.mouse.up();
  await expect.poll(() => inkOn(guest.page)).toBeGreaterThan(100);

  // On a phone, clear lives in the "more" menu so the toolbar fits.
  await host.page.getByRole("button", { name: "More tools" }).click();
  const clear = host.page.getByRole("button", { name: "Clear board" });
  await clear.click();
  await expect(host.page.getByRole("button", { name: "Tap again to clear" })).toBeVisible();
  await expect(clear).toBeVisible({ timeout: 5_000 }); // disarms by itself
  await clear.click();
  await host.page.getByRole("button", { name: "Tap again to clear" }).click();
  await expect.poll(() => inkOn(guest.page)).toBe(0);

  await host.page.getByRole("button", { name: "Undo (Ctrl+Z)" }).click();
  await expect.poll(() => inkOn(guest.page)).toBeGreaterThan(100);
  await host.context.close();
  await guest.context.close();
});

test("two phones in voice chat connect and hear each other", async ({ browser }, info) => {
  test.skip(
    info.project.name.startsWith("iPhone"),
    "Playwright's WebKit has no fake microphone; voice is tested on Chromium",
  );
  const { host, guest } = await hostAndGuest(browser, {
    ...phone(info),
    permissions: ["microphone"],
  });
  await host.page.getByRole("button", { name: "Join voice chat" }).click();
  await guest.page.getByRole("button", { name: "Join voice chat" }).click();

  // Each side sees the other in voice, with a live audio link between them.
  const benOnHost = host.page.locator('.player[data-voice="on"]', { hasText: "Ben" });
  const anaOnGuest = guest.page.locator('.player[data-voice="on"]', { hasText: "Ana" });
  await expect(benOnHost).toHaveAttribute("data-voice-link", "connected", { timeout: 20_000 });
  await expect(anaOnGuest).toHaveAttribute("data-voice-link", "connected", { timeout: 20_000 });
  // The fake microphone beeps, so the other side sees Ben speaking.
  await expect(host.page.locator(".player.speaking", { hasText: "Ben" })).toBeVisible({
    timeout: 15_000,
  });

  await guest.page.getByRole("button", { name: "Mute microphone" }).click();
  await expect(host.page.locator('.player[data-voice="muted"]', { hasText: "Ben" })).toBeVisible();
  await guest.page.getByRole("button", { name: "Leave voice chat" }).click();
  await expect(host.page.locator('.player[data-voice="off"]', { hasText: "Ben" })).toBeVisible();

  await host.context.close();
  await guest.context.close();
});

test("word packs are one dropdown that summarises the choice", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  const select = host.page.locator(".pack-select");
  const summary = select.locator("summary");
  await expect(summary).toContainText("General");
  await expect(select.locator(".pack-menu")).toBeHidden();

  const before = await host.page.locator(".start-row .hint-text").innerText();
  await summary.click();
  await select.getByLabel(/Animals/).check();
  await select.getByLabel(/NSFW/).check();
  await expect(summary).toContainText("General, Animals +1 more");
  await expect(summary.locator(".badge-18")).toBeVisible();
  await expect(host.page.locator(".start-row .hint-text")).not.toHaveText(before);

  // Tapping outside closes it.
  await host.page.locator(".invite h2").click();
  await expect(select.locator(".pack-menu")).toBeHidden();
  // Everyone else sees the same summary, read-only.
  await expect(guest.page.locator(".pack-select summary")).toContainText(
    "General, Animals +1 more",
  );

  // Select all ticks every pack but leaves the 18+ one as it was.
  await summary.click();
  const box = (name: string | RegExp) => select.getByRole("checkbox", { name });
  await box("Select all").check();
  await expect(box("Food")).toBeChecked();
  await expect(box(/NSFW/)).toBeChecked();
  await box("Select all").uncheck();
  await expect(box("Animals")).not.toBeChecked();
  await expect(box(/NSFW/)).toBeChecked();

  await host.context.close();
  await guest.context.close();
});

// Phones often "refresh" by opening the invite link again, which is a new
// tab. The host must come back as the host, not as a stranger.
test("the host reopening the link in a new tab is still the host", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  const url = host.page.url();
  const again = await host.context.newPage();
  await again.goto(url);
  await expect(again.getByRole("button", { name: "Start game" })).toBeVisible();
  await expect(again.locator(".player.me")).toContainText("Ana");
  await expect(guest.page.locator(".player")).toHaveCount(2); // no "Ana 2"
  await expect(host.page.getByText("You opened this room in another tab.")).toBeVisible();
  await host.context.close();
  await guest.context.close();
});

test("difficulty is a multi-select dropdown supporting checkbox combinations", async ({
  browser,
}, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  const diffSelect = host.page.locator(".difficulty-select");
  const summary = diffSelect.locator("summary");
  await expect(summary).toContainText("Easy, Medium, Hard");

  await summary.click();
  // Uncheck Hard
  await diffSelect.getByRole("checkbox", { name: "Hard" }).uncheck();
  await expect(summary).toHaveText(/Easy,\s*Medium/);

  // Guest sees the updated difficulty selection
  await expect(guest.page.locator(".difficulty-select summary")).toHaveText(/Easy,\s*Medium/);

  await host.context.close();
  await guest.context.close();
});

test("zoom in and out are separate, and zoomed in the board scrolls", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);
  const page = host.page;
  const viewport = page.locator(".canvas-viewport");
  const width = async () => (await page.locator(".canvas").boundingBox())!.width;
  const fit = await width();

  // On a phone, zoom lives in the "more" menu.
  await page.getByRole("button", { name: "More tools" }).click();
  await page.getByRole("button", { name: "Zoom in (+)" }).click();
  await expect(page.locator(".zoom-chip")).toContainText("150%");
  expect(await width()).toBeGreaterThan(fit * 1.4);
  const scrolls = await viewport.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(scrolls).toBe(true);

  await page.getByRole("button", { name: "Zoom out (-)" }).click();
  await page.getByRole("button", { name: "Zoom out (-)" }).click();
  await expect(page.locator(".zoom-chip")).toContainText("75%");
  expect(await width()).toBeLessThan(fit * 0.8);

  // The chip fits the board again.
  await page.locator(".zoom-chip").click();
  await expect(page.locator(".zoom-chip")).toBeHidden();
  expect(Math.abs((await width()) - fit)).toBeLessThan(2);

  await host.context.close();
  await guest.context.close();
});

test("the drawer's zoom shows to everyone, and zoomed out there is more canvas", async ({
  browser,
}, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);
  /** How many times wider than its window the canvas is drawn: 2 at 100%, 1 at 50%. */
  const ratio = (page: Page) =>
    page
      .locator(".canvas-viewport")
      .evaluate((vp) => vp.querySelector("canvas")!.clientWidth / vp.clientWidth);
  expect(await ratio(guest.page)).toBeCloseTo(2, 1);

  await host.page.getByRole("button", { name: "More tools" }).click();
  await host.page.getByRole("button", { name: "Zoom out (-)" }).click();
  await host.page.getByRole("button", { name: "Zoom out (-)" }).click();
  await expect(host.page.locator(".zoom-chip")).toContainText("50%");
  await expect.poll(() => ratio(guest.page)).toBeCloseTo(1, 1);

  // Draw in the top-left margin, outside the old board (and below the zoom chip).
  await host.page.keyboard.press("Escape");
  const box = (await host.page.locator(".canvas-viewport").boundingBox())!;
  await host.page.mouse.move(box.x + box.width * 0.08, box.y + box.height * 0.2);
  await host.page.mouse.down();
  await host.page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.22, { steps: 8 });
  await host.page.mouse.up();
  const inkInCorner = () =>
    guest.page.evaluate(() => {
      const c = document.querySelector("canvas")!;
      // The old board starts a quarter of the way in; check only before it.
      const d = c.getContext("2d")!.getImageData(0, 0, c.width / 4, c.height / 4).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) n++;
      return n;
    });
  await expect.poll(inkInCorner).toBeGreaterThan(50);

  // Zooming back in reaches the guesser too.
  await host.page.locator(".zoom-chip").click();
  await expect.poll(() => ratio(guest.page)).toBeCloseTo(2, 1);

  await host.context.close();
  await guest.context.close();
});

test("theme and sound toggles work from top bar", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);

  const soundBtn = host.page.locator(".topbar-btn").first();
  await expect(soundBtn).toHaveAttribute("title", "Mute sound");
  await soundBtn.click();
  await expect(soundBtn).toHaveAttribute("title", "Unmute sound");

  const themeBtn = host.page.locator(".topbar-btn").nth(1);
  await themeBtn.click();
  const theme = await host.page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  expect(theme).toBe("dark");

  await host.context.close();
  await guest.context.close();
});

test("custom words shows live tag preview", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  const textarea = host.page.locator(".custom-words textarea");
  await textarea.fill("rainbow, spaceship, pizza");

  const tags = host.page.locator(".custom-word-tag");
  await expect(tags).toHaveCount(3);
  await expect(tags.first()).toHaveText("rainbow");

  await host.context.close();
  await guest.context.close();
});

// Regression: on phones a two-word hint wrapped, putting the second word on
// its own line, which read like two separate answers.
test("a two-word hint stays on one line, with a gap between the words", async ({
  browser,
}, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await host.page
    .locator(".custom-words textarea")
    .fill(
      "chocolate milkshake, garden hose, rubber duck, ice cream, fire truck, " +
        "paper plane, hot dog, tree house, snow globe, magic carpet",
    );
  await host.page.getByLabel(/Use custom words only/).check();
  await startTurn(host.page, guest.page);

  for (const [page, words] of [
    [guest.page, guest.page.locator(".word .hint-word")],
    [host.page, host.page.locator(".word .spaced")],
  ] as const) {
    await expect(words.first()).toBeVisible();
    const word = page.locator(".word");
    const lineHeight = await word.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) * 1.6);
    expect((await word.boundingBox())!.height).toBeLessThan(lineHeight);
    // Fully inside the top bar, not clipped at its edges.
    const bar = (await page.locator(".topbar").boundingBox())!;
    const box = (await word.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(bar.x);
    expect(box.x + box.width).toBeLessThanOrEqual(bar.x + bar.width);
  }
  const [first, second] = await guest.page.locator(".word .hint-word").all();
  const a = (await first!.boundingBox())!;
  const b = (await second!.boundingBox())!;
  expect(Math.abs(a.y - b.y)).toBeLessThan(2); // same line
  expect(b.x - (a.x + a.width)).toBeGreaterThan(4); // a visible gap

  await host.context.close();
  await guest.context.close();
});

test("guessers can like/dislike drawing and send emoji reactions", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);

  // Reactions start folded into one button; the guesser opens them.
  const reactionBar = guest.page.locator(".reaction-bar");
  await expect(reactionBar).toBeHidden();
  await guest.page.getByRole("button", { name: "React to the drawing" }).click();
  await expect(reactionBar).toBeVisible();

  // Guesser clicks like button
  const likeBtn = reactionBar.locator(".vote-btn").first();
  await likeBtn.click();

  // Both see rating badge with 1 like
  await expect(guest.page.locator(".rating-like")).toContainText("1");
  await expect(host.page.locator(".rating-like")).toContainText("1");

  // Liking twice still counts once; a dislike moves the vote.
  await likeBtn.click();
  await expect(host.page.locator(".floating-emoji")).toHaveCount(2);
  await expect(host.page.locator(".rating-like")).toHaveText(/ 1$/);
  await reactionBar.locator(".vote-btn").nth(1).click();
  await expect(host.page.locator(".rating-dislike")).toHaveText(/ 1$/);
  await expect(host.page.locator(".rating-like")).toHaveText(/ 0$/);

  // Guesser clicks flame emoji
  const fireBtn = reactionBar.locator(".emoji-btn").filter({ hasText: "🔥" });
  await fireBtn.click();
  await expect(host.page.locator(".floating-emoji").filter({ hasText: "🔥" })).toBeVisible();

  await host.context.close();
  await guest.context.close();
});

test("drawer can undo and redo strokes", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);

  // Redo button is initially disabled
  const redoBtn = host.page.getByRole("button", { name: /Redo/i });
  await expect(redoBtn).toBeDisabled();

  // Drawer draws a stroke
  const board = host.page.locator(".canvas-viewport");
  const box = (await board.boundingBox())!;
  await host.page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await host.page.mouse.down();
  await host.page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 5 });
  await host.page.mouse.up();

  // Undo button
  const undoBtn = host.page.getByRole("button", { name: /Undo/i });
  await undoBtn.click();

  // Redo button becomes enabled
  await expect(redoBtn).toBeEnabled();

  // Click redo
  await redoBtn.click();
  await expect(redoBtn).toBeDisabled();

  await host.context.close();
  await guest.context.close();
});

test("guessers see a long stroke come back after redo", async ({ browser }, info) => {
  const { host, guest } = await hostAndGuest(browser, phone(info));
  await startTurn(host.page, guest.page);
  const box = (await host.page.locator(".canvas-viewport").boundingBox())!;
  const painted = () =>
    guest.page.locator("canvas").evaluate((el) => {
      const c = el as HTMLCanvasElement;
      const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i]! < 128) n++;
      return n;
    });

  // Over 40 batches of 50 ms, the most one message may hold.
  await host.page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.4);
  await host.page.mouse.down();
  for (let i = 1; i <= 60; i++) {
    const x = box.x + box.width * (0.2 + i * 0.008);
    await host.page.mouse.move(x, box.y + box.height * (i % 2 ? 0.4 : 0.6));
    await host.page.waitForTimeout(60);
  }
  await host.page.mouse.up();
  await expect.poll(painted).toBeGreaterThan(0);
  await host.page.waitForTimeout(300);
  const before = await painted();

  await host.page.getByRole("button", { name: /Undo/i }).click();
  await expect.poll(painted).toBe(0);
  await host.page.getByRole("button", { name: /Redo/i }).click();
  // Repainting may differ by a few edge pixels from drawing live.
  await expect.poll(painted).toBeGreaterThan(before * 0.95);

  await host.context.close();
  await guest.context.close();
});
