"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, Search, X } from "lucide-react";
import {
  adminDateSchema,
  adminTables,
  type AdminData,
} from "@/lib/uzerz-schema";
import { Button, Empty, Pagination } from "./ui";

const formatNumber = (value: number) =>
  new Intl.NumberFormat("en-US").format(value);
const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        hourCycle: "h23",
        timeZone: "Europe/Kyiv",
      }).format(date);
};
const systemCollections: Record<string, string> = {
  eventLimits: "Event logging limits",
  limits: "Daily AI limits",
  telegramInbox: "Telegram inbox",
  notifications: "Admin notifications",
  notificationLimits: "Notification limits",
  updates: "Telegram updates",
};

function initialState() {
  const params = new URLSearchParams(
    typeof window === "undefined" ? "" : window.location.search,
  );
  const table = adminTables.some((t) => t.key === params.get("table"))
    ? params.get("table")!
    : "users";
  return {
    table,
    page: Math.min(
      1000000,
      Math.max(0, Math.floor(Number(params.get("page")) || 0)),
    ),
    pageSize: [10, 25, 50].includes(Number(params.get("size")))
      ? Number(params.get("size"))
      : 25,
    direction: params.get("order") === "oldest" ? "oldest" : "newest",
    dateFrom: adminDateSchema.safeParse(params.get("from")).data ?? "",
    dateTo: adminDateSchema.safeParse(params.get("to")).data ?? "",
  };
}

export function Uzerz() {
  const [view, setView] = useState(initialState);
  const [dates, setDates] = useState(() => ({
    dateFrom: view.dateFrom,
    dateTo: view.dateTo,
  }));
  const [dateError, setDateError] = useState("");
  const [query, setQuery] = useState("");
  const [committedQuery, setCommittedQuery] = useState("");
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const dateToInput = useRef<HTMLInputElement>(null);
  const table = adminTables.find((t) => t.key === view.table)!;
  const isAnalytics = table.key === "analytics";
  const isLegacyActive = table.key === "legacyActiveUsers";
  const hasDateFilter =
    table.key === "trialUsage" && Boolean(view.dateFrom || view.dateTo);

  useEffect(() => {
    const onPopState = () => {
      setData(null);
      setBusy(true);
      setError("");
      const next = initialState();
      setView(next);
      setDates({ dateFrom: next.dateFrom, dateTo: next.dateTo });
      setDateError("");
      setQuery("");
      setCommittedQuery("");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("table", view.table);
    url.searchParams.set("page", String(view.page));
    url.searchParams.set("size", String(view.pageSize));
    url.searchParams.set("order", view.direction);
    for (const [key, value] of [
      ["from", view.dateFrom],
      ["to", view.dateTo],
    ]) {
      if (view.table === "trialUsage" && value)
        url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(
      () =>
        controller.abort(new DOMException("Request timed out", "TimeoutError")),
      25000,
    );
    fetch("/api/uzerz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...view, query: committedQuery }),
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json();
        if (!active || controller.signal.aborted) return;
        if (!response.ok) {
          throw new Error(result.error || "Could not load the table.");
        }
        setData(result as AdminData);
        if (result.page !== view.page) {
          const currentUrl = new URL(window.location.href);
          currentUrl.searchParams.set("page", String(result.page));
          window.history.replaceState(null, "", currentUrl);
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (
          controller.signal.aborted &&
          controller.signal.reason?.name !== "TimeoutError"
        )
          return;
        setData(null);
        setError(
          controller.signal.reason?.name === "TimeoutError"
            ? "The request timed out. Try again."
            : cause instanceof Error
              ? cause.message
              : "Could not load the table. Try again.",
        );
      })
      .finally(() => {
        clearTimeout(timeout);
        if (
          active &&
          (!controller.signal.aborted ||
            controller.signal.reason?.name === "TimeoutError")
        )
          setBusy(false);
      });
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [view, committedQuery, retry]);

  function beginRequest() {
    setBusy(true);
    setError("");
    setData(null);
  }
  function refresh() {
    beginRequest();
    setRetry((n) => n + 1);
  }
  function changeView(next: Partial<typeof view>) {
    beginRequest();
    setView((current) => ({ ...current, ...next, page: 0 }));
  }
  function search(event: FormEvent) {
    event.preventDefault();
    beginRequest();
    setView((current) => ({ ...current, page: 0 }));
    setCommittedQuery(query.trim());
  }
  function clearSearch() {
    setQuery("");
    setCommittedQuery("");
    changeView({});
    input.current?.focus();
  }
  function applyDates(event: FormEvent) {
    event.preventDefault();
    if (
      !adminDateSchema.safeParse(dates.dateFrom).success ||
      !adminDateSchema.safeParse(dates.dateTo).success ||
      (dates.dateFrom && dates.dateTo && dates.dateFrom > dates.dateTo)
    ) {
      setDateError("Choose valid dates with the end on or after the start.");
      dateToInput.current?.focus();
      return;
    }
    setDateError("");
    changeView(dates);
  }

  return (
    <div className="admin-page">
      <div className="heading">
        <span className="eyebrow">ADMINISTRATION · READ ONLY</span>
        <h1>Uzerz</h1>
        <p>
          Users and the learning activity behind English Coach. All timestamps
          are in Kyiv time (Europe/Kyiv).
        </p>
      </div>
      <div className="filters admin-tabs" aria-label="Data tables">
        {adminTables.map((item) => (
          <button
            key={item.key}
            aria-pressed={view.table === item.key}
            className={view.table === item.key ? "selected" : ""}
            onClick={() => {
              setQuery("");
              setCommittedQuery("");
              setDates({ dateFrom: "", dateTo: "" });
              setDateError("");
              changeView({ table: item.key, dateFrom: "", dateTo: "" });
            }}
          >
            {item.label}
            {data && data.counts[item.key] !== undefined && (
              <span className="admin-count">
                {formatNumber(data.counts[item.key] || 0)}
              </span>
            )}
          </button>
        ))}
      </div>
      <section
        className="panel admin-panel"
        aria-labelledby="admin-table-title"
      >
        <div className="admin-table-heading">
          <div>
            <h2 id="admin-table-title">{table.label}</h2>
            <p className="helper">
              {view.direction === "newest" ? "Newest first" : "Oldest first"} ·{" "}
              {isAnalytics
                ? "Daily retention for the last 30 completed days. Today is excluded."
                : table.key === "trialUsage"
                  ? `One row per user. Saved user messages across all plans · ${hasDateFilter ? `${view.dateFrom || "Beginning"} – ${view.dateTo || "Present"}` : "All dates"}. Dates use Kyiv time.`
                  : isLegacyActive
                    ? "Registered by Nov 30, 2026 and active since Dec 1, 2026 in Kyiv time. Saved messages and recorded AI tokens are counted across all dates."
                    : "Scroll horizontally to see every column."}
            </p>
          </div>
          <Button className="secondary small" busy={busy} onClick={refresh}>
            Refresh
          </Button>
        </div>
        <div className="admin-toolbar">
          {!isAnalytics && (
            <form noValidate onSubmit={search} className="admin-search">
              <label htmlFor="admin-search">
                Search {table.label.toLowerCase()}
              </label>
              <div className="admin-search-controls">
                <div className="admin-search-input">
                  <Search size={17} aria-hidden="true" />
                  <input
                    ref={input}
                    id="admin-search"
                    value={query}
                    maxLength={150}
                    placeholder={
                      isLegacyActive
                        ? "Username, name or Telegram ID"
                        : table.key === "users" || table.key === "trialUsage"
                          ? "Name or Telegram ID"
                          : "Telegram ID or table text"
                    }
                    onChange={(event) => {
                      setQuery(event.target.value);
                      if (!event.target.value) {
                        setCommittedQuery("");
                        changeView({});
                      }
                    }}
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={clearSearch}
                    >
                      <X size={17} />
                    </button>
                  )}
                </div>
                <Button type="submit" className="secondary small" busy={busy}>
                  Search
                </Button>
              </div>
            </form>
          )}
          <label className="admin-select">
            Order
            <select
              value={view.direction}
              onChange={(event) =>
                changeView({ direction: event.target.value })
              }
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
          <label className="admin-select">
            Rows per page
            <select
              value={view.pageSize}
              onChange={(event) =>
                changeView({ pageSize: Number(event.target.value) })
              }
            >
              {[10, 25, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>
        {table.key === "trialUsage" && (
          <form noValidate onSubmit={applyDates} className="admin-date-filter">
            <div className="admin-date-controls">
              <label className="admin-select">
                From · Kyiv date
                <input
                  type="date"
                  value={dates.dateFrom}
                  max={dates.dateTo || undefined}
                  aria-invalid={Boolean(dateError)}
                  aria-describedby={dateError ? "admin-date-error" : undefined}
                  onChange={(event) => {
                    setDates((current) => ({
                      ...current,
                      dateFrom: event.target.value,
                    }));
                    setDateError("");
                  }}
                />
              </label>
              <label className="admin-select">
                To · Kyiv date
                <input
                  ref={dateToInput}
                  type="date"
                  value={dates.dateTo}
                  min={dates.dateFrom || undefined}
                  aria-invalid={Boolean(dateError)}
                  aria-describedby={dateError ? "admin-date-error" : undefined}
                  onChange={(event) => {
                    setDates((current) => ({
                      ...current,
                      dateTo: event.target.value,
                    }));
                    setDateError("");
                  }}
                />
              </label>
              <Button type="submit" className="secondary small" busy={busy}>
                Apply dates
              </Button>
              <Button
                type="button"
                className="secondary small"
                disabled={!hasDateFilter && !dates.dateFrom && !dates.dateTo}
                onClick={() => {
                  setDates({ dateFrom: "", dateTo: "" });
                  setDateError("");
                  changeView({ dateFrom: "", dateTo: "" });
                }}
              >
                All dates
              </Button>
            </div>
            {dateError && (
              <p id="admin-date-error" className="error" role="alert">
                {dateError}
              </p>
            )}
          </form>
        )}
        {isAnalytics && (
          <div className="admin-analytics-summary">
            <p className="helper">
              All-time counts across all plans. Onboarding completed means a
              saved profile. Activity means at least one saved user message,
              including transcribed voice messages. Bot replies, page visits and
              unsaved requests are excluded.
            </p>
            <dl className="admin-system-counts" aria-busy={busy}>
              {(
                [
                  ["onboarded", "Completed onboarding"],
                  ["messaged", "Sent at least 1 message"],
                  ["elevenPlus", "Sent 11+ messages"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    {data?.analytics ? formatNumber(data.analytics[key]) : "—"}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="helper">
              Daily retention = users who messaged on both the previous day and
              the return date ÷ users who messaged on the previous day. Days use
              Kyiv time. A dash means no users were active on the previous day.
            </p>
          </div>
        )}
        <div className="admin-table-frame" aria-busy={busy}>
          {busy ? (
            <div className="admin-state" role="status">
              <LoaderCircle className="spin" size={22} />
              <p>Loading {table.label.toLowerCase()}…</p>
            </div>
          ) : error ? (
            <div className="admin-state">
              <p className="error" role="alert">
                {error}
              </p>
              <Button className="secondary" onClick={refresh}>
                Try again
              </Button>
            </div>
          ) : !data?.rows.length ? (
            <Empty
              title={
                committedQuery || hasDateFilter || isLegacyActive
                  ? "No matching records"
                  : "No records yet"
              }
            >
              {hasDateFilter
                ? "Try another date range, choose All dates or clear the search field."
                : committedQuery
                  ? "Try another search or clear the search field."
                  : isLegacyActive
                    ? "No users registered by Nov 30, 2026 have a recorded visit since Dec 1, 2026."
                    : `Saved ${table.label.toLowerCase()} will appear here.`}
            </Empty>
          ) : (
            <div
              className="admin-table-scroll"
              tabIndex={0}
              role="region"
              aria-label={`${table.label} table, scroll to see more columns`}
            >
              <table className="admin-table">
                <caption className="sr-only">
                  {table.label}. Timestamps use Kyiv time (Europe/Kyiv).
                </caption>
                <thead>
                  <tr>
                    {table.columns.map((column) => (
                      <th key={column.key} scope="col">
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row, index) => (
                    <tr key={row._id || index}>
                      {table.columns.map((column) => {
                        const raw = row[column.key];
                        const value =
                          raw === null || raw === undefined
                            ? "—"
                            : column.date
                              ? formatDate(raw)
                              : raw;
                        return (
                          <td key={column.key}>
                            {value.length > 180 ? (
                              <details>
                                <summary>View full content</summary>
                                <pre>{value}</pre>
                              </details>
                            ) : (
                              value
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <Pagination
          page={data?.page ?? view.page}
          count={data?.total ?? 0}
          pageSize={view.pageSize}
          busy={busy || !data}
          setPage={(page) => {
            beginRequest();
            setView((current) => ({ ...current, page }));
          }}
        />
      </section>
      {data && !busy && !isAnalytics && (
        <section className="panel" aria-labelledby="admin-system-title">
          <h2 id="admin-system-title">System collections</h2>
          <p className="helper">
            Approximate record counts. Delivery payloads and internal request
            data stay on the server.
          </p>
          <dl className="admin-system-counts">
            {Object.entries(systemCollections).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{formatNumber(data.counts[key] || 0)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
