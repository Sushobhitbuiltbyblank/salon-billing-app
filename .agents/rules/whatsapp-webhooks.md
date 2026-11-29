# WhatsApp Webhooks Rule

Whenever designing, implementing, modifying, or reviewing WhatsApp webhook endpoints or message handlers:

1. **Verification Challenge (GET)**:
   - Handle Meta's `GET` webhook verification request by checking `hub.mode === "subscribe"` and validating `hub.verify_token` against the configured verification secret (`WHATSAPP_WEBHOOK_VERIFY_TOKEN`).
   - Return `hub.challenge` as plain text with HTTP 200 immediately upon token match.

2. **Immediate 200 OK (POST)**:
   - Always acknowledge incoming `POST` webhook payloads with HTTP 200 immediately to prevent Meta from re-sending duplicate notifications (retried with backoff for up to 7 days).
   - Offload heavy business logic, DB mutations, or downstream notifications to background tasks or asynchronous queues.

3. **User Identification (BSUID)**:
   - Identify WhatsApp users by their **Business-Scoped User ID (BSUID)** (`user_id` / `from_user_id`), as `wa_id` and `from` phone numbers may be omitted if users have adopted usernames.

4. **Payload Security & Integrity**:
   - Validate the `X-Hub-Signature-256` HMAC header against your WhatsApp App Secret.
   - Enforce payload size limits (Meta payloads can be up to 3 MB).

5. **Supported Webhook Fields**:
   - Handle fields according to their subscription: `messages`, `account_alerts`, `business_capability_update`, `message_template_status_update`, `phone_number_quality_update`, etc.
