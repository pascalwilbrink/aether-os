# The platform's own output policy: the text a model wrote, after every
# model call. `input` is an APS OutputContext: `response` (role `assistant`,
# content) and `metadata` (the run's IDs).
package aether.base.output

import data.aether.base.lib

default decision := {"decision": "allow"}

decision := {
	"decision": "deny",
	"reason": "The answer contains a private key.",
	"policy_id": "aether:base",
} if {
	lib.contains_private_key(input.response.content)
}
