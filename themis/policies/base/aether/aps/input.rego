# APS input interception: the one decision Hephaestus asks OPA for
# (POST /v1/data/aether/aps/input/decision, docs/policies.md): the strictest
# of the base policy's and the applicable policy sets' (decide.rego).
package aether.aps.input

import data.aether.aps.decide

decision := decide.combine("input", data.aether.base.input.decision)
