# The model decision Pylon asks OPA for before every model call and
# embedding (POST /v1/data/aether/model/decision, docs/policies.md, Models):
# the strictest of the base policy's and the applicable policy sets' (the
# same dispatcher as APS's points, decide.rego). Sets answer it with
# data.policy.model.decision: allow, audit or deny.
package aether.model

import data.aether.aps.decide

decision := decide.combine("model", data.aether.base.model.decision)
