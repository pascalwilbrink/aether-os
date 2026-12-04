# APS output interception: the text a model wrote, after every model call
# (docs/policies.md). `input` is an APS OutputContext: `response` (role
# `assistant`, content) and `metadata` (the run's IDs).
package aether.aps.output

import data.aether.aps.lib

default decision := {"decision": "allow"}

decision := {
	"decision": "deny",
	"reason": "The answer contains a private key.",
} if {
	lib.contains_private_key(input.response.content)
}
