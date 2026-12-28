# Sweety — Engineering Instructions

## Engineering philosophy

- Build software that engineers can understand, maintain and take responsibility for.
- Prefer the simplest correct solution that satisfies the requirements.
- Prioritize correctness, clarity, security and maintainability.
- Keep implementation complexity proportional to the actual problem.
- Production readiness does not require enterprise-scale architecture.
- Do not optimize for artificial line counts, sophistication or test counts.
- Every custom mechanism should have a clear justification over conventional alternatives.

## Requirements and scope

- Follow the accepted requirements and architectural decisions.
- Inspect the existing implementation before making changes.
- Work within the authorized scope and preserve unrelated user changes.
- Resolve routine implementation decisions independently.
- Escalate genuine blockers, conflicting requirements and consequential architectural decisions.
- Prioritize required end-to-end user journeys before optional enhancements.
- Do not introduce speculative features or reopen settled decisions without concrete evidence.

## Code quality

- Write idiomatic, readable TypeScript with meaningful names and explicit control flow.
- Keep functions and modules focused on clear responsibilities.
- Prefer conventional patterns and established library capabilities.
- Introduce abstractions only when they provide demonstrable value.
- Avoid unnecessary wrappers, indirection, duplication and defensive machinery.
- Use comments to explain non-obvious reasoning, constraints and trade-offs rather than restating code.
- Ensure the implementation is understandable to an engineer unfamiliar with the immediate development session.

## Architecture

- Maintain the accepted modular monolith architecture.
- Organize code around meaningful feature boundaries.
- Separate HTTP handling, business logic and database access where appropriate.
- Do not introduce layers solely for architectural appearance.
- Avoid premature generalization, optimization and extensibility.
- Enforce data invariants through database constraints where appropriate, rather than relying exclusively on application checks.
- Introduce dependencies only when their benefits justify their maintenance cost.

## Security and data integrity

- Validate untrusted inputs at appropriate boundaries.
- Enforce authentication, authorization and resource ownership consistently.
- Prevent sensitive information from entering logs rather than attempting to sanitize arbitrary content afterward.
- Never log passwords, tokens, credentials, personal health information or unnecessary personal data.
- Use controlled operational logging with explicit metadata.
- Handle failures predictably without exposing internal details.
- Preserve database integrity and strict environment isolation.
- Do not perform destructive database or infrastructure operations without explicit authorization.

## Testing and verification

- Test observable behavior, business rules, security boundaries and meaningful failure cases.
- Add regression tests for confirmed defects.
- Prefer deterministic tests over probabilistic assertions.
- Avoid tests that unnecessarily couple to implementation details.
- Use real database integration tests where database behavior determines correctness.
- Run applicable typechecks, builds and tests before reporting completion.
- Distinguish actual verification from assumptions and unverified behavior.
- Passing tests alone do not establish correctness or maintainability.

## Development workflow

1. Understand the authorized task and its acceptance criteria.
2. Inspect the relevant existing implementation.
3. Select the simplest suitable approach.
4. Implement the required changes.
5. Review correctness, security and maintainability.
6. Run relevant verification.
7. Report changes, consequential decisions, results and remaining limitations.

Avoid unrelated refactoring and repeated assessment of already accepted work.

## Git and repository hygiene

- Preserve unrelated changes.
- Keep commits coherent, meaningful and appropriately scoped.
- Include relevant tests with implementation changes where practical.
- Do not fabricate development history or artificially split changes.
- Do not stage, commit, push or rewrite history without explicit authorization.
- Never publish secrets, local environment configuration or private recruitment material.

## Definition of completion

Work is complete when it satisfies the accepted requirements, has appropriate verification and remains understandable and maintainable.

Apply the same engineering standards regardless of whether code is written manually or with AI assistance.

Complexity must earn its place.
