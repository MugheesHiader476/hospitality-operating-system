# Dataset privacy policy (Phase 8A)

## Scope and principles
- These rules apply to every asset handled by the dataset pipeline: public images, synthetic assets, and future authorised recordings.
- Data minimisation is the default. Only the anonymous operational information needed for a stated purpose is kept.

## Prohibited (enforced by design and review)
- **Recognition:** facial recognition, face embeddings, re-identification across sessions, biometric identification, emotion recognition, and demographic inference (age, gender, ethnicity).
- **Audio:** covert audio. Audio capture is never accepted: the recording schema has `audio: const false`.
- **Tracking:** permanent individual tracking. Track ids are scoped to one clip, or to one synchronised multi-camera window, and are never linked to a POS guest record.
- **Unauthorised sources:** scraping social media, image search or video platforms without rights; unauthorised CCTV; bypassing authentication, paywalls or platform restrictions.
- **Publishing:** making review pages, previews or galleries public. They contain identifiable people from public datasets and stay local.

## Public datasets (COCO 2017)
- **Licences:** only images whose per-image licence is in the commercial-candidate pool are downloaded and released. Attribution (Flickr URL and licence) is kept per sample.
- **What the licences don't cover:** CC licences do not grant publicity or personality rights of identifiable people. This is why COCO is "approved with restrictions", not plain approved.
- **No identity labels:** the pipeline derives no identity attribute. Faces are not detected, cropped or embedded. Person keypoints include the facial points nose, eyes and ears; they are used only for posture geometry.

## Synthetic data
- **Images:** stylised geometric people with no likeness of real persons.
- **Operations:** contacts are `example.invalid` addresses and zero-prefixed numbers.
- **Never production:** synthetic data is never inserted into a production database.

## Future authorised recordings (Phase 9+)
An import is refused unless its manifest (`datasets/schemas/recording_session.schema.json`) contains all of the following:
- `authorization` with a reference, approver, timestamp, scope, purpose and `signage_confirmed: true`;
- a `retention` policy reference and a `delete_after` date in the future;
- tenant, branch, camera, layout version and calibration version;
- per-file sha256 checksums that match.

Imported frames go to `quarantine/recordings/` with status `review_pending`. Further rules:
- Retention periods are an owner and legal decision. None is invented here.
- Deletion must cascade to derived frames, labels and releases. Releases record lineage to make this traceable.
- Model retraining obligations after a deletion request are a Phase 8B+ governance item.

## Access and storage
- Data lives under `hoteldataset/data/` on the workstation, outside git. Nothing is uploaded to external services.
- Credentials (for example the Kaggle token present on the workstation) are never read into logs, manifests or source control. That token was not used.
