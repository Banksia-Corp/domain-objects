#!/usr/bin/env node

/**
 * Scaffold a DDD Aggregate module using @banksia/domain-objects primitives.
 *
 * Exit codes:
 *   0 - Success
 *   1 - Filesystem I/O failure
 *   2 - Invalid CLI arguments or aggregate name
 *   3 - One or more target files already exist (pass --force to overwrite)
 */

import fs from "node:fs";
import path from "node:path";

const EXIT_OK = 0;
const EXIT_IO = 1;
const EXIT_USAGE = 2;
const EXIT_EXISTS = 3;

function printHelp() {
  console.log(`Usage:
  node generate-aggregate.mjs <AggregateRootName> [outputDir] [options]

Options:
  --out <dir>   Target directory for generated files (default: "src")
  --dry-run     Print planned file paths without writing to disk
  --force       Overwrite existing target files
  --json        Emit machine-readable JSON result to stdout
  -h, --help    Show this help message and exit

Examples:
  node generate-aggregate.mjs Order --out src/domains/orders
  node generate-aggregate.mjs OrderItem src/domains/orders --dry-run --json`);
}

function parseArgs(argv) {
  let aggregateName;
  let outputDir;
  let dryRun = false;
  let force = false;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--force") {
      force = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--out") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        return { error: "Missing directory value for --out" };
      }
      outputDir = next;
      i += 1;
    } else if (arg.startsWith("--out=")) {
      const value = arg.slice("--out=".length);
      if (!value) {
        return { error: "Missing directory value for --out=" };
      }
      outputDir = value;
    } else if (arg.startsWith("-")) {
      return { error: `Unknown option: ${arg}` };
    } else if (!aggregateName) {
      aggregateName = arg;
    } else if (!outputDir) {
      outputDir = arg;
    } else {
      return { error: `Unexpected positional argument: ${arg}` };
    }
  }

  return {
    aggregateName,
    outputDir: outputDir ?? "src",
    dryRun,
    force,
    json,
    help,
  };
}

function toCamelCase(pascalName) {
  return pascalName.charAt(0).toLowerCase() + pascalName.slice(1);
}

function toKebabCase(pascalName) {
  return pascalName.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function buildTemplates(aggregateName) {
  const camelCase = toCamelCase(aggregateName);
  const kebabCase = toKebabCase(aggregateName);

  const idTemplate = `import { ValueObject } from "@banksia/domain-objects";

/**
 * Strongly typed identifier value object for the ${aggregateName} aggregate.
 */
export class ${aggregateName}Id extends ValueObject<{ value: string }> {
  constructor(id: string) {
    if (!id || id.trim().length === 0) {
      throw new Error("${aggregateName}Id cannot be empty");
    }
    super({ value: id });
  }

  get value(): string {
    return this.props.value;
  }
}
`;

  const eventsTemplate = `import type { IDomainEvent } from "@banksia/domain-objects";

export class ${aggregateName}CreatedEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly ${camelCase}Id: string,
    dateTimeOccurred: Date = new Date(),
  ) {
    this.dateTimeOccurred = dateTimeOccurred;
  }

  public getAggregateId(): string {
    return this.${camelCase}Id;
  }
}

export class ${aggregateName}UpdatedEvent implements IDomainEvent {
  public readonly dateTimeOccurred: Date;

  constructor(
    public readonly ${camelCase}Id: string,
    public readonly changes: Record<string, unknown>,
    dateTimeOccurred: Date = new Date(),
  ) {
    this.dateTimeOccurred = dateTimeOccurred;
  }

  public getAggregateId(): string {
    return this.${camelCase}Id;
  }
}
`;

  const aggregateTemplate = `import { AggregateRoot } from "@banksia/domain-objects";
import { ${aggregateName}Id } from "./value-objects/${kebabCase}-id";
import {
  ${aggregateName}CreatedEvent,
  ${aggregateName}UpdatedEvent,
} from "./events/${kebabCase}-events";

export interface ${aggregateName}Props {
  name: string;
  createdAt: Date;
  updatedAt?: Date;
}

/**
 * ${aggregateName} Aggregate Root.
 */
export class ${aggregateName} extends AggregateRoot<${aggregateName}Props> {
  constructor(props: ${aggregateName}Props, id: string) {
    super(props, id);
  }

  public static create(name: string, id: ${aggregateName}Id): ${aggregateName} {
    if (!name || name.trim().length === 0) {
      throw new Error("Name cannot be empty");
    }

    const instance = new ${aggregateName}(
      {
        name,
        createdAt: new Date(),
      },
      id.value,
    );

    instance.addDomainEvent(new ${aggregateName}CreatedEvent(id.value));
    return instance;
  }

  public changeName(newName: string): void {
    if (!newName || newName.trim().length === 0) {
      throw new Error("Name cannot be empty");
    }

    if (newName === this.props.name) {
      return;
    }

    this.props.name = newName;
    this.props.updatedAt = new Date();

    this.addDomainEvent(
      new ${aggregateName}UpdatedEvent(this.id, { name: newName }),
    );
  }

  public get ${camelCase}Id(): ${aggregateName}Id {
    return new ${aggregateName}Id(this.id);
  }

  public getName(): string {
    return this.props.name;
  }

  public getCreatedAt(): Date {
    return this.props.createdAt;
  }

  public getUpdatedAt(): Date | undefined {
    return this.props.updatedAt;
  }
}
`;

  const repositoryTemplate = `import type { IRepository } from "@banksia/domain-objects";
import type { ${aggregateName} } from "../${kebabCase}";

/**
 * Repository contract for ${aggregateName} aggregate roots.
 */
export interface I${aggregateName}Repository extends IRepository<${aggregateName}> {
  // Add aggregate-specific queries here, e.g.:
  // findByName(name: string): Promise<${aggregateName}[]>;
}
`;

  const testTemplate = `import { describe, it, expect, beforeEach } from "vitest";
import { ${aggregateName} } from "./${kebabCase}";
import { ${aggregateName}Id } from "./value-objects/${kebabCase}-id";
import {
  ${aggregateName}CreatedEvent,
  ${aggregateName}UpdatedEvent,
} from "./events/${kebabCase}-events";

describe("${aggregateName} Aggregate", () => {
  let ${camelCase}: ${aggregateName};
  const aggregateId = new ${aggregateName}Id("${kebabCase}-1");

  beforeEach(() => {
    ${camelCase} = ${aggregateName}.create("Test ${aggregateName}", aggregateId);
  });

  describe("Creation", () => {
    it("should create a ${camelCase} with initial values", () => {
      expect(${camelCase}.id).toBe("${kebabCase}-1");
      expect(${camelCase}.${camelCase}Id.equals(aggregateId)).toBe(true);
      expect(${camelCase}.getName()).toBe("Test ${aggregateName}");
    });

    it("should emit ${aggregateName}CreatedEvent on creation", () => {
      const events = ${camelCase}.domainEvents;
      expect(events).toHaveLength(1);
      expect(events[0]).toBeInstanceOf(${aggregateName}CreatedEvent);
      expect(events[0].getAggregateId()).toBe("${kebabCase}-1");
      expect(events[0].dateTimeOccurred).toBeInstanceOf(Date);
    });
  });

  describe("Business Operations", () => {
    it("should change name", () => {
      ${camelCase}.changeName("Updated Name");
      expect(${camelCase}.getName()).toBe("Updated Name");
    });

    it("should enforce name validation", () => {
      expect(() => ${camelCase}.changeName("")).toThrow("Name cannot be empty");
    });

    it("should emit ${aggregateName}UpdatedEvent when name changes", () => {
      ${camelCase}.clearEvents();

      ${camelCase}.changeName("New Name");
      const updated = ${camelCase}.domainEvents.find(
        (event): event is ${aggregateName}UpdatedEvent =>
          event instanceof ${aggregateName}UpdatedEvent,
      );

      expect(updated).toBeDefined();
      expect(updated?.getAggregateId()).toBe("${kebabCase}-1");
    });

    it("should not emit event if name does not change", () => {
      ${camelCase}.clearEvents();
      ${camelCase}.changeName("Test ${aggregateName}");
      expect(${camelCase}.domainEvents).toHaveLength(0);
    });
  });

  describe("Domain Events", () => {
    it("should clear events after publishing", () => {
      expect(${camelCase}.domainEvents.length).toBeGreaterThan(0);
      ${camelCase}.clearEvents();
      expect(${camelCase}.domainEvents).toHaveLength(0);
    });
  });
});
`;

  return [
    {
      relativePath: path.join("value-objects", `${kebabCase}-id.ts`),
      content: idTemplate,
    },
    {
      relativePath: path.join("events", `${kebabCase}-events.ts`),
      content: eventsTemplate,
    },
    { relativePath: `${kebabCase}.ts`, content: aggregateTemplate },
    {
      relativePath: path.join("repositories", `${kebabCase}-repository.ts`),
      content: repositoryTemplate,
    },
    { relativePath: `${kebabCase}.test.ts`, content: testTemplate },
  ];
}

function main() {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.error) {
    console.error(`Error: ${parsed.error}`);
    console.error("Run with --help for usage.");
    process.exit(EXIT_USAGE);
  }

  if (parsed.help) {
    printHelp();
    process.exit(EXIT_OK);
  }

  const { aggregateName, outputDir, dryRun, force, json } = parsed;

  if (!aggregateName || !/^[A-Z][A-Za-z0-9]*$/.test(aggregateName)) {
    console.error(
      "Error: <AggregateRootName> must be a PascalCase TypeScript identifier (e.g., Order, LineItem).",
    );
    process.exit(EXIT_USAGE);
  }

  const resolvedOut = path.resolve(outputDir);
  const files = buildTemplates(aggregateName).map((entry) => ({
    ...entry,
    fullPath: path.join(resolvedOut, entry.relativePath),
  }));

  if (!force) {
    const existing = files.filter((file) => fs.existsSync(file.fullPath));
    if (existing.length > 0) {
      console.error(
        `Error: Refusing to overwrite existing file(s) without --force:\n${existing
          .map((f) => `  - ${f.fullPath}`)
          .join("\n")}`,
      );
      process.exit(EXIT_EXISTS);
    }
  }

  if (!dryRun) {
    try {
      for (const file of files) {
        fs.mkdirSync(path.dirname(file.fullPath), { recursive: true });
        fs.writeFileSync(file.fullPath, file.content, "utf8");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Error writing generated files: ${message}`);
      process.exit(EXIT_IO);
    }
  }

  const filePaths = files.map((f) => f.fullPath);

  if (json) {
    console.log(
      JSON.stringify(
        {
          aggregateName,
          outputDir: resolvedOut,
          dryRun,
          files: filePaths,
        },
        null,
        2,
      ),
    );
  } else {
    const verb = dryRun ? "Planned" : "Created";
    for (const filePath of filePaths) {
      console.log(`${verb}: ${filePath}`);
    }
  }

  process.exit(EXIT_OK);
}

main();
