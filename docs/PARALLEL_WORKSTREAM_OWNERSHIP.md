# Parallel workstream ownership — 19 December 2026

The clean web worktree is /home/mughees-haider/hotel-web, branch phase7.5/web-first at 51700ce. The other worktree is /home/mughees-haider/hoteldataset/POS-System-, branch phase8a2/expansion at 6201073, with edits to datasets/ssds/cli.py and openimages.py. Read-only inspection used git history, changed-file summaries, Phase 8A checkpoint, quality/release and readiness documentation. No dataset files or credentials were copied.

| Claude-owned activity | Observed status |
|---|---|
| Open Images and LVIS acquisition | LVIS overlay reported verified (2,416 images). Open Images download/ingestion incomplete at checkpoint; active edits in adapter. |
| Normalization and coverage | LVIS federated coverage implemented; Open Images v2 coverage and release validation pending. |
| Restaurant scene filtering | Scene v2 implemented in 3e694df; evaluation pending in checkpoint. |
| Human-label comparison | Metrics and scene agreement code implemented; independent human-reviewed evaluation blocked. |
| Annotation benchmarks | Bounded, license-gated harness implemented; full benchmark pending. |
| WBF and NMS | Implemented in 3e694df; release QA pending. |
| Evaluation metrics | Hand-derived tests reported passed in checkpoint. |
| Spatial association | Synthetic study reported, posture oracle upper bound 96.0–96.4% CI; temporal study pending. |
| Synthetic dataset and temporal expansion | Tracking v2 implemented, 6201073 corrects three zero-visibility sliver cases; final release QA pending. |
| Operational scenarios | Simulation v2 contract validation implemented in 7b9b1f7. |
| Review restructuring and UI | Tiers, shard assignment, adjudication and local review UI implemented in 223e696; human review remains pending. |
| Release QA | ssds-0.1.1 governance patch reported audited; 0.2.0 not yet evidenced. |
| Phase 8B | Blocked pending reviewed venue data, hardware/budget and explicit training authorization. |

Codex owns Phase 7.5 browser integration, browser security, verification, desktop compatibility investigation and future commercial boundaries. Backend and event contracts, physical layout identity, observations and tenant/branch semantics are shared dependencies. Phase 0–7 backend verification was reported passed at 51700ce; desktop runtime remains blocked historically. No merges, camera access, model training, production migration, deployment or pushes are authorized.

Host snapshot: 37 GiB free, 8.8 GiB available RAM, 8 logical CPUs. Claude's checkpoint reserves 15 GB disk. Port inventory via ss was denied by sandbox; /proc/net/tcp showed no listeners visible in the sandbox namespace. Use disposable dynamic ports and guarded PostgreSQL clusters.

Final read-only observation: phase8a2/expansion at 1f2b009, clean when inspected. The branch had advanced its independent scene, release and QA work. No changes were made in that worktree by Codex. The web worktree retained approximately 34 GiB free disk at final inspection.
