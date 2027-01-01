# Testing `@banksia/domain-objects` Models

## Contents

- [Test Patterns for Value Objects](#test-patterns-for-value-objects)
- [Test Patterns for Entities](#test-patterns-for-entities)
- [Test Patterns for Aggregates](#test-patterns-for-aggregates)
- [Test Patterns for Repositories (`IRepository<T>`)](#test-patterns-for-repositories-irepositoryt)
- [Test Patterns for Application Services](#test-patterns-for-application-services)
- [Key Testing Principles](#key-testing-principles)

---

## Test Patterns for Value Objects

Value objects should enforce invariants on construction, remain immutable at runtime via `Object.freeze`, and implement structural equality.

```ts
import { describe, it, expect } from "vitest";
import { Money } from "../src/value-objects/money";

describe("Money Value Object", () => {
  it("should be immutable at runtime", () => {
    const money = new Money(100, "USD");
    expect(() => {
      (money as unknown as { props: { amount: number } }).props.amount = 200;
    }).toThrow(TypeError);
  });

  it("should have structural equality", () => {
    const money1 = new Money(100, "USD");
    const money2 = new Money(100, "USD");
    expect(money1.equals(money2)).toBe(true);
  });

  it("should not equal different values", () => {
    const money1 = new Money(100, "USD");
    const money2 = new Money(200, "USD");
    expect(money1.equals(money2)).toBe(false);
  });

  it("should reject negative amounts", () => {
    expect(() => new Money(-100, "USD")).toThrow("Amount cannot be negative");
  });

  it("should multiply correctly", () => {
    const money = new Money(100, "USD");
    const result = money.multiply(2);
    expect(result.amount).toBe(200);
    expect(result.currency).toBe("USD");
  });

  it("should add compatible currencies", () => {
    const money1 = new Money(100, "USD");
    const money2 = new Money(50, "USD");
    const result = money1.add(money2);
    expect(result.amount).toBe(150);
  });

  it("should reject incompatible currency addition", () => {
    const usd = new Money(100, "USD");
    const eur = new Money(100, "EUR");
    expect(() => usd.add(eur)).toThrow("Cannot add different currencies");
  });
});
```

---

## Test Patterns for Entities

Entities use identity-based equality (`id`) and allow guarded state transitions.

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { User } from "../src/entities/user";

describe("User Entity", () => {
  let user: User;

  beforeEach(() => {
    user = new User({ name: "Alice", email: "alice@example.com" }, "user-1");
  });

  it("should be equal based on identity", () => {
    const user2 = new User({ name: "Bob", email: "bob@example.com" }, "user-1");
    expect(user.equals(user2)).toBe(true);
  });

  it("should not be equal with different identity", () => {
    const user2 = new User(
      { name: "Alice", email: "alice@example.com" },
      "user-2",
    );
    expect(user.equals(user2)).toBe(false);
  });

  it("should allow name changes", () => {
    user.changeName("Charlie");
    expect(user.name).toBe("Charlie");
  });

  it("should reject invalid name changes", () => {
    expect(() => user.changeName("")).toThrow("Name cannot be empty");
  });

  it("should preserve immutable id", () => {
    expect(user.id).toBe("user-1");
  });
});
```

---

## Test Patterns for Aggregates

Aggregates enforce state-transition invariants and record `IDomainEvent` instances (`dateTimeOccurred`, `getAggregateId()`).

```ts
import { describe, it, expect, beforeEach } from "vitest";
import {
  InventoryReservedEvent,
  Money,
  Order,
  OrderConfirmedEvent,
  OrderLineItem,
  ShippingAddress,
} from "../src/orders";

describe("Order Aggregate", () => {
  let order: Order;

  beforeEach(() => {
    const lineItem = new OrderLineItem("product-1", 2, new Money(50, "USD"));
    const address = new ShippingAddress("123 Main St", "NYC", "10001", "USA");

    order = new Order(
      {
        customerId: "customer-1",
        lineItems: [lineItem],
        shippingAddress: address,
        status: "pending",
        total: new Money(100, "USD"),
        createdAt: new Date(),
      },
      "order-1",
    );
  });

  describe("Status Transitions", () => {
    it("should transition from pending to confirmed", () => {
      order.confirm();
      expect(order.getStatus()).toBe("confirmed");
    });

    it("should transition from confirmed to shipped", () => {
      order.confirm();
      order.ship();
      expect(order.getStatus()).toBe("shipped");
    });

    it("should prevent invalid transitions", () => {
      expect(() => order.ship()).toThrow(
        "Cannot transition from pending to shipped",
      );
    });

    it("should allow cancellation from pending", () => {
      order.cancel();
      expect(order.getStatus()).toBe("cancelled");
    });

    it("should prevent cancellation from shipped", () => {
      order.confirm();
      order.ship();
      expect(() => order.cancel()).toThrow(
        "Cannot transition from shipped to cancelled",
      );
    });
  });

  describe("Domain Events", () => {
    it("should record OrderConfirmedEvent on confirm", () => {
      order.confirm();

      const events = order.domainEvents;
      expect(events.length).toBeGreaterThan(0);
      expect(events[0]).toBeInstanceOf(OrderConfirmedEvent);
      expect(events[0].getAggregateId()).toBe("order-1");
      expect(events[0].dateTimeOccurred).toBeInstanceOf(Date);
    });

    it("should record InventoryReservedEvent on confirm", () => {
      order.confirm();

      const inventoryEvent = order.domainEvents.find(
        (e): e is InventoryReservedEvent => e instanceof InventoryReservedEvent,
      );

      expect(inventoryEvent).toBeDefined();
      expect(inventoryEvent?.items).toEqual([
        { productId: "product-1", quantity: 2 },
      ]);
    });

    it("should clear events after calling clearEvents", () => {
      order.confirm();
      expect(order.domainEvents.length).toBeGreaterThan(0);

      order.clearEvents();
      expect(order.domainEvents.length).toBe(0);
    });
  });

  describe("Queries", () => {
    it("should return line items", () => {
      const items = order.getLineItems();
      expect(items).toHaveLength(1);
      expect(items[0].productId).toBe("product-1");
    });

    it("should return total", () => {
      expect(order.getTotal().amount).toBe(100);
    });

    it("should report pending status correctly", () => {
      expect(order.isPending()).toBe(true);
      expect(order.isConfirmed()).toBe(false);

      order.confirm();
      expect(order.isPending()).toBe(false);
      expect(order.isConfirmed()).toBe(true);
    });
  });
});
```

---

## Test Patterns for Repositories (`IRepository<T>`)

Repositories should correctly persist, update, hydrate, and delete aggregates, as well as dispatch and clear domain events.

```ts
import { describe, it, expect, beforeEach } from "vitest";
import type { IDomainEvent } from "@banksia/domain-objects";
import {
  Money,
  Order,
  OrderConfirmedEvent,
  OrderLineItem,
  ShippingAddress,
} from "../src/orders";
import { InMemoryOrderRepository } from "../src/repositories/in-memory-order-repository";

describe("OrderRepository", () => {
  let repository: InMemoryOrderRepository;
  let publishedEvents: IDomainEvent[];
  let order: Order;

  beforeEach(() => {
    publishedEvents = [];
    const eventBus = {
      publishAll: async (events: IDomainEvent[]) => {
        publishedEvents.push(...events);
      },
    };

    repository = new InMemoryOrderRepository(eventBus);

    const lineItem = new OrderLineItem("product-1", 2, new Money(50, "USD"));
    const address = new ShippingAddress("123 Main St", "NYC", "10001", "USA");

    order = new Order(
      {
        customerId: "customer-1",
        lineItems: [lineItem],
        shippingAddress: address,
        status: "pending",
        total: new Money(100, "USD"),
        createdAt: new Date(),
      },
      "order-1",
    );
  });

  it("should save and retrieve orders", async () => {
    await repository.save(order);

    const retrieved = await repository.findById("order-1");
    expect(retrieved).toBeDefined();
    expect(retrieved?.id).toBe("order-1");
    expect(retrieved?.getStatus()).toBe("pending");
  });

  it("should reconstruct value objects on hydration", async () => {
    await repository.save(order);
    const retrieved = await repository.findById("order-1");

    expect(retrieved?.getTotal().amount).toBe(100);
    expect(retrieved?.getTotal().currency).toBe("USD");
  });

  it("should find orders by customer ID", async () => {
    await repository.save(order);

    const orders = await repository.findByCustomerId("customer-1");
    expect(orders).toHaveLength(1);
    expect(orders[0].id).toBe("order-1");
  });

  it("should publish domain events and clear them after update", async () => {
    await repository.save(order);
    order.confirm();
    expect(order.domainEvents.length).toBeGreaterThan(0);

    await repository.update(order);

    expect(publishedEvents[0]).toBeInstanceOf(OrderConfirmedEvent);
    expect(publishedEvents[0].getAggregateId()).toBe("order-1");
    expect(order.domainEvents).toHaveLength(0);
  });
});
```

---

## Test Patterns for Application Services

Application services coordinate `IRepository<T>` and domain aggregates to execute use cases.

```ts
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  ConfirmOrderService,
  type IOrderRepository,
  type IPaymentService,
} from "../src/services/confirm-order.service";
import { Money, Order, OrderLineItem, ShippingAddress } from "../src/orders";

describe("ConfirmOrderService", () => {
  let service: ConfirmOrderService;
  let mockRepository: IOrderRepository;
  let mockPaymentService: IPaymentService;

  const makeOrder = (status: "pending" | "confirmed" = "pending") =>
    new Order(
      {
        customerId: "customer-1",
        lineItems: [new OrderLineItem("product-1", 1, new Money(100, "USD"))],
        shippingAddress: new ShippingAddress("123 Main", "NYC", "10001", "USA"),
        status,
        total: new Money(100, "USD"),
        createdAt: new Date(),
      },
      "order-1",
    );

  beforeEach(() => {
    mockRepository = {
      save: vi.fn(),
      findById: vi.fn(),
      findAll: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findByCustomerId: vi.fn(),
    };

    mockPaymentService = {
      authorize: vi.fn().mockResolvedValue({ success: true }),
    };

    service = new ConfirmOrderService(mockRepository, mockPaymentService);
  });

  it("should confirm order after payment authorization", async () => {
    const order = makeOrder("pending");
    vi.mocked(mockRepository.findById).mockResolvedValue(order);

    await service.execute("order-1", "payment-method-1");

    expect(mockPaymentService.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 100, currency: "USD" }),
      "payment-method-1",
    );
    expect(mockRepository.update).toHaveBeenCalledWith(order);
    expect(order.getStatus()).toBe("confirmed");
  });

  it("should handle payment failure", async () => {
    vi.mocked(mockPaymentService.authorize).mockResolvedValue({
      success: false,
    });
    vi.mocked(mockRepository.findById).mockResolvedValue(makeOrder("pending"));

    await expect(
      service.execute("order-1", "payment-method-1"),
    ).rejects.toThrow("Payment authorization failed");

    expect(mockRepository.update).not.toHaveBeenCalled();
  });

  it("should reject confirming non-pending orders", async () => {
    vi.mocked(mockRepository.findById).mockResolvedValue(
      makeOrder("confirmed"),
    );

    await expect(
      service.execute("order-1", "payment-method-1"),
    ).rejects.toThrow("Order is not in pending status");
  });
});
```

---

## Key Testing Principles

1. **Test invariants, not implementation** — Verify business rules hold under invalid inputs and transitions.
2. **Test immutability & equality** — Verify `ValueObject` `Object.freeze` runtime errors and structural vs. identity equality.
3. **Verify `IDomainEvent` contracts** — Assert event classes, `getAggregateId()`, `dateTimeOccurred`, and `clearEvents()`.
4. **Mock infrastructure at boundaries** — Mock `IRepository<T>` and external services when testing application services.
5. **Test through the Aggregate Root** — Exercise child entities via aggregate root methods rather than mutating internals directly.
