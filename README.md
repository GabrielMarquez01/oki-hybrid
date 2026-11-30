# OKI · You approve

**Receipt checking for small businesses, with hybrid on-device / cloud AI (Firebase AI Logic, Web / Chrome).**
Built for the #BuildHybridAI hackathon. Demo with **fictitious data only**.

A shop owner gets a payment receipt photo from a client. OKI reads it, applies fixed rules (is the tracking key new? does the date fit? does the amount match the balance?), and **the owner approves**. The model only reads; the rules decide.

```
charges list  ->  receipt photo (JPEG/PNG)  ->  hybrid AI reads it  ->  deterministic rules  ->  "You approve"  ->  drafted message to the client
```

## How Firebase AI Logic is used

| What | Where | Notes |
|---|---|---|
| `getAI(app, { backend: new GoogleAIBackend() })` | `src/firebase.ts:57` | Gemini Developer API backend (free tier) |
| `getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, ... })` | `src/lector/lector-hibrido.ts:84-95` | Receipt reader. Modes: `PREFER_ON_DEVICE` (default), `ONLY_ON_DEVICE` (the **private mode** switch), `ONLY_IN_CLOUD` (to compare) |
| Structured JSON output on both paths | `src/lector/lector-hibrido.ts:37-95` | Cloud: `responseMimeType` + `responseSchema`. On-device: the same schema as `promptOptions.responseConstraint` |
| `response.inferenceSource` | `src/lector/lector-hibrido.ts:151` | The UI shows which path actually ran: "Read on this device" / "Read in the cloud" |
| `model.initializeDeviceModel(onProgress)` | `src/lector/lector-hibrido.ts:173` | Called from a button click (Chrome user-activation requirement), with download progress |
| Message drafting | `src/ia/mensaje.ts:17-29` | Text only, no receipt data in the prompt. `PREFER_IN_CLOUD` by default, `ONLY_ON_DEVICE` in private mode |
| App Check | `src/firebase.ts:35-55` | reCAPTCHA for hosted builds; debug provider only in `npm run dev`, token never read in production builds |

In the default mode, if the on-device model **throws** (the SDK does not fall back to the cloud in that case), the app retries once on the cloud model and says so on screen (`src/lector/lector-hibrido.ts:130-204`). It never retries failures that come from Firebase AI Logic itself, and never leaves private mode.

The reader asks for exactly five fields: `monto, fecha, banco, clave_rastreo, confianza`. Amount and date are requested **as printed** (all-string fields were the shape measured working as the on-device response constraint) and normalised deterministically in `src/lector/parser.ts`: amounts in Mexican format (`$1,250.00 MXN`), dates as `YYYY-MM-DD` or day-first `D/M/YYYY`. Anything the model cannot read must come back empty and is treated as *not read*; text that cannot be parsed is also *not read*, never guessed. Whatever the model returns is validated and HTML-escaped before display; a response outside the schema is rejected.

**Second reading of the tracking key.** After the main reading, if it found a key, the same image is sent once more to a second model call that asks for the key **only** (`ESQUEMA_CLAVE`, `crearModeloClave` in `src/lector/lector-hibrido.ts`), built with the **same inference mode** as the main reading: in private mode (`ONLY_ON_DEVICE`) it stays on the device and nothing forces the cloud, and the second call never adds a cloud retry of its own (it follows the main reading: if that one had to go to the cloud, so does the second). The two keys are compared by the rules (ignoring spaces and case, `src/reglas/motor.ts`). If they differ, or the second reading returns nothing or fails, the key rule is **not** green: the screen says "Check the key", shows both readings, and offers no "You approve" until the owner confirms or corrects the key; the rules then run again on the key the owner typed. If either reading matches a key already used, the screen says so. Why: in the lab run below one tracking key came back with an extra zero at confidence 0.95, which looks like a brand-new key to the double-use rule. Cost: one more model call per receipt.

On-device reading time depends on the device's free memory (seconds to minutes). While reading, the UI shows an elapsed-time counter and, in the default mode, a button to stop waiting and read in the cloud instead.

Only JPEG and PNG are accepted (what on-device inference supports). A photo of up to 8 MB is sent as it is. A larger one is shrunk **in the browser before anything is sent** (`src/lector/reducir.ts` + `src/lector/reducir-navegador.ts`): decoded with `createImageBitmap`, drawn on a canvas at a long side of at most 2048 px and re-encoded as JPEG (quality 0.9; if it is still over 8 MB, 1600 px / 0.85, then 1280 px / 0.8). The screen says the photo was shrunk and from what size to what size. It is rejected only if it is not a JPEG/PNG, is over 40 MB, cannot be decoded, or still does not fit 8 MB after the last step. Shrinking can lose detail on small print: how well the model reads shrunk real photos has **not** been measured.

### Rules (the part that decides) — `src/reglas/motor.ts`

1. Reader confidence at or above the minimum (0.80).
2. **Tracking key (clave de rastreo) never used before** by an approved receipt (compared ignoring spaces and case), and **read twice with the same result**. An unreadable key blocks the receipt; so do two readings that disagree (the owner can confirm or correct the key to continue).
3. Receipt date within 7 days of the charge's due date.
4. Amount equals the charge's balance, compared in cents.

Only a receipt that passes all four can be approved, and the key check runs again at the moment of approval. A suspicious receipt has no approve button.

## Try it

**Live demo:** https://oki-hybrid.web.app . Open it in **desktop Chrome 139 or newer**.

1. Press **Prepare on-device AI** (first time only; Chrome downloads its model).
2. With DEMO-001 selected, use **Sample 1**: the AI reads, the rules give a verdict, you approve.
3. Use **Sample 3** on another charge: it repeats Sample 1's tracking key and the rules stop it.
4. Switch the mode to compare the on-device reading with the cloud one.

If your Chrome does not offer the on-device model, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` and restart. Chrome's own requirements for on-device AI (disk space, GPU or CPU/RAM) are listed at https://developer.chrome.com/docs/ai/get-started. Without on-device AI, the default mode falls back to the cloud, which is the point of hybrid inference.

The UI is in Spanish and English (toggle in the header; follows the browser language). Messages drafted for the client are always Spanish, because the demo's clients are Mexican.

## Run it yourself

Requirements: Node 20.19+ or 22.12+, a Firebase project with **Firebase AI Logic** enabled (Gemini Developer API) and a registered web app.

```bash
npm ci
cp .env.example .env.local     # fill in your Firebase web config; never commit it
npm run dev                    # http://localhost:5173
```

The six web-config variables are `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID` and `VITE_FIREBASE_APP_ID` (the values of your own registered web app; none are included in this repository). Without them the app starts, lists what is missing and disables the reader.

In `npm run dev` Firebase prints an App Check **debug token** in the browser console: register it under *App Check > Apps > Manage debug tokens*, or put an already-registered one in `VITE_APPCHECK_DEBUG_TOKEN`. For a hosted build set `VITE_RECAPTCHA_SITE_KEY` (and `VITE_APPCHECK_PROVIDER` = `enterprise` or `v3`). `VITE_CLOUD_MODEL` overrides the cloud model (default `gemini-3.5-flash-lite`, the SDK default).

`npm run dev` with `?simulado` in the URL swaps in canned answers for the four bundled samples, **for UI development without Firebase only**. It is removed from production builds (`scripts/verificar-dist.mjs` checks this).

## Tests

```bash
npm test                      # 168 tests (Vitest)
npm run build                 # tsc --noEmit + vite build
npm run verificar:dist        # checks the production bundle (after build)
node scripts/mutantes.mjs     # 27 mutants (rules, second key reading, photo shrinking); each must be caught by the tests
```

`/laboratorio.html` (the lab page; `npm run dev`, or the same path on the hosted build) runs 18 fictitious receipts (SPEI, convenience-store deposit and banking-app screenshot) through the reader in the mode you pick, compares **every field with what the image shows**, and exports the raw readings as JSON. Failures are rows too; nothing is filtered.

The suite covers the rules (every rule, its boundaries and its order, and the comparison of the two key readings), the response parser with simulated model answers (valid, fenced, malformed, out of range), the hybrid reader against a fake model (including the second key reading in each mode and the private-mode case), the photo shrinking logic with a fake canvas, the exact arguments sent to `getGenerativeModel` for each mode, the real SDK being constructed without network, HTML escaping of model output, both UI languages, and a scan of the app's own wording for claims it cannot back.

## Prior code, and what is new

- **Ported from OKI** (the maker's earlier, private small-business receipt tool): the receipt-matching rules (`empatarComprobante` and the amount check of `conciliar`; commit `be090b1` of 2026-11-26, branch `f1/196-oki-pantalla-suscriptor`), simplified, plus `quitarValla`. See `NOTICE` for what was and was not carried over.
- **Not carried over:** the earlier AI reader (a different SDK), payment-provider integration, accounts and storage.
- **New in this repository** (written for this submission, 2026-11-27): the whole Firebase AI Logic integration, hybrid reader and message drafting, App Check wiring, the UI and its two languages, the demo ledger, the four fictitious sample receipts' flow, and all tests.

## What was measured

Run on 2026-11-27 on **one Windows PC** (Chrome 158, little free memory during the run), **fictitious receipts only**, through `/laboratorio.html` in the default mode (`PREFER_ON_DEVICE`). Raw output: [`docs/lab-results-2026-11-27.json`](docs/lab-results-2026-11-27.json).

| Measure | Result |
|---|---|
| Receipts read | 18 of 18, 0 errors, **18 on the device, 0 in the cloud** |
| Every field right (amount, date, bank, tracking key) | **17 of 18** |
| Per field | amount 18/18, date 18/18, bank 18/18, tracking key 17/18 |
| The one miss | a tracking key read with one extra zero (`spei-1`); the same image had been read correctly in the app an hour earlier, so the on-device model is not deterministic. The second key reading (see above) was added **after** this run and is **not** part of these numbers |
| Time per reading, on the device | median 57 s, range 10 s to 247 s (the first reading of the session took 238 s) |
| Time, cloud path (the "Use the cloud" button) | 5.9 s on one reading |
| Confidence the model reported | between 0.90 and 1.00 on all 18, **including the misread key (0.95)**: self-reported confidence did not catch the error |
| JSON schema (with `confianza` and `required`) | followed by the on-device model in all 18 lab readings |

The times are slow because that PC was short of memory; an earlier single-image probe on the same machine with free memory took about 9 s. These are single runs on one device, not a benchmark.

## Honest limits

- The on-device model is whatever Chrome ships; this project does not claim a specific Gemini Nano version.
- The second reading of the tracking key has been tested with simulated models (and the screens in desktop Chrome with a simulated reader); it has **not** been measured with the on-device model, so how often it catches a misread key, and how much time it adds, are unknown. Two readings by the same model can repeat the same mistake, so a key that matches twice is still not confirmed by a bank.
- Reading accuracy on real-world receipts has **not** been measured here. The reader is exercised with fictitious receipts only; confidence below 0.80 is never cleared automatically.
- On-device inference needs desktop Chrome and enough disk space, and the first reading is slow while the model loads.
- The rules cover tracking-key reuse, date and amount. They do not contact any bank, so a receipt cleared by the rules is **not** confirmed by a bank.
- Demo ledger is in memory: reloading the page resets it.

## Trademarks

The OKI name, the OKI logo and the Coli character (the files in `public/brand/`) are not licensed under Apache-2.0; all rights reserved. Apache-2.0 section 6 grants no trademark rights.

## License

Copyright 2026 Gabriel Marquez. Licensed under the Apache License, Version 2.0 (`LICENSE`). See `NOTICE` for code ported from earlier work, third-party components and brand assets.
