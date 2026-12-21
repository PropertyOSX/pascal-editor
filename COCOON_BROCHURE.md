# Catalogue brochure: what the studio reads from Cocoon, and what Cocoon needs to add

The brochure uses the existing manifest (`/api/catalogue/manifest`, version 1) unchanged. Nothing in the contract was altered or invented.

## Used today
- Items: `id`, `name`, `category`, `thumbnail`, `src`, `dimensions`, optional `tags`.
- Materials: `id`, `label`, `category`, `surfaces`, `previewColor`, `description`, `preset.mapProperties.roughness` (the brochure turns roughness into Matt, Silk or Gloss).

## Not in the manifest, so not shown
Manufacturer, collection, product code or SKU, colour name and reference, finish name, coverage per litre, pack sizes, unit price, sale price (the studio uses placeholder prices for two built-in pieces), technical specifications, long descriptions, supplier lifestyle photography. Filters for manufacturer, collection and price appear only once these fields exist. Missing prices read "Price on request".

## Additions for the Cocoon developer (later phases)
1. Optional item and material fields: `manufacturer`, `collection`, `sku`, `colourName`, `finishName`, `pricePence`, `unit`, `coverageM2PerLitre`, `packSizes`, `specs`, `lifestylePhotos[]`.
2. Brochure content: `featured`, `sortOrder`, category tree with display order, promotional banners, brochure pages.
3. Showrooms: for each room, a base picture, a wall mask (and masks for other surfaces), room type (living room, bedroom, kitchen, bathroom, dining room, hallway), and the neutral albedo it was rendered with. The studio currently loads one showroom from `showrooms/living-room/` in this repository.
4. Visibility, publication status and brand scoping per entry (the manifest already takes `brand`).
