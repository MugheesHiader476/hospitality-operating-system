# Licensing architecture preparation — future Phase 13

The future cloud licensing domain should track organizations, properties, branches, appliance identities, subscriptions, entitlement revisions, enabled features, table/camera capacity, activations, renewal, expiry, grace, revocation, hardware replacement and append-only audited decisions. Entitlement policy requires commercial owner review; no license enforcement is active.

## Proposed license envelope

A canonical, versioned signed document contains the license ID, organization/property/branch identifiers, appliance public key thumbprint, feature and capacity entitlements, policy revision, issue/not-before/expiry time, configured offline grace bounds and signing key ID. The company-controlled signing service signs the canonical bytes using an approved asymmetric scheme. A pinned public verification key or signed key rotation chain ships with the appliance; private signing keys remain in protected company custody. Verification checks signature, identity binding, expiration, policy version and permitted clock variance. Test algorithm selection and canonical encoding against tampering and key rotation before deployment.

The appliance generates its own device key, uses a TPM-backed non-exportable key where supported, and proves possession during enrollment. Replacement requires authenticated support approval, revoke/fence old appliance, audited key rotation, license reissue and restore with validated customer data. Avoid dependence on a single serial or MAC address. Establish degraded behavior and rollback policy before rollout.

License grace policy must support bounded local continuity during cloud outage. Enforcement should preserve active transactions, data integrity, safe settlement, backup and authorized customer export. Expired entitlements may restrict future optional feature activation according to agreed policy; no destructive mechanisms or retroactive alteration of confirmed operational records. Offline grace duration, revocation lag, capacity rules, renewal and legal terms are owner decisions.
