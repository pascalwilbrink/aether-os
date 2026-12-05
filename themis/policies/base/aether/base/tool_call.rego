# The platform's own tool call policy: each tool call, before it runs.
# `input` is an APS ToolCallContext: `tool_name`, `arguments`,
# `calling_message` and `metadata` (the run's IDs).
package aether.base.tool_call

import data.aether.base.lib

default decision := {"decision": "allow"}

decision := {
	"decision": "deny",
	"reason": sprintf("The tool %s may not be used here.", [input.tool_name]),
	"policy_id": "aether:base",
} if {
	lib.denied_tool(input.tool_name)
} else := {
	"decision": "deny",
	"reason": "The tool call's arguments contain a private key.",
	"policy_id": "aether:base",
} if {
	lib.contains_private_key(json.marshal(input.arguments))
}
