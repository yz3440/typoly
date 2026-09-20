# Google Chrome Web Store publication

Listing: <https://chromewebstore.google.com/detail/typoly/nnnmffmjeijfaklckaaalljcafllecaj>

Upload package: `dist/typoly-2.1.1-chrome.zip` (generate with `npm run package`).

Copy-ready fields based on the supplied Google submission screenshots, with
the updated tagline. These are the intended values; updating this file does
not update the live store listing.

## Title from package

```text
Typoly
```

## Summary from package

```text
Spell-uncheck for typo lovers. Get typo suggestions as you write and browse the web slightly misspelled.
```

The title and summary come from `src/manifest.ts`. Upload a rebuilt extension
package to update these fields.

## Description

```text
As you write, Typoly underlines correctly spelled words and lets you choose a typo. On webpages, it automatically replaces words in visible content with misspellings. Supports English, French, and Spanish.
```

## Category

```text
Tools
```

## Language

```text
English
```

## Graphic assets

Keep upload files in [assets/](assets/). Dimensions and formats below are
transcribed from the supplied submission screenshots.

| Field | Requirements shown | Local file / status |
| --- | --- | --- |
| Store icon | Required; 128 × 128 pixels | [assets/icon-128.png](assets/icon-128.png) |
| Global promo video | YouTube video URL | Blank |
| Screenshots | Required; 1–5 images; 1280 × 800 or 640 × 400; JPEG or 24-bit PNG without alpha | Wikipedia screenshot shown in the form; exact uploaded file not yet saved here |
| Small promo tile | 440 × 280; JPEG or 24-bit PNG without alpha | Blank |
| Marquee promo tile | 1400 × 560; JPEG or 24-bit PNG without alpha | Blank |

The repository's [Wikipedia image](../../website/assets/typoly-wikipedia.png)
is 1600 × 1001 with an alpha channel, so it needs a store-sized export before
uploading. Save that export in `assets/` and record its filename above.
