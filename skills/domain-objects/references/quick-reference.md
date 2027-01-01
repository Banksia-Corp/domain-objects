# `@banksia/domain-objects` Quick Reference

## Contents

- [Core Primitives at a Glance](#core-primitives-at-a-glance)
- [Code Patterns](#code-patterns)
- [Decision Tree: Which Building Block?](#decision-tree-which-building-block)
- [Aggregate Boundary Rules](#aggregate-boundary-rules)
- [Common Mistakes](#common-mistakes)
- [Recommended Directory & Export Layout](#recommended-directory--export-layout)

---

## Core Primitives at a Glance

| Primitive              | Identity?     | Mutable?                    | Equality                      | Key API                                                        |
| ---------------------- | ------------- | --------------------------- | ----------------------------- | -------------------------------------------------------------- |
| **`ValueObject<T>`**   | No            | Immutable (`Object.freeze`) | Structural (`JSON.stringify`) | `protected readonly props: T`, `equals(other?)`                |
| **`Entity<T>`**        | Yes (`_id`)   | Props mutable, ID immutable | Identity (`_id`)              | `get id(): string`, `public props: T`, `equals(other?)`        |
| **`AggregateRoot<T>`** | Yes (`_id`)   | Props mutable, ID immutable | Identity (`_id`)              | `domainEvents`, `protected addDomainEvent(e)`, `clearEvents()` |
| **`IDomainEvent`**     | Aggregate ref | Immutable record            | N/A                           | `dateTimeOccurred: Date`, `getAggregateId(): string`           |
| **`IRepository<T>`**   | N/A           | N/A                         | N/A                           | `save`, `findById`, `findAll`, `update`, `delete`              |

---

## Code Patterns

### Value Object

```ts
import { ValueObject } from "@banksia/domain-objects";

export class Email extends ValueObject<{ value: string }> {
  constructor(rawEmail: string) {
    const normalized = rawEmail.trim().toLowerCase();
    if (!normalized.includes("@")) {
      throw new Error("Invalid email");
    }
    super({ value: normalized });
  }

  get value(): string {
    return this.props.value;
  }
}

const email1 = new Email("user@example.com");
const email2 = new Email("USER@example.com");
email1.equals(email2); // true (structural equality)
```

### Entity

```ts
import { Entity } from "@banksia/domain-objects";

export interface UserProps {
  name: string;
  email: string;
}

export class User extends Entity<UserProps> {
  get name(): string {
    return this.props.name;
  }

  get email(): string {
    return this.props.email;
  }

  public changeName(newName: string): void {
    if (!newName.trim()) {
      throw new Error("Name cannot be empty");
    }
    this.props.name = newName;
  }
}

const user1 = new User({ name: "Alice", email: "alice@example.com" }, "user-1");
const user2 = new User({ name: "Bob", email: "bob@example.com" }, "user-1");
user1.equals(user2); // true (same ID)
```

### Domain Event

```ts
import type { IDomainEvent } from "@banksia/domain-objects";

export class OrderShippedEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly orderId: string,
    public readonly shippingDate: Date,
  ) {
    this.dateTimeOccurred = new Date();
  }

  public getAggregateId(): string {
    return this.orderId;
  }
}
```

### Aggregate Root

```ts
import { AggregateRoot, type IDomainEvent } from "@banksia/domain-objects";

export class OrderConfirmedEvent implements IDomainEvent {
  public readonly dateTimeOccurred = new Date();

  constructor(public readonly orderId: string) {}

  public getAggregateId(): string {
    return this.orderId;
  }
}

export interface OrderProps {
  status: "pending" | "confirmed" | "shipped";
}

export class Order extends AggregateRoot<OrderProps> {
  public confirm(): void {
    if (this.props.status !== "pending") {
      throw new Error("Only pending orders can be confirmed");
    }
    this.props.status = "confirmed";
    this.addDomainEvent(new OrderConfirmedEvent(this.id));
  }
}

const order = new Order({ status: "pending" }, "order-1");
order.confirm();
order.domainEvents; // [OrderConfirmedEvent]
order.clearEvents(); // []
```

### Repository (`IRepository<T>`)

```ts
import type { IRepository } from "@banksia/domain-objects";
import type { Order } from "./order";

export interface IOrderRepository extends IRepository<Order> {
  findByCustomerId(customerId: string): Promise<Order[]>;
}
```

Application service flow:

```ts
await orderRepository.save(order);
await eventBus.publishAll(order.domainEvents);
order.clearEvents();
```

---

## Decision Tree: Which Building Block?

```text
Does it have a persistent unique identity across its lifecycle?
├─ NO  -> Immutable and compared by property values -> ValueObject<T>
└─ YES -> Entry point to an aggregate boundary?
          ├─ YES -> AggregateRoot<T> (manages invariants & domainEvents)
          └─ NO  -> Internal entity accessed only via its root -> Entity<T>
```

---

## Aggregate Boundary Rules

- **Inside boundary**: Mutate child entities and value objects exclusively through Aggregate Root methods; enforce multi-object invariants there; record `IDomainEvent` instances via `this.addDomainEvent(...)`.
- **Across boundaries**: Reference other aggregates by ID only; coordinate cross-aggregate side effects asynchronously via dispatched domain events; load and save only Aggregate Roots through `IRepository<T>`.

---

## Common Mistakes

| Mistake                                            | Problem                                               | Fix                                                                     |
| -------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| Accessing `vo.props` externally                    | `ValueObject.props` is `protected` (TS compile error) | Expose public getters on `ValueObject` subclasses                       |
| Using `occurredAt` / `eventName` on events         | Fails `IDomainEvent` contract                         | Implement `dateTimeOccurred: Date` and `getAggregateId(): string`       |
| Bypassing `IRepository<T>`                         | Drift across repositories                             | Implement or extend `IRepository<T>`                                    |
| Nested mutable objects inside `ValueObject`        | `Object.freeze(props)` is shallow at runtime          | Keep nested props immutable or copy defensively in getters/constructors |
| Calling `clearEvents()` before saving/publishing   | Lost domain events on failure                         | Persist aggregate, dispatch `domainEvents`, then call `clearEvents()`   |
| Direct mutation of `entity.props` from controllers | Bypasses aggregate invariants                         | Mutate via aggregate root behavior methods                              |

---

## Recommended Directory & Export Layout

```text
src/domains/orders/
├── value-objects/
│   ├── order-id.ts
│   ├── money.ts
│   └── shipping-address.ts
├── events/
│   └── order-events.ts
├── entities/
│   └── order-line-item.ts
├── repositories/
│   └── order-repository.ts
├── services/
│   └── confirm-order.service.ts
├── order.ts
├── order.test.ts
└── index.ts
```

```ts
// src/domains/orders/index.ts
export { Order } from "./order";
export { OrderId } from "./value-objects/order-id";
export { OrderConfirmedEvent } from "./events/order-events";
export type { IOrderRepository } from "./repositories/order-repository";
```
