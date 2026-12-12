# Course order notification routing

The handler authenticates the purchaser, checks revocation, billing holds, course management permission and the delivered copy against the source listing before delivery. Only the verified database order determines the seller. A zero-price fulfilled order uses a free-course receipt.

Platform-owned listings (NULL seller or the platform source UUID) use only the configured support Telegram chat. This remains true if Telegram is unavailable. External sellers may additionally receive one email at the selling organization’s registered mailbox. There is no member directory lookup or fallback to a personal address. The handler skips reserved local/test addresses, malformed and multiple addresses. A seller lookup failure leaves the support channel available.

## Offline verification

Run from the checkout with development dependencies installed.

    npx vitest run --config supabase/tests/edge/free-course-notification/vitest.config.mjs

The tests execute the actual handler and authorization helper with mock database, SMTP and HTTP ports. They exercise seller identity, both platform listing forms, message wording, access denials, missing or unsafe contacts, transport failures, deduplication and Telegram configuration.

## Delivery semantics

The existing claim_notification_dedup RPC claims an attempt per order, channel and recipient before contacting the transport. A claim alone does not confirm receipt. A failed attempt consumes its claim. No automatic retry or outbox is added.
