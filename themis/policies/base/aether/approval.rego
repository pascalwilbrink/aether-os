# The approval decision Hephaestus asks OPA for before an execution's
# artifacts are completed, once per artifact (POST
# /v1/data/aether/approval/decision, docs/policies.md, Approvals): the
# strictest of the base policy's and the applicable policy sets' (the same
# dispatcher as APS's points, decide.rego). Sets answer it with
# data.policy.approval.decision: allow, audit or require_approval (with a
# reason). Policy only adds to what the task requires (its
# `review.artifactKinds`), never takes away.
package aether.approval

import data.aether.aps.decide

decision := decide.combine("approval", data.aether.base.approval.decision)
