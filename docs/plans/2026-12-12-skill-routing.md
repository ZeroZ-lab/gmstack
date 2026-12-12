# Shorter workflows and read-only routing

Keep one execution contract in gm. Playbooks still name the required work, and project extensions keep their step numbers. Keep the existing verification entry points, review requirements, pilot checks and approval rules. Document the fallback when task or skill tools are unavailable.

1. Replay Claude stream JSON through the routing grader. A failed read, a failed show command or a later matching route must not earn a correct first route. Direct requests must still detect attempted routing. Reuse the flow evaluator's tool-result pairing so the two graders agree on success.
2. Centralize host-specific tool instructions in gm, shorten skill descriptions and remove fixed counts for alternatives and debugging hypotheses. Keep reproduction and regression evidence mandatory.
3. Separate diagnosis, standalone review and authorized remediation. Add Chinese examples for similar requests with different outcomes. Verify the resolved playbooks and check independent responses to read-only requests.
4. Run the existing validator and suite. Compare instruction size against v0.7.4 and keep replay results separate from live model evaluations.

The alternative of adding a separate playbook per host would duplicate steps and split extension anchors. Keep one set of playbooks. The routing CLI and the existing case schema stay unchanged.
