# Files (Loculus)

Status: first form built (`../loculus`): files per project, uploaded and downloaded with signed URLs, stored in S3-compatible storage. File artifacts use it: agents submit files from their sandboxes (Hephaestus), downloaded and previewed on the task page (Iris), and tasks start from files uploaded in Iris (`inputFiles`, copied into the agent's sandbox). Uploads (declaring, a new upload, completing) are refused in a suspended organization or archived project (Loculus asks Polis), and files never completed are deleted after `PENDING_FILE_TTL_HOURS` (24), with whatever was uploaded for them. Not yet: retention and deleting a task's files with it (`tasks.md`), events.

Loculus (Latin: a small compartment or niche) keeps Aether-os's files: what agents produce (file artifacts), and later what people upload (task inputs, documents). It holds each file's metadata and issues **signed URLs**; the bytes go straight between the client and the storage and never pass through Loculus or any other service (`../CLAUDE.md`, How the pieces fit).

## Decisions

| Topic | Decision |
|---|---|
| Storage | Any **S3-compatible** object store, through the S3 API (AWS SDK v3): AWS S3 or any other in production, [RustFS](https://rustfs.com) locally (`../docker-compose.yml`). One bucket for Aether-os. |
| Metadata | Loculus's own Postgres database (`files`), like every service. The bucket only holds bytes. |
| Ownership | A file belongs to one **project** of one organization (routes under `/v1/organizations/{organizationId}/projects/{projectId}/files`), or to the **organization** itself (`/v1/organizations/{organizationId}/files`), for platform services only (`files:manage`, `identity.md`): a service that keeps the organization's files checks the person's access itself, as Episteme does for its attachments. |
| Object keys | `orgs/{organizationId}/projects/{projectId}/files/{fileId}` (an organization's own: `orgs/{organizationId}/files/{fileId}`): Loculus's own IDs, never a file name, so a name can't reach outside its prefix. The name is metadata. |
| References | Other services keep the **file ID** (and Loculus keeps the object key), never a signed URL: URLs expire, so a fresh one is asked for when the file is needed. |
| Permissions | `file:read` (every project role) and `file:write` (admin, approver, editor; `identity.md`). A task token is a service account's with a project role, so tasks upload and read their project's files with it. |
| Integrity | A file is declared before it's uploaded: name, content type, size and SHA-256. The upload URL is signed **with** the size, type and checksum, so the storage refuses any other bytes, and completing the upload checks what the storage holds against the declaration. |
| Downloads | Always as an attachment (`Content-Disposition: attachment`, with the file's name). Files are never served inline from the storage's origin: an agent's HTML or SVG would run there. Previews are Iris's job. |
| Limits | `FILE_MAX_BYTES` per file (100 MiB by default). Larger files, multipart uploads and resumable uploads later. |

## Uploading

1. `POST …/files` with `fileName`, `contentType`, `sizeBytes` and `sha256` (hex): the file is recorded `pending`, and the answer has an **upload**: a `PUT` URL, the headers to send with it (`content-type` and `x-amz-checksum-sha256`), and when it expires (`UPLOAD_URL_TTL_SECONDS`, 15 minutes).
2. The client `PUT`s the bytes to that URL, with those headers. The storage refuses another size, type or checksum.
3. `POST …/files/{fileId}/complete`: Loculus asks the storage for the object and compares its size and checksum with the declaration. If they match, the file is `available` (idempotent); if the object isn't there or differs, `FILE_UPLOAD_INCOMPLETE` (409) and it stays `pending`, so the client can upload again until the URL expires (a new one comes from `GET …/files/{fileId}/upload`).

Only `available` files can be downloaded.

## Reading and deleting

- `GET …/files` (newest first, `?status=`, cursor pagination) and `GET …/files/{fileId}`: the metadata.
- `GET …/files/{fileId}/download`: a signed `GET` URL (`DOWNLOAD_URL_TTL_SECONDS`, 5 minutes), as an attachment with the file's name. A file still `pending` is `FILE_NOT_AVAILABLE` (409).
- `DELETE …/files/{fileId}`: removes the object and the file (idempotent, `204`). Whoever references it then gets a 404 for it.

## Who uses it

- **Episteme:** files attached to a knowledge version are the organization's own files, declared, completed, signed for download and deleted with Episteme's token (`files:manage`), after it checked the person may edit or read the resource; the browser uploads straight to the signed `PUT`. A file no version refers to any more is deleted (`../episteme/CLAUDE.md`, Governance over time).
- **Hephaestus, inputs:** a task's `inputFiles` (file IDs of its project) are read with the task's token when it runs (each checked against the SHA-256 Loculus recorded, at most `TASK_FILE_MAX_BYTES`) and copied into its sandbox's `/workspace/inputs` (through `exec`; the sandbox still has no network); the prompt lists them as data. A file that's gone, not uploaded or too large fails the execution without retrying; Loculus not answering is retried. A version without a sandbox can't take them (the execution fails, saying so).
- **Hephaestus:** the agent submits a file from its sandbox (`submit_file`, a path); Hephaestus reads it out of the sandbox (the sandbox has no network and never sees a URL), uploads it with the task's token (declare, `PUT`, complete) and records a `file` artifact with the file's ID (`tasks.md`, Artifacts). At most `TASK_FILE_MAX_BYTES` (25 MiB) per file; without `LOCULUS_URL` agents have no `submit_file`.
- **Iris:** file artifacts on the task page, with **Download** (`/orgs/{org}/projects/{project}/files/{fileId}/download`: a fresh signed URL from Loculus with the person's own token, then a redirect) and a preview: images through that route, text, and HTML in a sandboxed frame (an opaque origin with scripts only, and a Content-Security-Policy that loads nothing from outside), so an agent's page is never served from Iris's or the storage's origin as a page of its own. Uploads: a new task's files (the new-task form) go to Loculus with the person's own token, through the form's Server Function, before the task is created with their IDs.
