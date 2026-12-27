# Sharing Caring — Security Specification (Phase 0)

## 1. Data Invariants
1. Every document inside `/users/{userId}/private/*`, `/users/{userId}/devices/*`, `/users/{userId}/cloudItems/*`, and `/users/{userId}/cloudItems/*/chunks/*` can ONLY be read, listed, created, updated, or deleted by `userId` (`request.auth.uid == userId`).
2. PII (`email`) is strictly isolated inside `/users/{userId}/private/profile` and never written to public collections.
3. Cross-user encrypted transfers (`/transfers/{transferId}`) can only be created with `senderUid == request.auth.uid`, read/listed by `senderUid` or `recipientUid`, updated only to valid forward status transitions by `recipientUid`, and deleted only by `senderUid` or `recipientUid`.
4. Paired device records (`/pairedDevices/{pairId}`) can only be read/listed/updated/deleted by `initiatorUid` or `peerUid`. Terminal `revoked` status cannot be reverted to `paired`.
5. Cloud shares (`/cloudShares/{shareId}`) support direct recipient access (`recipientUid == request.auth.uid`) and owner management (`ownerUid == request.auth.uid`), while link shares are readable by signed-in users holding the exact unguessable shareId (with the AES decryption key kept solely in the URL `#hash` fragment, never stored in Firestore).
6. All document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars), pairing codes match `^[0-9]{6}$`, all strings enforce explicit `.size()` caps, and all timestamps enforce `== request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Identity Spoof on CloudItem**: `{ id: "item1", ownerUid: "victim_uid", ... }` written by `attacker_uid`.
2. **PII Leak Read**: `attacker_uid` calling `get` on `/users/victim_uid/private/profile`.
3. **Shadow Field Injection**: Creating a `UserDevice` with extra field `isAdmin: true`.
4. **Blanket List Query**: Listing `/transfers` without scoping to `senderUid == uid` or `recipientUid == uid`.
5. **ID Poisoning**: Creating `/users/uid/cloudItems/<1500-char-invalid-id!@#>` document.
6. **Oversized String DoS**: Setting `encryptedMeta` to a 50KB string (exceeds 16,384 cap).
7. **Timestamp Forgery**: Creating a `CloudItem` with client-forged `createdAt` in the year 2099.
8. **Immutable Field Overwrite**: Updating `ownerUid` or `createdAt` on an existing `CloudItem`.
9. **Terminal State Resurrection**: Updating a `PairedDevice` from `status: "revoked"` back to `"paired"`.
10. **Transfer Hijack**: `third_party_uid` reading or claiming a transfer between Alice and Bob.
11. **Pairing Code Spoof**: Creating `/pairingCodes/ABC123` (fails `^[0-9]{6}$`) or setting `ownerUid` to someone else.
12. **Unverified Write**: Sending a write request with `email_verified: false`.
