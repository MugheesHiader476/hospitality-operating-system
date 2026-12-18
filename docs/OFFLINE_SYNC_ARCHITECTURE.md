# Offline and hybrid operation • OFF-01–03

ADR-004 remains one writer. For SecureStore the target is a durable branch LAN operations service and PostgreSQL, enrolled local devices and an outbound authenticated sync worker. A cloud gateway routes public writes to that branch. A cloud-hosted development authority can serve earlier test slices under the same contract. A site switches only by fenced transfer. Desktop apps never replicate directly to each other.

| Situation | Local behavior | Remote behavior and return |
| --- | --- | --- |
| Healthy | Commit under registered epoch. Local staff get an authoritative receipt | Signed scoped batches feed read models. Cloud relays commands and returns branch receipt |
| WAN down | Existing sessions with valid bounded offline grants can operate local bookings, check-in, manual seating, cash, orders, KDS, timers and local vision while LAN services work | Suspend public confirmations, show last sync and request-only status. No speculative holds. Queue messages with expiration. No unverified card success |
| Client loses LAN | Show cached data with age and encrypted minimal expiring drafts. No final invoice, seating, stock or payment success | Reauthenticate, fetch snapshot and reconcile original command keys before reviewing drafts against current state |
| Authority or storage failure | Stop commits. Show recovery state and separate supervised paper contingency with unique references | No automatic failover. Restore, reconcile paper actions with conflicts reviewed, release one fenced authority |
| Identity outage | Verify short-lived signed branch/device grants against local denylist. No new privilege elevation. Expired grant fails closed | Sync revocations first. Document maximum revocation lag and disable sensitive remote actions |
| Reconnect | Send original event IDs from durable checkpoint, retry in order and compare balances | Detect holes and duplicates, refresh expired snapshots, reconcile provider states, reopen public writes only after authority health checks |

Use mutually authenticated links, rotated device keys, per-stream checkpoints and digest-bound acknowledgments. Replay in order within each stream. Verify and import sealed old-epoch history only to the agreed cutover watermark. Current writer resolves conflicting commands by version and inventory. Clock order or last-write-wins cannot override a booking or payment. Configuration changes have an explicit effective version accepted locally. No automatic conflict merge of financial or guest records. Prioritize confirmed events above droppable media and alarm before disk exhaustion.

**Transfer** — Freeze ingress, drain commands, fence old writer independently through storage/network/credential control, verify stop, capture and reconcile final snapshot and checkpoints, issue next signed epoch and activate one endpoint. Reject earlier live writers. If isolation cannot be proved, remain unavailable. Rolling back requires another fenced handoff. Test WAN partition during acceptance and payment, stalled old process, lost ACK, power loss, duplicate worker and exhausted queue against [recovery objectives](DATABASE_MIGRATION_STRATEGY.md).
