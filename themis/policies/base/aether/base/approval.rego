# The platform's own approval policy: no artifact needs approval because of
# it (the task's `review.artifactKinds` and the organizations' policy sets
# decide). `input.artifact` is the artifact (`id`, `kind`, `title`,
# `primary`, `deliverable_key`, and for a `pull_request` its `repository`,
# `branch` and `base_branch`), `input.task` the task (`review_kinds`, what it
# already requires), `input.metadata` the run's IDs.
package aether.base.approval

default decision := {"decision": "allow"}
