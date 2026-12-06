# opa test themis/policies/base (Themis's tests run it too).
package aether.model_test

import data.aether.model as model_policy

org := "01937a40-0000-7000-8000-00000000000a"

project := "01937a40-0000-7000-8000-00000000000c"

pinned := "01937a40-0000-7000-8000-00000000000d"

call(provider, model) := {
	"model": {"provider": provider, "model": model, "kind": "chat", "self_hosted": false},
	"metadata": {
		"organization_id": org,
		"project_id": project,
		"agent_id": "agent-1",
		"agent_version_id": "version-1",
		"policy_set_version_id": null,
		"purpose": "agent",
	},
}

index := {
	"v_org": {"organization_id": org, "policy_set_id": "set-org", "version": 1},
	"v_project": {"organization_id": org, "policy_set_id": "set-project", "version": 2},
	"v_01937a4000007000800000000000000d": {"organization_id": org, "policy_set_id": "set-agent", "version": 3},
}

scopes := {
	"organizations": {org: ["v_org"]},
	"projects": {project: ["v_project"]},
}

test_allowed_by_default if {
	model_policy.decision == {"decision": "allow"} with input as call("anthropic", "claude-x")
}

test_denied_model if {
	d := model_policy.decision with input as call("openai", "gpt-x")
		with data.aether.policy.denied_models as ["openai/gpt-x"]
	d.decision == "deny"
	d.policy_id == "aether:base"
	d.reason == "The model openai/gpt-x may not be used."
}

test_denied_provider if {
	d := model_policy.decision with input as call("openai", "gpt-y")
		with data.aether.policy.denied_models as ["openai/*"]
	d.decision == "deny"
}

test_other_models_allowed if {
	model_policy.decision == {"decision": "allow"} with input as call("anthropic", "claude-x")
		with data.aether.policy.denied_models as ["openai/*"]
}

test_project_set_denies if {
	d := model_policy.decision with input as call("openai", "gpt-x")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_project": {"model": {"decision": {"decision": "deny", "reason": "EU models only."}}}}
	d == {"decision": "deny", "reason": "EU models only.", "policy_id": "themis:set-project/v2"}
}

test_pinned_set_applies if {
	sets := {"v_01937a4000007000800000000000000d": {"model": {"decision": {"decision": "audit", "reason": "Watched."}}}}
	model_policy.decision == {"decision": "allow"} with input as call("openai", "gpt-x")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as sets
	d := model_policy.decision with input as object.union(call("openai", "gpt-x"), {"metadata": object.union(call("openai", "gpt-x").metadata, {"policy_set_version_id": pinned})})
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as sets
	d == {"decision": "audit", "reason": "Watched.", "policy_id": "themis:set-agent/v3"}
}

test_redact_is_not_a_model_decision if {
	d := model_policy.decision with input as call("openai", "gpt-x")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"model": {"decision": {"decision": "redact", "redactions": [{"field": "model.model", "strategy": "mask"}]}}}}
	d.decision == "deny"
	d.policy_id == "themis:set-org/v1"
}

test_a_set_cannot_loosen_the_base if {
	d := model_policy.decision with input as call("openai", "gpt-x")
		with data.aether.policy.denied_models as ["openai/gpt-x"]
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"model": {"decision": {"decision": "allow"}}}}
	d.policy_id == "aether:base"
}
