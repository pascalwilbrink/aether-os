# opa test themis/policies/base (Themis's tests run it too).
package aether.approval_test

import data.aether.approval as approval_policy

org := "01937a40-0000-7000-8000-00000000000a"

project := "01937a40-0000-7000-8000-00000000000c"

pinned := "01937a40-0000-7000-8000-00000000000d"

artifact(kind) := {
	"artifact": {"id": "artifact-1", "kind": kind, "title": "A change", "primary": true, "deliverable_key": null},
	"task": {"id": "task-1", "top_level_task_id": "task-1", "parent_task_id": null, "review_kinds": []},
	"metadata": {
		"organization_id": org,
		"project_id": project,
		"agent_id": "agent-1",
		"agent_version_id": "version-1",
		"policy_set_version_id": null,
		"task_id": "task-1",
		"execution_id": "execution-1",
	},
}

pull_request := object.union(artifact("pull_request"), {"artifact": object.union(
	artifact("pull_request").artifact,
	{"repository": "acme/app", "branch": "aether/task-1", "base_branch": "main"},
)})

index := {
	"v_org": {"organization_id": org, "policy_set_id": "set-org", "version": 1},
	"v_project": {"organization_id": org, "policy_set_id": "set-project", "version": 2},
	"v_01937a4000007000800000000000000d": {"organization_id": org, "policy_set_id": "set-agent", "version": 3},
}

scopes := {
	"organizations": {org: ["v_org"]},
	"projects": {project: ["v_project"]},
}

# A set requiring approval of pull requests against main.
main_needs_approval := {"approval": {"decision": {
	"decision": "require_approval",
	"reason": "Pull requests against main need approval.",
}}}

test_allowed_by_default if {
	approval_policy.decision == {"decision": "allow"} with input as artifact("text")
}

test_a_set_requires_approval if {
	d := approval_policy.decision with input as pull_request
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_project": main_needs_approval}
	d == {
		"decision": "require_approval",
		"reason": "Pull requests against main need approval.",
		"policy_id": "themis:set-project/v2",
	}
}

test_strictest_wins if {
	d := approval_policy.decision with input as pull_request
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {
			"v_org": {"approval": {"decision": {"decision": "audit", "reason": "Watched."}}},
			"v_project": main_needs_approval,
		}
	d.decision == "require_approval"
}

test_pinned_set_applies if {
	d := approval_policy.decision with input as object.union(artifact("text"), {"metadata": object.union(artifact("text").metadata, {"policy_set_version_id": pinned})})
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_01937a4000007000800000000000000d": main_needs_approval}
	d.decision == "require_approval"
	d.policy_id == "themis:set-agent/v3"
}

test_deny_is_not_an_approval_decision if {
	d := approval_policy.decision with input as artifact("text")
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"approval": {"decision": {"decision": "deny"}}}}
	d.decision == "require_approval"
	d.policy_id == "themis:set-org/v1"
	not d.halt
}

test_require_approval_is_only_an_approval_decision if {
	d := data.aether.aps.output.decision with input as {"response": {"role": "assistant", "content": "x"}, "metadata": artifact("text").metadata}
		with data.aether.index as index
		with data.aether.scopes as scopes
		with data.aether.sets as {"v_org": {"output": {"decision": {"decision": "require_approval"}}}}
	d.decision == "deny"
	d.halt == true
}

test_unknown_pin_denies if {
	d := approval_policy.decision with input as object.union(artifact("text"), {"metadata": object.union(artifact("text").metadata, {"policy_set_version_id": "01937a40-0000-7000-8000-0000000000ff"})})
		with data.aether.index as index
		with data.aether.scopes as scopes
	d.decision == "deny"
	d.policy_id == "aether:pin"
}
