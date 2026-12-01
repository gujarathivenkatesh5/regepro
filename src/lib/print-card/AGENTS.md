# Print / NFC cards

- Print/NFC cards: pure rules in `src/lib/print-card/model.ts` + `templates.ts` (tests `src/test/print-card.test.ts`), one SVG renderer (`svg.ts`) for preview/PNG/JPG/SVG and a vector pdf-lib PDF (`export.ts`); QR sources come only from stored records via `sources.ts` (never create or change a QR), staff cards use Business Setup → Team; designs live in `print_card_designs` (manager RLS); the platform line is required on every printed card — keeps print output matching what owners saw and QR links untouched.
