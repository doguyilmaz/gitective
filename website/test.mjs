import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const site = new URL("../dist/website/index.html", import.meta.url);
const browser = await chromium.launch({ channel: "chrome" });

try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.goto(site.href);
  await page.evaluate(() => document.fonts.ready);
  assert.ok(
    await page.evaluate(() => Array.from(document.images).every((image) => image.naturalWidth)),
  );
  assert.ok(!/{{\w+}}/.test(await page.content()));

  for (const width of [320, 390, 550, 551, 680, 681, 728, 800, 801, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const rails = document.querySelectorAll(".art svg > path, .art circle");
      const bottom = Math.max(...Array.from(rails, (el) => el.getBoundingClientRect().bottom));
      if (rect(".demo").top - bottom < 16)
        throw new Error(`Git artwork clipped at ${innerWidth}px`);

      const widths = Array.from(document.querySelectorAll(".choice .primary"), (button) => {
        const range = document.createRange();
        range.selectNodeContents(button.firstChild);
        const label = range.getBoundingClientRect();
        const icon = button.querySelector("svg").getBoundingClientRect();
        const bounds = button.getBoundingClientRect();
        if (Math.abs(label.left - bounds.left - (bounds.right - icon.right)) > 1) {
          throw new Error(`Off-center button at ${innerWidth}px`);
        }
        const style = getComputedStyle(button);
        return (
          label.width + icon.width + parseFloat(style.columnGap) + 2 * parseFloat(style.paddingLeft)
        );
      });
      if (Math.abs(rect(".primary").width - Math.max(...widths)) > 1) {
        throw new Error(`Button width does not match the longest label at ${innerWidth}px`);
      }

      const geometry = () => {
        const active = document.querySelector("input[name=editor]:checked").value;
        const button = rect(`.choice.${active} .primary`);
        return [
          rect(".install").y,
          rect(".guide").y,
          rect("footer").y,
          button.x,
          button.y,
          button.width,
          button.height,
          document.documentElement.scrollHeight,
        ];
      };
      const baseline = geometry();
      for (const radio of document.querySelectorAll("input[type=radio]")) {
        radio.click();
        const target =
          radio.name === "editor"
            ? ".choice." + radio.value
            : radio.value === "blame"
              ? ".annotation"
              : ".diff";
        if (getComputedStyle(document.querySelector(target)).visibility !== "visible") {
          throw new Error("Missing selection " + target);
        }
        if (geometry().some((n, i) => Math.abs(n - baseline[i]) > 0.5)) {
          throw new Error(`Layout moved at ${innerWidth}px after selecting ${radio.value}`);
        }
        if (document.documentElement.scrollWidth > innerWidth || document.getAnimations().length) {
          throw new Error(`Overflow or unexpected motion at ${innerWidth}px`);
        }
      }
    });
  }

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator(".editors")
    .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const scroll = await page.evaluate(() => scrollY);
  for (const editor of ["neovim", "vscode", "sublime", "jetbrains"]) {
    await page.locator(`input[value=${editor}]`).click();
  }
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  assert.equal(await page.evaluate(() => scrollY), scroll);
  assert.equal(await page.locator(".choice:visible").count(), 1);
  assert.ok(await page.locator(".jetbrains").isVisible());
  await page.keyboard.press("ArrowRight");
  assert.ok(await page.locator(".neovim").isVisible());
  await page.keyboard.press("Tab");
  assert.ok(
    await page.locator(".neovim .primary").evaluate((link) => link === document.activeElement),
  );
} finally {
  await browser.close();
}
