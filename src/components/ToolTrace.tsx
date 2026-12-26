import { useState } from "react";
import { ChevronDown, ChevronRight, AlertCircle, CheckCircle2, Wrench } from "lucide-react";
import type { ToolTraceEntry } from "../types";

interface ToolTraceProps {
  traces: ToolTraceEntry[];
}

export function ToolTrace({ traces }: ToolTraceProps) {
  const [open, setOpen] = useState(false);
  if (!traces || traces.length === 0) return null;

  const failedCount = traces.filter((t) => t.ok === false).length;

  return (
    <div className="mb-3 rounded-lg border border-stone-200 bg-stone-50/80 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-stone-700 hover:text-stone-900 transition-colors"
      >
        <span className="inline-flex items-center gap-2 font-medium min-w-0 truncate">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-500" />
          )}
          <Wrench className="h-3.5 w-3.5 shrink-0 text-stone-500" />
          <span className="truncate">
            MCP tool calls ({traces.length}) ·{" "}
            <span className="font-mono text-stone-500">
              {traces.map((t) => t.tool).join(" → ")}
            </span>
          </span>
        </span>
        {failedCount > 0 ? (
          <span className="text-red-700 font-medium whitespace-nowrap shrink-0">
            {failedCount} blocked
          </span>
        ) : (
          <span className="text-emerald-800 font-medium whitespace-nowrap shrink-0">
            {traces.reduce((s, t) => s + (t.duration_ms || 0), 0)} ms
          </span>
        )}
      </button>

      {open && (
        <div className="divide-y divide-stone-200 border-t border-stone-200">
          {traces.map((t) => (
            <div key={t.id} className="px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-mono font-medium text-stone-900">
                  {t.ok === false ? (
                    <AlertCircle className="h-3.5 w-3.5 text-red-700 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                  )}
                  <span>{t.tool}</span>
                </div>
                <span className="font-mono text-[11px] text-stone-500 tabular-nums">
                  {t.source} {t.duration_ms !== undefined ? `· ${t.duration_ms}ms` : ""}
                </span>
              </div>
              <pre className="overflow-x-auto rounded bg-white p-2 font-mono text-[11px] text-stone-700 border border-stone-200/80">
                {JSON.stringify(t.args, null, 2)}
              </pre>
              {t.result !== undefined && (
                <details className="text-[11px] text-stone-600">
                  <summary className="cursor-pointer hover:text-stone-900 font-medium">
                    Inspect response payload
                  </summary>
                  <pre className="mt-1 max-h-48 overflow-auto rounded bg-white p-2 font-mono text-[11px] text-stone-700 border border-stone-200/80">
                    {JSON.stringify(t.result, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
