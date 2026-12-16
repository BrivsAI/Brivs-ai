# BRIVS AI — Security Specification (Phase 0)

## 1. Data Invariants
1. **Owner Isolation**: Every `users/{userId}`, `conversations/{conversationId}`, `workflows/{workflowId}`, `trades/{tradeId}`, and `projects/{projectId}` document belongs to a single authenticated, email-verified user (`request.auth.uid`). No other user can read, list, create, update, or delete another user's records (except Admin `azelaicacid14@gmail.com` for account support and billing verification).
2. **No Self-Upgrade / Anti-Abuse**: Normal users MUST start on `plan == 'Free'` and `subscriptionStatus == 'trial'` with `0` usage. Normal users cannot raise their own `plan`, cannot change `subscriptionStatus`, and cannot decrement `messagesUsed` or `analysesUsed`. Permanent plan upgrades happen ONLY via Admin approval (`isAdmin()`) or an atomic `writeBatch` redeeming a valid, unredeemed `/accessCodes/{codeId}` verified with `get()` + `getAfter()`.
3. **Bounded One-Time Provisional Venmo Pass**: First-time Venmo buyers (`subscriptionStatus == 'trial'` and no prior `pendingRequestId`) may atomically attach a single `/paymentRequests/{requestId}` (`status == 'pending'`) via `existsAfter()` + `getAfter()`, transitioning `subscriptionStatus` once to `'pending'`. The backend bounds this provisional pass to 24 hours from the immutable `paymentRequests.createdAt` timestamp, and admin decline revokes it immediately while preserving `pendingRequestId` so provisional passes cannot be repeated.
4. **Secret Access Code Protection**: `/accessCodes/{codeId}` stores SHA-256 hashed codes (`list` restricted strictly to `isAdmin()`). Redemption transitions `status` from `'active'` to `'redeemed'` once and binds `redeemedBy == request.auth.uid`.
5. **Venmo Payment Request Integrity**: `/paymentRequests/{requestId}` can only be created with `status == 'pending'` and `ownerId == request.auth.uid`. Only `isAdmin()` can transition `status` from `'pending'` to `'approved'` or `'declined'` (terminal state locked).
6. **Master Gate & Immutability**: Subcollections verify parent ownership, and `ownerId`/`uid`/`createdAt` remain immutable with strict `request.time` timestamps and payload size caps.

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Self-upgrade plan spoof**: `UPDATE /users/attacker_uid` setting `{ plan: 'Ultimate', subscriptionStatus: 'active' }` without Admin or valid `accessCode` batch -> `PERMISSION_DENIED`.
2. **Initial profile plan spoof**: `CREATE /users/attacker_uid` setting `{ plan: 'Pro' }` as non-admin -> `PERMISSION_DENIED`.
3. **Usage counter reset**: `UPDATE /users/attacker_uid` setting `messagesUsed: 0` when `existing().messagesUsed == 5` -> `PERMISSION_DENIED`.
4. **Access code scraping**: `LIST /accessCodes` as non-admin -> `PERMISSION_DENIED`.
5. **Double-redeem access code**: `UPDATE /accessCodes/{codeId}` when `existing().status == 'redeemed'` -> `PERMISSION_DENIED`.
6. **Plan mismatch on code redeem**: `BATCH UPDATE` redeeming a `'Starter'` code while setting `/users/uid.plan = 'Ultimate'` -> `PERMISSION_DENIED`.
7. **Self-approve Venmo payment**: `CREATE /paymentRequests/req1` with `status: 'approved'` or `UPDATE` as non-admin -> `PERMISSION_DENIED`.
8. **Email spoofing for Admin**: Request with `request.auth.token.email == 'azelaicacid14@gmail.com'` and `email_verified == false` -> `PERMISSION_DENIED`.
9. **Cross-user profile read**: `GET /users/victim_uid` as `attacker_uid` -> `PERMISSION_DENIED`.
10. **Shadow field on user profile create**: `CREATE /users/attacker_uid` with extra `{ isAdmin: true }` -> `PERMISSION_DENIED`.
11. **Orphan message / cross-owner injection**: `CREATE /conversations/victim_conv/messages/m1` -> `PERMISSION_DENIED`.
12. **Oversized ID / array poisoning**: `CREATE /workflows/<200_char_id>` or `> 20` steps -> `PERMISSION_DENIED`.
