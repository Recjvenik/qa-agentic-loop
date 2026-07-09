# JIRA-1234: Checkout — require valid shipping address before payment

**Priority:** P1
**Type:** Story
**Epic:** Checkout Revamp

## Description
As a customer, I want the checkout form to validate my shipping address
before letting me proceed to payment, so I don't reach the payment step
with an undeliverable order.

## Acceptance Criteria
1. If the shipping address form is submitted with any required field empty
   (address line 1, city, postal code, country), show an inline error next
   to each empty field and do NOT advance to the payment step.
2. If the postal code format is invalid for the selected country, show an
   inline error "Enter a valid postal code" and do NOT advance.
3. If all required fields are valid, clicking "Continue to payment" advances
   to the payment step and the entered address is shown in the order summary.
4. Existing saved addresses (for logged-in users) can be selected from a
   dropdown and skip steps 1-2 validation (already valid by construction).

## Notes
Linked PRD: `inputs/prd.example.md` §3.2 (Checkout address validation).
