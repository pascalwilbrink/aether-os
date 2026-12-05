# APS output interception: the one decision Hephaestus asks OPA for
# (POST /v1/data/aether/aps/output/decision, docs/policies.md): the strictest
# of the base policy's and the applicable policy sets' (decide.rego).
package aether.aps.output

import data.aether.aps.decide

decision := decide.combine("output", data.aether.base.output.decision)
