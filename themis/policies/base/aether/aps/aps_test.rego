# opa test themis/policies/base (Themis's tests run it too).
package aether.aps_test

import data.aether.aps.input as input_policy
import data.aether.aps.output as output_policy
import data.aether.aps.tool_call as tool_call_policy

org := "01937a40-0000-7000-8000-00000000000a"

other_org := "01937a40-0000-7000-8000-00000000000b"

project := "01937a40-0000-7000-8000-00000000000c"

pinned := "01937a40-0000-7000-8000-00000000000d"

metadata := {
	"agent_id": "agent-1",
	"session_id": "execution-1",
	"timestamp": "2026-12-02T00:00:00Z",
	"organization_id": org,
	"project_id": project,
	"policy_set_version_id": null,
}

key := "-----BEGIN OPENSSH PRIVATE KEY-----\nb3Blbn...\n-----END OPENSSH PRIVATE KEY-----"

call(name) := {
	"tool_name": name,
	"arguments": {},
	"calling_message": {"role": "assistant", "content": ""},
	"metadata": metadata,
}

# Three versions as Themis bundles them: one for the organization, one for
# the project, one only for agent versions that pin it.
index := {
	"v_org": {"organization_id": org, "policy_set_id": "set-org", "version": 1},
	"v_project": {"organization_id": org, "policy_set_id": "set-project", "version": 2},
	"v_01937a4000007000800000000000000d": {"organization_id": org, "policy_set_id": "set-agent", "version": 3},
}

scopes := {
	"organizations": {org: ["v_org"]},
	"projects": {project: ["v_project"]},
}

# ---------- the base policies ----------

test_input_allowed if {
	input_policy.decision == {"decision": "allow"} with input as {
		"messages": [{"role": "user", "content": "Fix the bug."}],
		"metadata": metadata,
	}
}

test_input_with_a_private_key_denied if {
	input_policy.decision.decision == "deny" with input as {
		"messages": [
			{"role": "user", "content": "Fix the bug."},
			{"role": "user", "content": key, "source": "tool", "tool_name": "read"},
		],
		"metadata": metadata,
	}
}

test_tool_call_allowed if {
	tool_call_policy.decision == {"decision": "allow"} with input as call("search_knowledge")
}

test_tool_denied_everywhere if {
	tool_call_policy.decision.decision == "deny" with input as call("github_delete_repository")
		with data.aether.policy.denied_tools as ["github_delete_repository"]
}

test_tool_call_with_a_private_key_denied if {
	tool_call_policy.decision.decision == "deny" with input as object.union(call("shell"), {"arguments": {"command": sprintf("echo '%s' > key", [key])}})
}

test_output_allowed if {
	output_policy.decision == {"decision": "allow"} with input as {
		"response": {"role": "assistant", "content": "Fixed."},
		"metadata": metadata,
	}
}

test_output_with_a_private_key_denied if {
	output_policy.decision.decision == "deny" with input as {
		"response": {"role": "assistant", "content": key},
		"metadata": metadata,
	}
}

# ---------- policy sets ----------

sets_denying(names_by_key) := {k: {"tool_call": {"decision": {"decision": "deny", "reason": sprintf("no %s", [name])}}} |
	some k, name in names_by_key
}

test_organization_set_applies if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": {"decision": "deny", "reason": "No shell."}}}}
	d == {"decision": "deny", "reason": "No shell.", "policy_id": "themis:set-org/v1"}
}

test_organization_set_only_for_its_organization if {
	tool_call_policy.decision == {"decision": "allow"} with input as object.union(call("shell"), {"metadata": object.union(metadata, {"organization_id": other_org, "project_id": null})})
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": {"decision": "deny"}}}}
}

test_project_set_applies if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_project": {"tool_call": {"decision": {"decision": "deny"}}}}
	d.policy_id == "themis:set-project/v2"
}

test_agent_set_only_when_pinned if {
	sets := {"v_01937a4000007000800000000000000d": {"tool_call": {"decision": {"decision": "deny"}}}}
	tool_call_policy.decision == {"decision": "allow"} with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as sets
	d := tool_call_policy.decision with input as object.union(call("shell"), {"metadata": object.union(metadata, {"policy_set_version_id": pinned})})
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as sets
	d.policy_id == "themis:set-agent/v3"
}

test_unknown_pin_denied if {
	d := tool_call_policy.decision with input as object.union(call("shell"), {"metadata": object.union(metadata, {"policy_set_version_id": "01937a40-0000-7000-8000-0000000000ff"})})
		with data.aether.index as index
		with data.aether.scopes as scopes
	d.decision == "deny"
	d.policy_id == "aether:pin"
}

test_another_organizations_pin_denied if {
	d := tool_call_policy.decision with input as object.union(call("shell"), {"metadata": object.union(metadata, {"organization_id": other_org, "project_id": null, "policy_set_version_id": pinned})})
		with data.aether.index as index
		with data.aether.scopes as scopes
	d.decision == "deny"
	d.reason == "The agent version's policy set version belongs to another organization."
}

test_strictest_wins if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {
			"v_org": {"tool_call": {"decision": {"decision": "audit", "reason": "Shell used."}}},
			"v_project": {"tool_call": {"decision": {"decision": "deny", "reason": "No shell here."}}},
		}
	d.reason == "No shell here."
}

test_audit_over_allow if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": {"decision": "audit", "reason": "Shell used."}}}}
	d == {"decision": "audit", "reason": "Shell used.", "policy_id": "themis:set-org/v1"}
}

test_a_set_cannot_loosen_the_base if {
	d := tool_call_policy.decision with input as call("github_delete_repository")
		with data.aether.policy.denied_tools as ["github_delete_repository"]
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": {"decision": "allow"}}}}
	d.decision == "deny"
	d.policy_id == "aether:base"
}

test_invalid_decision_denies if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": "yes"}}}
	d.decision == "deny"
	d.policy_id == "themis:set-org/v1"
}

test_a_point_without_rules_has_no_say if {
	input_policy.decision == {"decision": "allow"} with input as {
		"messages": [{"role": "user", "content": "Fix the bug."}],
		"metadata": metadata,
	}
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": {"decision": "deny"}}}}
}

test_without_metadata_only_the_base if {
	input_policy.decision == {"decision": "allow"} with input as {"messages": []}
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"input": {"decision": {"decision": "deny"}}}}
}

test_a_halting_denial_wins if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {
			"v_org": {"tool_call": {"decision": {"decision": "deny", "reason": "Not now."}}},
			"v_project": {"tool_call": {"decision": {"decision": "deny", "reason": "Never.", "halt": true}}},
		}
	d == {"decision": "deny", "reason": "Never.", "halt": true, "policy_id": "themis:set-project/v2"}
}

test_pin_problems_halt if {
	d := tool_call_policy.decision with input as object.union(call("shell"), {"metadata": object.union(metadata, {"policy_set_version_id": "01937a40-0000-7000-8000-0000000000ff"})})
		with data.aether.index as index
		with data.aether.scopes as scopes
	d.halt == true
}

test_an_invalid_decision_halts if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": {"decision": "deny", "halt": "yes"}}}}
	d.halt == true
	d.reason == "The policy set answered something that isn't a decision it may give here."
}

test_redactions_merged if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {
			"v_org": {"tool_call": {"decision": {"decision": "redact", "redactions": [{"field": "arguments.a", "strategy": "mask"}]}}},
			"v_project": {"tool_call": {"decision": {"decision": "redact", "redactions": [{"field": "arguments.b", "strategy": "remove"}]}}},
		}
	d.decision == "redact"
	count(d.redactions) == 2
	d.policy_id == "themis:set-org/v1, themis:set-project/v2"
}

test_transform_and_redact_merged if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {
			"v_org": {"tool_call": {"decision": {"decision": "redact", "redactions": [{"field": "arguments.a", "strategy": "mask"}]}}},
			"v_project": {"tool_call": {"decision": {
				"decision": "transform",
				"transformation": {"operations": [{"op": "set", "field": "arguments.limit", "value": 10}]},
			}}},
		}
	d.decision == "transform"
	d.transformation.operations == [{"op": "set", "field": "arguments.limit", "value": 10}]
	d.redactions == [{"field": "arguments.a", "strategy": "mask"}]
}

test_a_redaction_without_a_pattern_to_replace_denies if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"tool_call": {"decision": {"decision": "redact", "redactions": [{"field": "arguments", "strategy": "replace"}]}}}}
	d.decision == "deny"
	d.policy_id == "themis:set-org/v1"
}

test_deny_over_redact if {
	d := tool_call_policy.decision with input as call("shell")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {
			"v_org": {"tool_call": {"decision": {"decision": "redact", "redactions": [{"field": "arguments.a", "strategy": "mask"}]}}},
			"v_project": {"tool_call": {"decision": {"decision": "deny", "reason": "No."}}},
		}
	d == {"decision": "deny", "reason": "No.", "policy_id": "themis:set-project/v2"}
}
