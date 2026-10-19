// The sync wire format lives in `public/synccodec.js` rather than here.
//
// It is needed in two places that cannot share a bundle: the React app, and
// the MV3 service worker, which has no access to Vite's output. Keeping one
// module in `public/` and re-exporting it means the worker can import the file
// Chrome copies verbatim to `dist/synccodec.js`, while the app gets the very
// same source inlined — so the algorithm can never drift between them, which
// is the one failure that would make an already-written sync unreadable.

export * from "../../public/synccodec.js";
