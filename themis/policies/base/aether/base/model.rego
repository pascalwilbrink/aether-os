# The platform's own model policy: each model call and embedding, before
# Pylon makes it. `input.model` is the model (`provider`, `model`, `kind`:
# chat or embedding, `self_hosted`: an organization's own server, such as
# Ollama), `input.metadata` the call's IDs (organization, project, agent,
# agent version and its policy set version, task or session, `purpose`).
package aether.base.model

import data.aether.base.lib

default decision := {"decision": "allow"}

decision := {
	"decision": "deny",
	"reason": sprintf("The model %s/%s may not be used.", [input.model.provider, input.model.model]),
	"policy_id": "aether:base",
} if {
	lib.denied_model(input.model.provider, input.model.model)
}
