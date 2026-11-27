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
| `getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, ... })` | `src/lector/lector-hibrido.ts:57-68` | Receipt reader. Modes: `PREFER_ON_DEVICE` (default), `ONLY_ON_DEVICE` (the **private mode** switch), `ONLY_IN_CLOUD` (to compare) |
| Structured JSON output on both paths | `src/lector/lector-hibrido.ts:32-68` | Cloud: `responseMimeType` + `responseSchema`. On-device: the same schema as `promptOptions.responseConstraint` |
| `response.inferenceSource` | `src/lector/lector-hibrido.ts:106` | The UI shows which path actually ran: "Read on this device" / "Read in the cloud" |
| `model.initializeDeviceModel(onProgress)` | `src/lector/lector-hibrido.ts:110` | Called from a button click (Chrome user-activation requirement), with download progress |
| Message drafting | `src/ia/mensaje.ts:17-29` | Text only, no receipt data in the prompt. `PREFER_IN_CLOUD` by default, `ONLY_ON_DEVICE` in private mode |
| App Check | `src/firebase.ts:35-56` | reCAPTCHA for hosted builds; debug provider only in `npm run dev`, token never read in production builds |

In the default mode, if the on-device model **throws** (the SDK does not fall back to the cloud in that case), the app retries once on the cloud model and says so on screen (`src/lector/lector-hibrido.ts:92-140`). It never retries failures that come from Firebase AI Logic itself, and never leaves private mode.

The reader asks for exactly five fields: `monto, fecha, banco, clave_rastreo, confianza`. Amount and date are requested **as printed** (all-string fields were the shape measured working as the on-device response constraint) and normalised deterministically in `src/lector/parser.ts`: amounts in Mexican format (`$1,250.00 MXN`), dates as `YYYY-MM-DD` or day-first `D/M/YYYY`. Anything the model cannot read must come back empty and is treated as *not read*; text that cannot be parsed is also *not read*, never guessed. Whatever the model returns is validated and HTML-escaped before display; a response outside the schema is rejected.

On-device reading time depends on the device's free memory (seconds to minutes). While reading, the UI shows an elapsed-time counter and, in the default mode, a button to stop waiting and read in the cloud instead.

Only JPEG and PNG are accepted (what on-device inference supports), up to 8 MB.

### Rules (the part that decides) — `src/reglas/motor.ts`

1. Reader confidence at or above the minimum (0.80).
2. **Tracking key (clave de rastreo) never used before** by an approved receipt (compared ignoring spaces and case). An unreadable key blocks the receipt.
3. Receipt date within 7 days of the charge's due date.
4. Amount equals the charge's balance, compared in cents.

Only a receipt that passes all four can be approved, and the key check runs again at the moment of approval. A suspicious receipt has no approve button.

## Try it

**Hosted demo:** _URL to be added by the submitter._ Open it in **desktop Chrome 139 or newer**.

1. Press **Prepare on-device AI** (first time only; Chrome downloads its model).
2. With DEMO-001 selected, use **Sample 1**: the AI reads, the rules give a verdict, you approve.
3. Use **Sample 3** on another charge: it repeats Sample 1's tracking key and the rules stop it.
4. Switch the mode to compare the on-device reading with the cloud one.

If your Chrome does not offer the on-device model, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` and restart. Chrome's own requirements for on-device AI (disk space, GPU or CPU/RAM) are listed at https://developer.chrome.com/docs/ai/get-started. Without on-device AI, the default mode falls back to the cloud, which is the point of hybrid inference.

The UI is in Spanish and English (toggle in the header; follows the browser language). Messages drafted for the client are always Spanish, because the demo's clients are Mexican.

## Run it yourself

Requirements: Node 20.19+ or 22.12+, a Firebase project with **Firebase AI Logic** enabled (Gemini Developer API) and a registered web app.

```bash
npm install
cp .env.example .env.local     # fill in your Firebase web config; never commit it
npm run dev                    # http://localhost:5173
```

In `npm run dev` Firebase prints an App Check **debug token** in the browser console: register it under *App Check > Apps > Manage debug tokens*, or put an already-registered one in `VITE_APPCHECK_DEBUG_TOKEN`. For a hosted build set `VITE_RECAPTCHA_SITE_KEY` (and `VITE_APPCHECK_PROVIDER` = `enterprise` or `v3`). `VITE_CLOUD_MODEL` overrides the cloud model (default `gemini-3.5-flash-lite`, the SDK default).

`npm run dev` with `?simulado` in the URL swaps in canned answers for the four bundled samples, **for UI development without Firebase only**. It is removed from production builds (`scripts/verificar-dist.mjs` checks this).

## Tests

```bash
npm test                      # 113 tests (Vitest)
npm run build                 # tsc --noEmit + vite build
npm run verificar:dist        # checks the production bundle (after build)
node scripts/mutantes.mjs     # 14 mutants of the rules; each must be caught by the tests
```

`/laboratorio.html` (the lab page; `npm run dev`, or the same path on the hosted build) runs 18 fictitious receipts (SPEI, convenience-store deposit and banking-app screenshot) through the reader in the mode you pick, compares **every field with what the image shows**, and exports the raw readings as JSON. Failures are rows too; nothing is filtered.

The suite covers the rules (every rule, its boundaries and its order), the response parser with simulated model answers (valid, fenced, malformed, out of range), the hybrid reader against a fake model, the exact arguments sent to `getGenerativeModel` for each mode, the real SDK being constructed without network, HTML escaping of model output, both UI languages, and a scan of the app's own wording for claims it cannot back.

## Prior code, and what is new

- **Ported from OKI** (the maker's earlier, private small-business receipt tool): the receipt-matching rules (`empatarComprobante` and the amount check of `conciliar`; commit `be090b1` of 2026-11-26, branch `f1/196-oki-pantalla-suscriptor`), simplified, plus `quitarValla`. See `NOTICE` for what was and was not carried over.
- **Not carried over:** the earlier AI reader (a different SDK), payment-provider integration, accounts and storage.
- **New in this repository** (written for this submission, 2026-11-27): the whole Firebase AI Logic integration, hybrid reader and message drafting, App Check wiring, the UI and its two languages, the demo ledger, the four fictitious sample receipts' flow, and all tests.

## Honest limits

- The on-device model is whatever Chrome ships; this project does not claim a specific Gemini Nano version.
- Reading accuracy on real-world receipts has **not** been measured here. The reader is exercised with fictitious receipts only; confidence below 0.80 is never cleared automatically.
- On-device inference needs desktop Chrome and enough disk space, and the first reading is slow while the model loads.
- The rules cover tracking-key reuse, date and amount. They do not contact any bank, so a receipt cleared by the rules is **not** confirmed by a bank.
- Demo ledger is in memory: reloading the page resets it.

## License

Apache-2.0 (`LICENSE`). See `NOTICE` for third-party components and brand assets.
