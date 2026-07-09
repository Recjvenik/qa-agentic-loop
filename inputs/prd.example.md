# PRD excerpt — Checkout Revamp

## 3.2 Checkout address validation

Users frequently abandon checkout after payment fails due to an undeliverable
address entered earlier in the flow. This is a top-5 support ticket driver.

Goals:
- Catch address problems *before* payment, not after.
- Keep the fix lightweight: inline field-level validation, not a separate
  "verify address" API call (that's a future phase, out of scope here).

Out of scope for this phase:
- Real-time address autocomplete (phase 2).
- International postal code format table beyond US/CA/UK (phase 2 — for now,
  only enforce "non-empty" for unsupported countries, not format).

Non-goals:
- This does not change the payment step itself.
