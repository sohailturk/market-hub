# ADR-0007: S3-compatible object storage through `StoragePort`

## Status

Accepted by project source — fixed by `markethub-mentor-prompt.md` ("Stack (pinned choices)", "Ports and adapters"). Recorded in M0.

**Date:** 2026-12-14
**Sources:** `markethub-mentor-prompt.md` § "Stack (pinned choices)", § "Ports and adapters", § "Roadmap" (M5); `docs/prd.md` § 4; `docs/user-stories.md` US-06; `docs/erd.md` § "Catalog and files"; `AGENTS.md` § 6, § 8.
**Related open questions:** none of the `OPEN-SM-*` items apply. `FileAsset` status (`PENDING`, `VALIDATED`, `REJECTED`) is not one of the six state machines covered by `docs/state-machines.md`.

## Context

Merchants upload product images. The requirement is not just storage; it is validated storage:

- the upload is initiated with a presigned POST to an S3-compatible store, and a `FileAsset` is recorded as `PENDING` with the owner's `merchant_id` (US-06);
- the worker inspects the file's magic bytes; a real image becomes `VALIDATED` and image variants are generated with `sharp`; a renamed executable becomes `REJECTED` and cannot be attached to a product (US-06);
- only a `VALIDATED` file owned by the acting merchant can be attached as a `ProductImage`, and another merchant's file cannot be attached (US-06);
- the cloud swap must be configuration, not a rewrite: "StoragePort (SeaweedFS to S3)" (mentor prompt § "Ports and adapters");
- V1 infrastructure uses SeaweedFS's S3 API, with `@aws-sdk/client-s3` and presigned POST, `file-type` for magic-byte detection and `sharp` for variants.

Files are merchant-owned data. `FileAsset` carries `merchant_id` and `created_by`, and the attach step is a tenant boundary that must be enforced like any other (ADR-0003).

## Decision

1. All object-storage access goes through `StoragePort`. Modules never call an S3 SDK, a bucket name or a presigned-URL builder directly.
2. The V1 adapter is SeaweedFS's S3 API, using `@aws-sdk/client-s3` with presigned POST. Moving to AWS S3 or another compatible store is an adapter and configuration change, not a change to callers.
3. Uploads go from the browser to the object store using the presigned POST. File bytes do not pass through the API process.
4. File registration: The API creates a FileAsset with status PENDING and its merchant ownership, bucket, object key, declared content type, size limit and creator before issuing the presigned POST. The upload is authorized only after the database record is successfully created. The worker later verifies the actual object and its contents.
5. Validation happens in the worker (ADR-0001, ADR-0005): magic-byte inspection decides `VALIDATED` or `REJECTED`, and `sharp` generates the image variants recorded in `FileAsset.variants`.
6. Only a `VALIDATED` asset belonging to the caller's merchant can be attached as a `ProductImage`, and a merchant-owned asset used as the merchant's logo must belong to the same merchant. Content type stated by the client is never trusted over the detected type. V1 defines no platform-owned asset exception.
7. `REJECTED` is terminal under currently approved V1 flows: a `REJECTED` file cannot be attached or promoted. Re-validation is not currently approved and remains OPEN-STORAGE-5.

## Alternatives considered

The sources do not record a formal alternatives evaluation; the rejected options below follow from the constraints the sources state.

- **Local disk volume instead of an S3-compatible store.** Rejected: no presigned POST, no clean path to a cloud swap, and the pinned infrastructure is SeaweedFS's S3 API.
- **Storing file bytes in PostgreSQL.** Rejected: bloats the database, complicates backup and restore, and does not match the pinned design.
- **Proxying uploads through the API.** Rejected: the specification names presigned POST, and streaming large uploads through the API adds memory, timeout and abuse surface.
- **Trusting the filename extension or client-declared content type.** Rejected explicitly by US-06, which requires magic-byte validation and rejection of renamed executables.
- **Calling the AWS SDK directly from the catalog module.** Rejected: the port exists so the provider can be swapped by configuration.
- **Generating variants in the API request.** Rejected: variant generation is worker work, and doing it inline makes upload latency depend on `sharp`.

## Consequences and trade-offs

**Benefits**

- Untrusted bytes land in the object store, not in the application process, and the API stays stateless with respect to files.
- The store is swappable by adapter configuration, which is the stated deployment story.
- Magic-byte validation is a real gate: a file that claims to be an image but is not never reaches the storefront.
- Ownership checks keep one merchant's files out of another merchant's products.

**Costs and constraints**

- Validation is asynchronous, so there is a window where an uploaded object exists but is not yet usable. The UI and any "attach image" flow must handle `PENDING`.
- The bucket receives bytes before they are validated. If the bucket or its objects are publicly readable, an attacker can host content on the platform's domain. Bucket policy, object-key layout and whether pending objects are private are not specified (OPEN-STORAGE-1).
- Orphaned objects are expected: abandoned uploads, `REJECTED` files and replaced images all leave bytes behind. No cleanup policy is specified (OPEN-STORAGE-2).
- Presigned POST policies must constrain size, content type and key. The exact policy constraints are not specified (OPEN-STORAGE-3), and a loose policy is a cost and abuse risk.
- `sharp` is a native dependency with its own upgrade and image-decoder security surface.
- The port must be narrow enough to be implementable on both SeaweedFS and S3. Anything provider-specific in the port would break the swap.
- Variant specifications (sizes, formats, quality) are recorded in `FileAsset.variants` but not defined in the sources (OPEN-STORAGE-4).

## Open items

| ID | Question | Why it matters |
|---|---|---|
| OPEN-STORAGE-1 | What is the bucket policy and object-key layout, and are `PENDING`/`REJECTED` objects private? | The validation gate is meaningless if unvalidated bytes are publicly readable or served from the platform origin. |
| OPEN-STORAGE-2 | When and by what process are abandoned, rejected and replaced objects deleted? | Storage grows without bound and may retain data the platform should not keep. |
| OPEN-STORAGE-3 | What size, content-type and key constraints does the presigned POST policy enforce, and what is the maximum upload size? | A permissive policy is a direct abuse and cost vector. |
| OPEN-STORAGE-4 | Which image variants are generated (sizes, formats, quality), and how are they addressed and served? | The ERD stores variants as JSON but the sources do not define them. |
| OPEN-STORAGE-5 | Are `REJECTED` assets ever re-validated or deleted, and what does the merchant see? | US-06 stops at "cannot be attached"; recovery is a product decision. |
