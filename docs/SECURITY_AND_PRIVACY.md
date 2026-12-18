# Security and privacy design

Enforce tenant and branch boundaries at the API, query, runtime role, object store, media grant, WebSocket, export job and assistant tool. Establish a threat model around public booking, staff sessions, provider connectors, camera LAN, backups, dataset/review systems and branch sync. Use ASVS guidance to map requirements to verification. [OWASP ASVS](https://asvs.owasp.org/)

## Roles and scope

| Role | Primary scope and allowed actions |
| --- | --- |
| Platform Super Administrator | Platform identity and tenant lifecycle. Any emergency data access is purpose-bound, time-limited and audited separately. |
| Business Owner | Tenant settings, owner dashboard, permitted branch comparisons, staff grants and subscription settings. |
| Branch Manager | Branch operations, layout publication, authorized overrides, report access and separately granted viewing of cameras. |
| Restaurant Supervisor | Branch staffing and service exceptions within delegated permissions. |
| Receptionist | Branch booking, queue, check-in and seating. |
| Waiter | Assigned tables or tasks, order entry and delivery/service confirmations. |
| Kitchen Manager, Kitchen Staff | Branch/station kitchen progression with menu or station administration granted only to the appropriate roles. |
| Cashier | Authorized billing and reconciliation, with distinct refund permission. |
| Cleaning Staff | Assigned table cleaning and readiness workflow within policy. |
| Technical Administrator | Authorized device, calibration and integration setup. Video and business records require independent grants. |
| Customer | Public resources and explicitly proven reservation, queue or session ownership. |

Authentication candidate is OIDC with short-lived sessions and MFA for privileged staff. If managed passwords are required, use vetted password hashing and secure recovery, with throttling and revocation. Cookie-backed UIs use secure HTTP-only scoped cookies and CSRF controls for mutations. Guest and QR tokens are purpose-bound, opaque, expiring and constrained to their own objects. Local staff auth must define offline role expiry, revocation and clock handling before pilot. Device identities are per branch and revocable.

| Threat or misuse | Control |
| --- | --- |
| Cross-tenant/branch access, escalation, WebSockets and object access | Default deny per action/resource, RLS and scoped indexes, least-privileged worker roles, handshake/subscription authorization and revocation, short-lived store/video grants and audited issuance. Cache keys include permission and scope. |
| SSRF and unsafe camera network access | No cloud endpoint accepts arbitrary URLs for fetching. A dedicated LAN adapter connects only to enrolled endpoints and approved address ranges, protocols and ports. Validate resolution and resolved IPs at connect time, reject redirects to unapproved destinations, use network egress controls and keep management and camera segments isolated. [OWASP SSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) |
| Injection, XSS, uploads and webhook spoofing | Parameterized SQL and typed validation, contextual escaping and CSP, scoped isolated object quarantine and file limits, safe parsing and restricted execution, provider signature and timestamp checks. |
| Credential exposure, component compromise and denial of service | Encrypted secret store and rotation, TLS and encrypted backups, rate/concurrency/size limits, distinct ingress quotas, dependency pinning and vulnerability triage, artifact verification, redacted structured logs. |
| Reservation/payment manipulation and replay | Transaction invariants, scoped idempotency, role-gated state transitions, verified PSP callbacks and reconciliation using amounts/currency and references. |
| Unsafe AI tools, exfiltration and prompt injection | Read-only allowlisted typed tools with server-side permission checks, field-limited outputs, scoped retrieval, no arbitrary instructions/queries or mutation authority. Treat retrieved content as untrusted. Validate and safely render outputs. Audit tool scope, provenance and denial, omitting sensitive text. [OWASP LLM prompt-injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) |

Record security-sensitive config changes, viewing grants/use, privileged access, settlement/refund operations, manual overrides and denied cross-scope access with actor, decision, scope, target, time and safe before/after metadata. Store audit with tamper-resistant controls, retained according to policy. Provide audited correction and deletion or minimization workflows, including deletion from derivative datasets where required, handling records under legal hold and expiring backups according to policy.

## Privacy gates

Before real footage or pilot operations, confirm jurisdiction and venue, lawful collection and purpose, roles of parties, permitted fields/viewers, retention, deletion/access obligations, employee monitoring and consultation requirements, customer notice, camera location and private/restricted areas, cross-border decisions and incident ownership. Set purpose-specific access and retention for raw video, edge buffers, evidence, reports and authorized training assets. Prefer local inference, metadata-only sync, masked areas and redacted review clips. No facial recognition, biometrics, emotion recognition, covert audio or permanent tracking. Never use AI observations alone for disciplinary action. [NIST Privacy Framework](https://www.nist.gov/privacy-framework)
