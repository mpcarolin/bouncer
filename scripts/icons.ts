// Renders assets/icon.svg to the PNG sizes the manifest names, into assets/icons/. The PNGs are
// committed so the build never needs a browser; rerun this only when the SVG changes.
//
// The icon is pixel art on a 16-cell grid, so every size is a whole multiple of it and a direct
// crispEdges render is pixel-perfect.
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const SIZES = [16, 32, 48, 128];

const svg = await readFile("assets/icon.svg", "utf8");
const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const browser = await chromium.launch();
try {
  for (const size of SIZES) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.setContent(`<body style="margin:0;background:transparent"><canvas></canvas></body>`);
    await page.evaluate(
      async ({ src, size }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const out = document.querySelector("canvas")!;
        out.width = out.height = size;
        out.style.display = "block";
        out.getContext("2d")!.drawImage(img, 0, 0, size, size);
      },
      { src, size },
    );
    await page.locator("canvas").screenshot({
      path: `assets/icons/icon-${size}.png`,
      omitBackground: true,
    });
    await page.close();
    console.log(`assets/icons/icon-${size}.png`);
  }
} finally {
  await browser.close();
}
