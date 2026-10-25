# Invoice template collection

The collection implements original Invozio designs covering the publicly named theme categories on [myBillBook's invoice customization page](https://mybillbook.in/s/features/invoice-customization/), reviewed on 23 October 2026. Account-only ThemeStore assets and private custom designs were not accessible and are not claimed as replicas.

| Category | Available designs |
| --- | --- |
| Business | Advanced GST; Advanced GST · Tally; Stylish; Modern; Luxury · Signature |
| Classic | Simple; Billbook |
| Compact | Advanced GST · A5; Billbook · A5 |
| Seasonal | Diwali; Onam; Rakhi; Janmashtami; Eid-e-Milad; Ganesh Chaturthi |
| Original formats | Uploaded format; Minimal; Professional |

## Use the collection

Open **Print studio → Invoice formats**. Search the gallery or filter by category, choose a template, then select a saved document. With no documents, the studio shows a clearly labelled sample without creating financial records. Preview thumbnails are rendered from the actual templates.

Choose an invoice accent colour and paper size. Display options control bank details, UPI QR, notes, signature, footer and ornaments. Administrators can save these preferences as workspace defaults. Invoice detail also offers a temporary layout selector for preview and PDF.

The two compact themes enforce A5 consistently in the preview, PDF dimensions and saved settings. Thermal formats take priority and use the existing compact receipt layout. The accounting theme is a document layout; it does not connect to Tally.

## Data and verification

The shared registry is used by server validation and client rendering. Saved transaction values are retained, including taxable amounts, pretax net rates, CGST/SGST or IGST, receipts, credits and remaining balances. User text is escaped and image URLs are restricted. Public client links receive only the related workspace's presentation settings.

All 47 tests, TypeScript checks and the production build passed. Browser checks covered the main layout families, all seasonal selections, A5 paper fit, filters, saved defaults and a 390 px layout. Automated browser download handling timed out, so the contents of an actual downloaded PDF were not verified in this pass. Check physical printing on your printer before large print runs.
