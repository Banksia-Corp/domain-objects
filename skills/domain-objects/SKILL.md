---
name: domain-objects
description: >-
  Use this skill when modeling TypeScript domain layers with @banksia/domain-objects
  (ValueObject, Entity, AggregateRoot, IDomainEvent, IRepository), enforcing aggregate
  invariants, scaffolding domain modules, or writing unit tests for domain models.
  Do not use for database ORM schema migrations, HTTP controller/router wiring, or
  general TypeScript refactoring unrelated to @banksia/domain-objects.
license: MIT
compatibility: >-
  TypeScript >=5.0 and @banksia/domain-objects; Node.js >=22.0.0 for the scaffolding script.
metadata:
  package: "@banksia/domain-objects"
---

# `@banksia/domain-objects` Skill

Model rich, persistence-independent TypeScript domain layers using the five primitives exported by `@banksia/domain-objects`.

## When to Consult Reference Documentation

Load only the reference file needed for the current task (do not preload all files):

- **Templates, decision trees, or package API signatures**: Read [references/quick-reference.md](./references/quick-reference.md).
- **End-to-end aggregate, repository, or application service examples**: Read [references/ddd-patterns.md](./references/ddd-patterns.md).
- **Unit testing patterns for value objects, entities, aggregates, repositories, or services**: Read [references/testing-examples.md](./references/testing-examples.md).

## Primitives at a Glance

| Primitive          | Purpose                                                | Key Members                                                          |
| ------------------ | ------------------------------------------------------ | -------------------------------------------------------------------- |
| `ValueObject<T>`   | Immutable concept compared by structure                | `protected readonly props: T`, `equals(other?)`                      |
| `Entity<T>`        | Identity-tracked object with lifecycle                 | `get id(): string`, `public props: T`, `equals(other?)`              |
| `AggregateRoot<T>` | Consistency boundary & event hub (`extends Entity<T>`) | `get domainEvents()`, `protected addDomainEvent(e)`, `clearEvents()` |
| `IDomainEvent`     | Contract for recorded state transitions                | `dateTimeOccurred: Date`, `getAggregateId(): string`                 |
| `IRepository<T>`   | Persistence contract for aggregate roots               | `save`, `findById`, `findAll`, `update`, `delete`                    |

## Designing an Aggregate: Workflow

1. **Identify the Aggregate Root** — Choose the entity that owns the transactional boundary (`extends AggregateRoot<Props>`).
2. **Model Value Objects** — Extract validated, immutable concepts (`extends ValueObject<Props>`) with public getters.
3. **Include Child Entities only when needed** — Track internal mutable items (`extends Entity<Props>`) accessed solely through the root.
4. **Enforce Invariants in Methods** — Guard state transitions inside root methods and throw descriptive errors on invalid state.
5. **Record Domain Events** — Call `this.addDomainEvent(...)` with classes implementing `IDomainEvent` (`dateTimeOccurred`, `getAggregateId()`).
6. **Keep Boundaries Explicit** — Reference external aggregates by ID only; define repository interfaces extending `IRepository<T>` in the domain layer and implement persistence in infrastructure.

## Scaffolding Script

Use `scripts/generate-aggregate.mjs` (zero-dependency ESM script) to scaffold a new aggregate module (`value-objects/<kebab>-id.ts`, `events/<kebab>-events.ts`, `repositories/<kebab>-repository.ts`, `<kebab>.ts`, `<kebab>.test.ts`):

```bash
# Preview generated files without writing
node skills/domain-objects/scripts/generate-aggregate.mjs Order --out src/domains/orders --dry-run

# Generate files (add --json for machine-readable output, --force to overwrite)
node skills/domain-objects/scripts/generate-aggregate.mjs Order --out src/domains/orders --json

# Show full CLI usage and flags
node skills/domain-objects/scripts/generate-aggregate.mjs --help
```

- **Exit codes**: `0` success, `1` filesystem error, `2` invalid arguments/flags or non-PascalCase aggregate name, `3` target files already exist without `--force`.

## Gotchas & Failure Modes

1. **`IDomainEvent` shape**: `@banksia/domain-objects` requires `dateTimeOccurred: Date` and `getAggregateId(): string`. Do not assume `occurredAt`, `aggregateId`, or `eventName` exist on `IDomainEvent`.
2. **`ValueObject.props` is `protected readonly`**: External callers (such as repository mappers) cannot read `vo.props`; expose public getters on every `ValueObject` subclass.
3. **Shallow `Object.freeze` & `JSON.stringify` equality**: `ValueObject` freezes only top-level `props` at runtime (`Object.freeze(props)`) and compares instances via `JSON.stringify(this.props)`. Avoid mutating nested objects/arrays and avoid non-JSON-serializable values like `Map`/`Set` or functions inside `ValueObject` props.
4. **`Entity.props` is `public`**: Although `Entity<T>` exposes `public props: T` (useful for repository hydration/serialization), domain mutations from application code should go through explicit methods on the aggregate root.
5. **`AggregateRoot.addDomainEvent` logs via `console.log`**: Every `addDomainEvent` call logs `[Domain Event Created]: <ClassName>` in the base implementation.
6. **ESM scripts in `"type": "module"` repos**: Always run the `.mjs` script (`generate-aggregate.mjs`), never CommonJS `require`.

## Mandatory Verification Loop

After scaffolding or modifying domain objects, always run the project's type-checker and tests before finishing:

1. Type-check (`pnpm exec tsc --noEmit`) to verify `IDomainEvent`, `IRepository<T>`, and `protected props` usage.
2. Run unit tests (`pnpm test` / `vitest run`) to verify invariants, immutability, equality, and domain events.
3. Re-check repository implementations to ensure `clearEvents()` is called only after persistence and event dispatch succeed.
