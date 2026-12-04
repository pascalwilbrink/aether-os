# APS input interception: the prompt before every model call
# (docs/policies.md). `input` is an APS InputContext: `messages` (role,
# content; tool results as `user` messages with `source: "tool"`) and
# `metadata` (the run's IDs).
package aether.aps.input

import data.aether.aps.lib

default decision := {"decision": "allow"}

# A private key never goes to a model provider (pasted in a brief, read from
# a file by a tool).
decision := {
	"decision": "deny",
	"reason": "The prompt contains a private key.",
} if {
	some message in input.messages
	lib.contains_private_key(message.content)
}
