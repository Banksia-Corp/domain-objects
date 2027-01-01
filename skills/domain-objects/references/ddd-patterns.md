# DDD Patterns and Real-World Examples (`@banksia/domain-objects`)

## Contents

- [Complete Aggregate Example: E-Commerce Order System](#complete-aggregate-example-e-commerce-order-system)
- [Pattern: Repository Implementation (`IRepository<T>`)](#pattern-repository-implementation-irepositoryt)
- [Pattern: Application Service (Command Handler)](#pattern-application-service-command-handler)
- [Pattern: Handling Aggregate Lookups](#pattern-handling-aggregate-lookups)
- [Pattern: Entity Within an Aggregate](#pattern-entity-within-an-aggregate)

---

## Complete Aggregate Example: E-Commerce Order System

### Problem Domain

Model an order workflow where:

- Customers place orders with multiple line items
- Status transitions are strictly guarded (`pending` -> `confirmed` -> `shipped` -> `delivered`, or `cancelled`)
- Confirming an order emits events to trigger inventory reservation
- Shipping address and money calculations are validated on construction

### Implementation

```ts
import {
  AggregateRoot,
  ValueObject,
  type IDomainEvent,
} from "@banksia/domain-objects";

// 1. Value Objects (expose getters; props is protected on ValueObject<T>)
export class Money extends ValueObject<{ amount: number; currency: string }> {
  constructor(amount: number, currency = "USD") {
    if (amount < 0) {
      throw new Error("Amount cannot be negative");
    }
    super({ amount, currency });
  }

  get amount(): number {
    return this.props.amount;
  }

  get currency(): string {
    return this.props.currency;
  }

  public multiply(factor: number): Money {
    if (factor < 0) {
      throw new Error("Factor cannot be negative");
    }
    return new Money(this.amount * factor, this.currency);
  }

  public add(other: Money): Money {
    if (this.currency !== other.currency) {
      throw new Error("Cannot add different currencies");
    }
    return new Money(this.amount + other.amount, this.currency);
  }
}

export class OrderLineItem extends ValueObject<{
  productId: string;
  quantity: number;
  unitPrice: Money;
}> {
  constructor(productId: string, quantity: number, unitPrice: Money) {
    if (quantity <= 0) {
      throw new Error("Quantity must be positive");
    }
    super({ productId, quantity, unitPrice });
  }

  get productId(): string {
    return this.props.productId;
  }

  get quantity(): number {
    return this.props.quantity;
  }

  get unitPrice(): Money {
    return this.props.unitPrice;
  }

  get total(): Money {
    return this.props.unitPrice.multiply(this.props.quantity);
  }
}

export class ShippingAddress extends ValueObject<{
  street: string;
  city: string;
  zipCode: string;
  country: string;
}> {
  constructor(street: string, city: string, zipCode: string, country: string) {
    if (!street || !city || !zipCode || !country) {
      throw new Error("Address is incomplete");
    }
    super({ street, city, zipCode, country });
  }

  get street(): string {
    return this.props.street;
  }

  get city(): string {
    return this.props.city;
  }

  get zipCode(): string {
    return this.props.zipCode;
  }

  get country(): string {
    return this.props.country;
  }

  get fullAddress(): string {
    const { street, city, zipCode, country } = this.props;
    return `${street}, ${city} ${zipCode}, ${country}`;
  }
}

// 2. Domain Events (implement dateTimeOccurred and getAggregateId)
export class OrderCreatedEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly orderId: string,
    public readonly customerId: string,
    public readonly totalAmount: number,
    dateTimeOccurred: Date = new Date(),
  ) {
    this.dateTimeOccurred = dateTimeOccurred;
  }

  public getAggregateId(): string {
    return this.orderId;
  }
}

export class OrderConfirmedEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly orderId: string,
    dateTimeOccurred: Date = new Date(),
  ) {
    this.dateTimeOccurred = dateTimeOccurred;
  }

  public getAggregateId(): string {
    return this.orderId;
  }
}

export class InventoryReservedEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly orderId: string,
    public readonly items: ReadonlyArray<{
      productId: string;
      quantity: number;
    }>,
    dateTimeOccurred: Date = new Date(),
  ) {
    this.dateTimeOccurred = dateTimeOccurred;
  }

  public getAggregateId(): string {
    return this.orderId;
  }
}

export class OrderShippedEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly orderId: string,
    public readonly shippingAddress: string,
    dateTimeOccurred: Date = new Date(),
  ) {
    this.dateTimeOccurred = dateTimeOccurred;
  }

  public getAggregateId(): string {
    return this.orderId;
  }
}

export class OrderCancelledEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly orderId: string,
    dateTimeOccurred: Date = new Date(),
  ) {
    this.dateTimeOccurred = dateTimeOccurred;
  }

  public getAggregateId(): string {
    return this.orderId;
  }
}

// 3. Aggregate Root
export type OrderStatus =
  "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";

export interface OrderProps {
  customerId: string;
  lineItems: OrderLineItem[];
  shippingAddress: ShippingAddress;
  status: OrderStatus;
  total: Money;
  createdAt: Date;
  confirmedAt?: Date;
}

export class Order extends AggregateRoot<OrderProps> {
  private static readonly VALID_TRANSITIONS: Record<
    OrderStatus,
    OrderStatus[]
  > = {
    pending: ["confirmed", "cancelled"],
    confirmed: ["shipped", "cancelled"],
    shipped: ["delivered"],
    delivered: [],
    cancelled: [],
  };

  public static create(
    id: string,
    customerId: string,
    lineItems: OrderLineItem[],
    shippingAddress: ShippingAddress,
  ): Order {
    if (lineItems.length === 0) {
      throw new Error("Order must have at least one line item");
    }

    const total = lineItems.reduce(
      (sum, item) => sum.add(item.total),
      new Money(0, lineItems[0].unitPrice.currency),
    );

    const order = new Order(
      {
        customerId,
        lineItems,
        shippingAddress,
        status: "pending",
        total,
        createdAt: new Date(),
      },
      id,
    );

    order.addDomainEvent(new OrderCreatedEvent(id, customerId, total.amount));
    return order;
  }

  private validateCanTransition(targetStatus: OrderStatus): void {
    if (!Order.VALID_TRANSITIONS[this.props.status].includes(targetStatus)) {
      throw new Error(
        `Cannot transition from ${this.props.status} to ${targetStatus}`,
      );
    }
  }

  public confirm(): void {
    this.validateCanTransition("confirmed");

    this.props.status = "confirmed";
    this.props.confirmedAt = new Date();

    this.addDomainEvent(new OrderConfirmedEvent(this.id));
    this.addDomainEvent(
      new InventoryReservedEvent(
        this.id,
        this.props.lineItems.map((li) => ({
          productId: li.productId,
          quantity: li.quantity,
        })),
      ),
    );
  }

  public ship(): void {
    this.validateCanTransition("shipped");
    this.props.status = "shipped";
    this.addDomainEvent(
      new OrderShippedEvent(this.id, this.props.shippingAddress.fullAddress),
    );
  }

  public cancel(): void {
    this.validateCanTransition("cancelled");
    this.props.status = "cancelled";
    this.addDomainEvent(new OrderCancelledEvent(this.id));
  }

  public getCustomerId(): string {
    return this.props.customerId;
  }

  public getTotal(): Money {
    return this.props.total;
  }

  public getLineItems(): ReadonlyArray<OrderLineItem> {
    return this.props.lineItems;
  }

  public getShippingAddress(): ShippingAddress {
    return this.props.shippingAddress;
  }

  public getStatus(): OrderStatus {
    return this.props.status;
  }

  public getCreatedAt(): Date {
    return this.props.createdAt;
  }

  public getConfirmedAt(): Date | undefined {
    return this.props.confirmedAt;
  }

  public isPending(): boolean {
    return this.props.status === "pending";
  }

  public isConfirmed(): boolean {
    return this.props.status === "confirmed";
  }
}
```

---

## Pattern: Repository Implementation (`IRepository<T>`)

Extend `IRepository<T>` from `@banksia/domain-objects` so every repository supports the standard contract (`save`, `findById`, `findAll`, `update`, `delete`) alongside domain-specific queries.

```ts
import type { IDomainEvent, IRepository } from "@banksia/domain-objects";
import {
  Money,
  Order,
  OrderLineItem,
  ShippingAddress,
  type OrderStatus,
} from "./order";

export interface OrderRecord {
  id: string;
  customerId: string;
  status: OrderStatus;
  lineItems: Array<{
    productId: string;
    quantity: number;
    unitPrice: { amount: number; currency: string };
  }>;
  total: { amount: number; currency: string };
  shippingAddress: {
    street: string;
    city: string;
    zipCode: string;
    country: string;
  };
  createdAt: Date;
  confirmedAt?: Date;
}

export interface IEventBus {
  publishAll(events: IDomainEvent[]): Promise<void>;
}

export interface IOrderRepository extends IRepository<Order> {
  findByCustomerId(customerId: string): Promise<Order[]>;
}

export interface OrderDatabase {
  orders: {
    insert(record: OrderRecord): Promise<void>;
    update(record: OrderRecord): Promise<void>;
    delete(id: string): Promise<void>;
    findOne(query: { id: string }): Promise<OrderRecord | null>;
    find(query: { customerId?: string }): Promise<OrderRecord[]>;
  };
}

export class OrderRepository implements IOrderRepository {
  constructor(
    private readonly db: OrderDatabase,
    private readonly eventBus: IEventBus,
  ) {}

  public async save(order: Order): Promise<void> {
    await this.db.orders.insert(this.serialize(order));
    await this.eventBus.publishAll(order.domainEvents);
    order.clearEvents();
  }

  public async update(order: Order): Promise<void> {
    await this.db.orders.update(this.serialize(order));
    await this.eventBus.publishAll(order.domainEvents);
    order.clearEvents();
  }

  public async delete(id: string): Promise<void> {
    await this.db.orders.delete(id);
  }

  public async findById(id: string): Promise<Order | null> {
    const record = await this.db.orders.findOne({ id });
    return record ? this.hydrate(record) : null;
  }

  public async findAll(): Promise<Order[]> {
    const records = await this.db.orders.find({});
    return records.map((record) => this.hydrate(record));
  }

  public async findByCustomerId(customerId: string): Promise<Order[]> {
    const records = await this.db.orders.find({ customerId });
    return records.map((record) => this.hydrate(record));
  }

  private serialize(order: Order): OrderRecord {
    const address = order.getShippingAddress();
    const total = order.getTotal();

    return {
      id: order.id,
      customerId: order.getCustomerId(),
      status: order.getStatus(),
      lineItems: order.getLineItems().map((li) => ({
        productId: li.productId,
        quantity: li.quantity,
        unitPrice: {
          amount: li.unitPrice.amount,
          currency: li.unitPrice.currency,
        },
      })),
      total: { amount: total.amount, currency: total.currency },
      shippingAddress: {
        street: address.street,
        city: address.city,
        zipCode: address.zipCode,
        country: address.country,
      },
      createdAt: order.getCreatedAt(),
      confirmedAt: order.getConfirmedAt(),
    };
  }

  private hydrate(record: OrderRecord): Order {
    const lineItems = record.lineItems.map(
      (li) =>
        new OrderLineItem(
          li.productId,
          li.quantity,
          new Money(li.unitPrice.amount, li.unitPrice.currency),
        ),
    );

    const shippingAddress = new ShippingAddress(
      record.shippingAddress.street,
      record.shippingAddress.city,
      record.shippingAddress.zipCode,
      record.shippingAddress.country,
    );

    const total = new Money(record.total.amount, record.total.currency);

    return new Order(
      {
        customerId: record.customerId,
        lineItems,
        shippingAddress,
        status: record.status,
        total,
        createdAt: record.createdAt,
        confirmedAt: record.confirmedAt,
      },
      record.id,
    );
  }
}
```

---

## Pattern: Application Service (Command Handler)

Application services coordinate loading aggregates via `IRepository<T>`, calling external ports, invoking aggregate domain methods, and persisting changes.

```ts
export interface IPaymentService {
  authorize(
    amount: Money,
    paymentMethodId: string,
  ): Promise<{ success: boolean }>;
}

export class ConfirmOrderService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly paymentService: IPaymentService,
  ) {}

  public async execute(
    orderId: string,
    paymentMethodId: string,
  ): Promise<void> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new Error("Order not found");
    }

    if (!order.isPending()) {
      throw new Error("Order is not in pending status");
    }

    const paymentResult = await this.paymentService.authorize(
      order.getTotal(),
      paymentMethodId,
    );

    if (!paymentResult.success) {
      throw new Error("Payment authorization failed");
    }

    order.confirm();
    await this.orderRepository.update(order);
  }
}
```

---

## Pattern: Handling Aggregate Lookups

Never bypass the repository to return raw database records directly from domain/application logic:

```ts
// ❌ WRONG: Exposes persistence shape and breaks aggregate boundaries
async function findOrdersForCustomer(db: OrderDatabase, customerId: string) {
  return db.orders.find({ customerId });
}

// ✓ CORRECT: Query through the repository and hydrate aggregates
const orders = await orderRepository.findByCustomerId(customerId);
```

---

## Pattern: Entity Within an Aggregate

When child items inside an aggregate have their own lifecycle/identity, model them with `Entity<T>` and expose mutations only through the `AggregateRoot<T>`:

```ts
import {
  AggregateRoot,
  Entity,
  type IDomainEvent,
} from "@banksia/domain-objects";
import type { Money } from "./money";

export class LineItemAddedEvent implements IDomainEvent {
  public readonly dateTimeOccurred = new Date();

  constructor(
    public readonly invoiceId: string,
    public readonly lineItemId: string,
  ) {}

  public getAggregateId(): string {
    return this.invoiceId;
  }
}

export class InvoiceLineItem extends Entity<{
  invoiceId: string;
  productId: string;
  quantity: number;
  unitPrice: Money;
}> {}

export class Invoice extends AggregateRoot<{
  customerId: string;
  lineItems: InvoiceLineItem[];
  status: "draft" | "sent" | "paid";
}> {
  public addLineItem(
    lineItemId: string,
    productId: string,
    quantity: number,
    unitPrice: Money,
  ): void {
    if (this.props.status !== "draft") {
      throw new Error("Cannot modify a non-draft invoice");
    }

    const item = new InvoiceLineItem(
      { invoiceId: this.id, productId, quantity, unitPrice },
      lineItemId,
    );
    this.props.lineItems.push(item);
    this.addDomainEvent(new LineItemAddedEvent(this.id, lineItemId));
  }
}
```

External aggregates reference `Invoice` by ID only—never `InvoiceLineItem`.
