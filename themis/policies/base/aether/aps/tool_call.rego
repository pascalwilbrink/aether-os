# APS tool call interception: the one decision Hephaestus asks OPA for
# (POST /v1/data/aether/aps/tool_call/decision, docs/policies.md): the strictest
# of the base policy's and the applicable policy sets' (decide.rego).
package aether.aps.tool_call

import data.aether.aps.decide

decision := decide.combine("tool_call", data.aether.base.tool_call.decision)
