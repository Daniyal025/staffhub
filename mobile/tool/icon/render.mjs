/**
 * Draws every size of the app's icon from icon.svg, in the design's primary colour. Run it after
 * changing either, from the repository root, then look at each picture:
 *
 *   node mobile/tool/icon/render.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from '@playwright/test';

const root = join(import.meta.dirname, '../../..');
const mobile = join(root, 'mobile');
const res = join(mobile, 'android/app/src/main/res');
const mark = readFileSync(join(import.meta.dirname, 'icon.svg'), 'utf8');
const tokens = JSON.parse(readFileSync(join(root, 'design/tokens.json'), 'utf8'));
const primary = tokens.color.light.primary;

/** The middle 72 of the 108 units: what a launcher shows of an adaptive icon. */
const VISIBLE = '18 18 72 72';
const WHOLE = '0 0 108 108';

const browser = await chromium.launch();

/** `radius` is a share of the side. Without a background the mark stands on nothing. */
async function draw(file, size, { view, background = true, radius = 0 }) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const fill = background ? `background:${primary};border-radius:${radius * 100}%;` : '';
  await page.setContent(
    `<style>*{margin:0}svg{display:block;width:100vw;height:100vh;${fill}}</style>` +
      mark.replace(`viewBox="${WHOLE}"`, `viewBox="${view}"`),
  );
  mkdirSync(dirname(file), { recursive: true });
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
}

const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [density, scale] of Object.entries(densities)) {
  const folder = join(res, `mipmap-${density}`);
  const layer = { view: WHOLE, background: false };
  await draw(join(folder, 'ic_launcher_foreground.png'), 108 * scale, layer);
  // Only phones before Android 8 use this one.
  await draw(join(folder, 'ic_launcher.png'), 48 * scale, { view: VISIBLE, radius: 0.2 });
}
writeFileSync(
  join(res, 'values/ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${primary}</color>
</resources>
`,
);

for (const size of [192, 512]) {
  const icons = join(mobile, 'web/icons');
  await draw(join(icons, `Icon-${size}.png`), size, { view: VISIBLE, radius: 0.2 });
  await draw(join(icons, `Icon-maskable-${size}.png`), size, { view: '9 9 90 90' });
}
await draw(join(mobile, 'web/favicon.png'), 32, { view: '24 24 60 60', radius: 0.2 });

// Play cuts the corners itself.
await draw(join(root, 'docs/play/images/icon-512.png'), 512, { view: VISIBLE });

await browser.close();
