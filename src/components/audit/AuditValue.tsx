"use client";

import { useState } from "react";
import type { ValueNode } from "@/lib/audit/format";
import { cn } from "@/lib/utils";

const LIST_PREVIEW = 3;
const SCALAR_LIST_PREVIEW = 8;
const OBJECT_PREVIEW = 6;
const TEXT_PREVIEW = 320;

type ObjectNode = Extract<ValueNode, { kind: "object" }>;
type ListNode = Extract<ValueNode, { kind: "list" }>;

function isScalarNode(node: ValueNode): boolean {
  return (
    node.kind === "empty" ||
    node.kind === "text" ||
    node.kind === "date" ||
    node.kind === "bool" ||
    node.kind === "money"
  );
}

function scalarText(node: ValueNode): string {
  switch (node.kind) {
    case "empty":
      return "—";
    case "text":
    case "date":
    case "bool":
    case "money":
    case "link":
      return node.text;
    default:
      return "";
  }
}

function ShowToggle({
  expanded,
  onClick,
  children,
}: {
  expanded: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="ml-1 text-xs font-medium text-blue-600 hover:underline"
    >
      {expanded ? "Show less" : children}
    </button>
  );
}

function AuditText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const needsToggle = text.length > TEXT_PREVIEW;

  return (
    <span className="whitespace-pre-wrap break-words">
      {needsToggle && !expanded ? `${text.slice(0, TEXT_PREVIEW)}…` : text}
      {needsToggle && (
        <ShowToggle expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          Show more
        </ShowToggle>
      )}
    </span>
  );
}

function AuditObject({
  node,
  depth,
}: {
  node: ObjectNode;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const needsToggle = node.entries.length > OBJECT_PREVIEW;
  const entries =
    needsToggle && !expanded
      ? node.entries.slice(0, OBJECT_PREVIEW)
      : node.entries;

  return (
    <div
      className={cn(
        "space-y-1.5",
        depth > 0 && "border-l border-slate-200 pl-3"
      )}
    >
      {node.title && (
        <div className="text-sm font-semibold text-slate-900">{node.title}</div>
      )}
      <dl className="space-y-1">
        {entries.map((entry) => (
          <div
            key={entry.key}
            className="grid grid-cols-1 gap-0.5 sm:grid-cols-[minmax(84px,132px)_1fr] sm:items-start sm:gap-2"
          >
            <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {entry.label}
            </dt>
            <dd className="min-w-0 text-sm text-slate-800">
              <AuditValue node={entry.value} depth={depth + 1} />
            </dd>
          </div>
        ))}
      </dl>
      {needsToggle && (
        <ShowToggle expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          Show all {node.entries.length} fields
        </ShowToggle>
      )}
    </div>
  );
}

function AuditList({ node, depth }: { node: ListNode; depth: number }) {
  const [expanded, setExpanded] = useState(false);
  const scalar = node.items.every(
    (item) => !item.title && isScalarNode(item.value)
  );

  if (scalar) {
    const needsToggle = node.total > SCALAR_LIST_PREVIEW;
    const items =
      needsToggle && !expanded
        ? node.items.slice(0, SCALAR_LIST_PREVIEW)
        : node.items;

    return (
      <span className="whitespace-pre-wrap break-words">
        {items.map((item) => scalarText(item.value)).join(", ")}
        {needsToggle && (
          <ShowToggle
            expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            Show all {node.total}
          </ShowToggle>
        )}
      </span>
    );
  }

  const needsToggle = node.total > LIST_PREVIEW;
  const items =
    needsToggle && !expanded ? node.items.slice(0, LIST_PREVIEW) : node.items;

  return (
    <div className="space-y-1.5">
      {items.map((item, index) => {
        const objectTitle =
          item.value.kind === "object" ? item.value.title : undefined;
        const title =
          item.title && item.title !== objectTitle ? item.title : undefined;
        const fallbackTitle =
          !title && !objectTitle && node.total > 1
            ? `Item ${index + 1}`
            : undefined;
        const heading = title || fallbackTitle;

        return (
          <div
            key={item.key}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-2"
          >
            {heading && (
              <div className="mb-1 text-sm font-semibold text-slate-900">
                {heading}
              </div>
            )}
            <AuditValue node={item.value} depth={depth + 1} />
          </div>
        );
      })}
      {needsToggle && (
        <ShowToggle expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          Show all {node.total}
        </ShowToggle>
      )}
    </div>
  );
}

export function AuditValue({
  node,
  depth = 0,
}: {
  node: ValueNode;
  depth?: number;
}) {
  switch (node.kind) {
    case "empty":
      return <span className="text-muted-foreground">—</span>;
    case "bool":
    case "date":
      return <span>{node.text}</span>;
    case "money":
      return <span className="tabular-nums">{node.text}</span>;
    case "link":
      return (
        <a
          href={node.href}
          target="_blank"
          rel="noreferrer"
          className="text-blue-600 hover:underline"
        >
          {node.text}
        </a>
      );
    case "text":
      return <AuditText text={node.text} />;
    case "object":
      return <AuditObject node={node} depth={depth} />;
    case "list":
      return <AuditList node={node} depth={depth} />;
  }
}
