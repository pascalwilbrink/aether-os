# APS tool call interception: each tool call, before it runs
# (docs/policies.md). `input` is an APS ToolCallContext: `tool_name`,
# `arguments`, `calling_message` and `metadata` (the run's IDs).
package aether.aps.tool_call

import data.aether.aps.lib

default decision := {"decision": "allow"}

decision := {
	"decision": "deny",
	"reason": sprintf("The tool %s may not be used here.", [input.tool_name]),
} if {
	lib.denied_tool(input.tool_name)
} else := {
	"decision": "deny",
	"reason": sprintf("The tool %s may not be used in this organization.", [input.tool_name]),
} if {
	lib.denied_in_organization(input.tool_name, input.metadata)
} else := {
	"decision": "deny",
	"reason": "The tool call's arguments contain a private key.",
} if {
	lib.contains_private_key(json.marshal(input.arguments))
}
