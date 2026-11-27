# Company services (non-AWS)

Menu → **Company services**. Each card shows whether its figure is **Billed** (reported by the vendor),
**Estimated** (we priced logged usage) or **Typed in**. Cards without a figure are not in the total.
Adapters live in `backend/vendors/`; add a file there and it appears automatically.

| Service | How data arrives | Needs (in `.env`) |
|---|---|---|
| Vobiz | Pulled: CDR summary, balance, postpaid credit, concurrency | `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN` |
| ElevenLabs | Pulled: subscription, month cost where billed by cost | `ELEVENLABS_API_KEY` (restricted key) |
| LiveKit | Live rooms pulled; spend pushed by agents or typed in | `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL` (+ `LIVEKIT_PROJECT_ID` on Scale plan) |
| Supabase | Pulled: API request counts only (no spend API exists) | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REFS` |
| Sarvam | Pushed by our agents, priced from `backend/config/sarvam-rates.json` | none |
| Airtel | Pushed call costs or typed in (no public API found) | none |

## Pushing usage (Sarvam, Airtel, LiveKit agent minutes)

Writes need `Authorization: Bearer <VENDOR_INGEST_TOKEN>`. With no token set they are refused.
Sending the same `ref` twice stores it once. Never send phone numbers, names or account numbers.

```bash
# Sarvam: send units; the server prices them (rates are FOR FOUNDER REVIEW)
curl -X POST http://localhost:4000/api/vendors/sarvam/usage \
  -H "Authorization: Bearer $VENDOR_INGEST_TOKEN" -H "Content-Type: application/json" \
  -d '{"ref":"call-123-stt","kind":"stt","product":"kollect","campaign":"CAMP-1","units":{"seconds":84}}'
# kinds: stt, stt_diarized, tts_bulbul_v4_flash, tts_bulbul_v3, translate, llm_sarvam_105b
# units: seconds | chars | input_tokens, output_tokens, cached_tokens

# Airtel / LiveKit: send the cost you already know
curl -X POST http://localhost:4000/api/vendors/airtel/usage \
  -H "Authorization: Bearer $VENDOR_INGEST_TOKEN" -H "Content-Type: application/json" \
  -d '{"ref":"cdr-987","costInr":0.45,"product":"kollect","units":{"billsec":61}}'

# Typed-in figures (credits left, invoice total)
curl -X POST http://localhost:4000/api/vendors/sarvam/manual \
  -H "Authorization: Bearer $VENDOR_INGEST_TOKEN" -H "Content-Type: application/json" \
  -d '{"balanceInr":12000,"note":"Credits Left from dashboard"}'
```

## Not verified (see the "What we can't confirm" fold on each card)

- Sarvam, Vobiz, ElevenLabs and LiveKit rates and billing units come from vendor docs read on
  26-Nov-2026. Any price used in a client quote is **FOR FOUNDER REVIEW**.
- Whether the Vobiz CDR `summary` covers the whole date range (results look consistent with it).
- Supabase has no public spend API; LiveKit has no cost API; Airtel has no public pull API found.
- The dashboard has no login. Keep the server on localhost until one is added.
