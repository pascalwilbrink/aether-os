# opa test infra/opa/policies
package aether.aps_test

import data.aether.aps.input as input_policy
import data.aether.aps.output as output_policy
import data.aether.aps.tool_call as tool_call_policy

metadata := {
	"agent_id": "agent-1",
	"session_id": "execution-1",
	"timestamp": "2026-12-02T00:00:00Z",
	"organization_id": "org-1",
}

key := "-----BEGIN OPENSSH PRIVATE KEY-----\nb3Blbn...\n-----END OPENSSH PRIVATE KEY-----"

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
	tool_call_policy.decision == {"decision": "allow"} with input as {
		"tool_name": "search_knowledge",
		"arguments": {"query": "conventions"},
		"calling_message": {"role": "assistant", "content": ""},
		"metadata": metadata,
	}
}

test_tool_denied_everywhere if {
	tool_call_policy.decision.decision == "deny" with input as {
		"tool_name": "github_delete_repository",
		"arguments": {},
		"calling_message": {"role": "assistant", "content": ""},
		"metadata": metadata,
	}
		with data.aether.policy.denied_tools as ["github_delete_repository"]
}

test_tool_denied_in_one_organization if {
	call := {
		"tool_name": "github_delete_repository",
		"arguments": {},
		"calling_message": {"role": "assistant", "content": ""},
		"metadata": metadata,
	}
	organizations := {"org-1": {"denied_tools": ["github_delete_repository"]}}
	tool_call_policy.decision.decision == "deny" with input as call
		with data.aether.policy.organizations as organizations
	tool_call_policy.decision.decision == "allow" with input as object.union(call, {"metadata": object.union(metadata, {"organization_id": "org-2"})})
		with data.aether.policy.organizations as organizations
}

test_tool_call_with_a_private_key_denied if {
	tool_call_policy.decision.decision == "deny" with input as {
		"tool_name": "shell",
		"arguments": {"command": sprintf("echo '%s' > key", [key])},
		"calling_message": {"role": "assistant", "content": ""},
		"metadata": metadata,
	}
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
