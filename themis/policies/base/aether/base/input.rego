# The platform's own input policy: the prompt before every model call.
# `input` is an APS InputContext: `messages` (role, content; tool results as
# `user` messages with `source: "tool"`) and `metadata` (the run's IDs).
package aether.base.input

import data.aether.base.lib

default decision := {"decision": "allow"}

# A private key never goes to a model provider (pasted in a brief, read from
# a file by a tool).
decision := {
	"decision": "deny",
	"reason": "The prompt contains a private key.",
	"policy_id": "aether:base",
} if {
	some message in input.messages
	lib.contains_private_key(message.content)
}
