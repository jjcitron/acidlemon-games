Read AGENTS.md first. It is the handover file for this repo.
Before any work, check the signed-in account and org (`claude auth status`); stop if it is not the right one for this job (AGENTS.md).
Subagents on other models are fine; they count against those tools' caps, and the final verifier is a different model from the builder.
