import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../App";
import { getTodayIST, shiftCalendarDate } from "../../lib/date/ist";
import { createAppQueryClient, privateKeys } from "../../lib/query/client";
import type { PublicUser } from "../auth/auth.types";
import type { DailyReport, Reading } from "./readings.types";

const SAMPLE_USER: PublicUser = {
  id: "user-111",
  name: "Harsh Katare",
  email: "harsh.synthetic@example.com",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function buildDailyReportFromList(
  readings: readonly Reading[],
  selectedDate: string
): DailyReport {
  const dayReadings = readings.filter((r) => r.date === selectedDate);
  if (dayReadings.length === 0) {
    return {
      type: "daily",
      selectedDate,
      startDate: selectedDate,
      endDate: selectedDate,
      unit: "mg/dL",
      highest: null,
      lowest: null,
      average: null,
      count: 0,
      readings: [],
    };
  }
  const values = dayReadings.map((r) => r.glucoseValue);
  const sum = values.reduce((acc, v) => acc + v, 0);
  return {
    type: "daily",
    selectedDate,
    startDate: selectedDate,
    endDate: selectedDate,
    unit: "mg/dL",
    highest: Math.max(...values),
    lowest: Math.min(...values),
    average: Number((sum / values.length).toFixed(1)),
    count: dayReadings.length,
    readings: [...dayReadings],
  };
}

function renderWithApi(
  initialPath: string,
  initialReadings: Reading[] = [],
  options: {
    readonly failCreateWith?: { status: number; error: Record<string, unknown> };
    readonly failFetch?: boolean;
  } = {}
) {
  let store = [...initialReadings];
  const todayIst = getTodayIST();
  const queryClient = createAppQueryClient();

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();

    if (url === "/api/auth/me") {
      return jsonResponse({ user: SAMPLE_USER }, 200);
    }

    if (options.failFetch) {
      throw new TypeError("Network unreachable");
    }

    if (url === "/api/readings" && method === "GET") {
      return jsonResponse({ readings: store }, 200);
    }

    if (url === "/api/readings" && method === "POST") {
      if (options.failCreateWith) {
        return jsonResponse(
          { error: options.failCreateWith.error },
          options.failCreateWith.status
        );
      }
      const body = JSON.parse(String(init?.body)) as {
        date: string;
        slot: Reading["slot"];
        glucoseValue: number;
      };
      const created: Reading = {
        id: `reading-${store.length + 1}`,
        userId: SAMPLE_USER.id,
        date: body.date,
        slot: body.slot,
        glucoseValue: body.glucoseValue,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      };
      store = [created, ...store];
      return jsonResponse({ reading: created }, 201);
    }

    if (url.startsWith("/api/readings/") && method === "GET") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      const found = store.find((r) => r.id === id);
      return found
        ? jsonResponse({ reading: found }, 200)
        : jsonResponse(
            { error: { code: "READING_NOT_FOUND", message: "Reading not found." } },
            404
          );
    }

    if (url.startsWith("/api/readings/") && method === "PATCH") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      const body = JSON.parse(String(init?.body)) as Partial<
        Pick<Reading, "date" | "slot" | "glucoseValue">
      >;
      const index = store.findIndex((r) => r.id === id);
      if (index === -1) {
        return jsonResponse(
          { error: { code: "READING_NOT_FOUND", message: "Reading not found." } },
          404
        );
      }
      const updated: Reading = {
        ...store[index]!,
        ...body,
        updatedAt: "2026-12-28T02:00:00.000Z",
      };
      store[index] = updated;
      return jsonResponse({ reading: updated }, 200);
    }

    if (url.startsWith("/api/readings/") && method === "DELETE") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      store = store.filter((r) => r.id !== id);
      return new Response(null, { status: 204 });
    }

    if (url.startsWith("/api/reports/daily")) {
      const parsed = new URL(url, "http://localhost");
      const date = parsed.searchParams.get("date") ?? todayIst;
      return jsonResponse(
        { report: buildDailyReportFromList(store, date) },
        200
      );
    }

    return jsonResponse({}, 404);
  });

  vi.stubGlobal("fetch", fetchMock);

  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );

  return { ...rendered, fetchMock, queryClient, todayIst };
}

describe("M4.2 Dashboard and Readings", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("validates reading form rules, submits clean payloads, and shows backend conflict errors while preserving input", async () => {
    const { fetchMock, todayIst } = renderWithApi("/", [], {
      failCreateWith: {
        status: 409,
        error: {
          code: "DUPLICATE_SLOT",
          message: "You already have an After lunch reading for this date.",
          field: "slot",
        },
      },
    });
    const user = userEvent.setup();

    await screen.findByRole("button", { name: "Add reading" });
    await user.click(screen.getByRole("button", { name: "Add reading" }));

    const dialog = await screen.findByRole("dialog", { name: "Add reading" });
    const valueInput = within(dialog).getByLabelText("Glucose value (mg/dL)");
    const dateInput = within(dialog).getByLabelText("Date");
    const slotSelect = within(dialog).getByLabelText("Reading slot");

    // Defaults to selected dashboard date
    expect(dateInput).toHaveValue(todayIst);

    // Blank value -> BR-01
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText("Please enter a glucose value.")
    ).toBeInTheDocument();

    // Decimal / out-of-range -> BR-02
    await user.type(valueInput, "120.5");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText(
        "Value must be a whole number between 40 and 600 mg/dL."
      )
    ).toBeInTheDocument();

    await user.clear(valueInput);
    await user.type(valueInput, "601");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText(
        "Value must be between 40 and 600 mg/dL."
      )
    ).toBeInTheDocument();

    // Future date rejected
    const tomorrow = shiftCalendarDate(todayIst, 1);
    await user.clear(dateInput);
    await user.type(dateInput, tomorrow);
    await user.clear(valueInput);
    await user.type(valueInput, "142");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText("Date cannot be in the future.")
    ).toBeInTheDocument();

    // Valid inputs hit POST /api/readings and display backend 409 on slot while keeping dialog open and preserving inputs
    await user.clear(dateInput);
    await user.type(dateInput, todayIst);
    await user.selectOptions(slotSelect, "After lunch");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));

    expect(
      await within(dialog).findByText(
        "You already have an After lunch reading for this date."
      )
    ).toBeInTheDocument();
    expect(valueInput).toHaveValue("142");
    expect(slotSelect).toHaveValue("After lunch");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // Payload never includes immutable fields
    const postCall = fetchMock.mock.calls.find(
      ([u, i]) => u === "/api/readings" && i?.method === "POST"
    );
    const sentBody = JSON.parse(String(postCall?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(sentBody).toEqual({
      date: todayIst,
      slot: "After lunch",
      glucoseValue: 142,
    });
    expect(sentBody).not.toHaveProperty("id");
    expect(sentBody).not.toHaveProperty("userId");

    // Escape closes dialog
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("creates a reading from Overview, invalidates caches, and updates dashboard statistics", async () => {
    const { queryClient } = renderWithApi("/", []);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const user = userEvent.setup();

    expect(await screen.findByText("0 / 4")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add reading" }));
    const dialog = await screen.findByRole("dialog", { name: "Add reading" });

    await user.type(
      within(dialog).getByLabelText("Glucose value (mg/dL)"),
      "128"
    );
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(await screen.findByText("1 / 4")).toBeInTheDocument();
    expect(screen.getByText("128.0")).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.readings(SAMPLE_USER.id),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.reports(SAMPLE_USER.id),
    });
  });

  it("updates labels accurately when a historical date is selected and preserves date in quick-report links", async () => {
    const todayIst = getTodayIST();
    const historicalDate = shiftCalendarDate(todayIst, -2);
    const prevDate = shiftCalendarDate(todayIst, -1);

    const initialReadings: Reading[] = [
      {
        id: "r-hist",
        userId: SAMPLE_USER.id,
        date: historicalDate,
        slot: "Morning (fasting)",
        glucoseValue: 96,
        createdAt: "2026-12-26T01:00:00.000Z",
        updatedAt: "2026-12-26T01:00:00.000Z",
      },
      {
        id: "r-today",
        userId: SAMPLE_USER.id,
        date: todayIst,
        slot: "After breakfast",
        glucoseValue: 130,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      },
      {
        id: "r-prev",
        userId: SAMPLE_USER.id,
        date: prevDate,
        slot: "Morning (fasting)",
        glucoseValue: 110,
        createdAt: "2026-12-27T01:00:00.000Z",
        updatedAt: "2026-12-27T01:00:00.000Z",
      },
    ];

    renderWithApi("/", initialReadings);
    const user = userEvent.setup();

    // Today shows comparison vs. yesterday (130.0 - 110.0 = +20.0)
    expect(await screen.findByText("+20.0 vs. yesterday")).toBeInTheDocument();

    const datePicker = screen.getByLabelText("Select dashboard date");
    fireEvent.change(datePicker, { target: { value: historicalDate } });

    // Historical labels do not say "today" or "Today's readings"
    expect(
      await screen.findByText(/Glucose overview for /)
    ).toBeInTheDocument();
    expect(screen.queryByText("Today's readings")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Selected day" })
    ).toBeInTheDocument();
    expect(await screen.findByText("96.0")).toBeInTheDocument();

    // Quick report links preserve selected date contract for M4.3
    const dailyLink = screen.getByRole("link", { name: /Daily report/i });
    expect(dailyLink).toHaveAttribute(
      "href",
      `/reports?type=daily&date=${encodeURIComponent(historicalDate)}`
    );
  });

  it("supports filtering, editing, and delete confirmation with detail cache cleanup on Readings page", async () => {
    const todayIst = getTodayIST();
    const yesterday = shiftCalendarDate(todayIst, -1);

    const initialReadings: Reading[] = [
      {
        id: "r-1",
        userId: SAMPLE_USER.id,
        date: todayIst,
        slot: "Morning (fasting)",
        glucoseValue: 95,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      },
      {
        id: "r-2",
        userId: SAMPLE_USER.id,
        date: yesterday,
        slot: "After lunch",
        glucoseValue: 142,
        createdAt: "2026-12-27T01:00:00.000Z",
        updatedAt: "2026-12-27T01:00:00.000Z",
      },
    ];

    const { queryClient } = renderWithApi("/readings", initialReadings);
    // Pre-populate a detail cache entry to verify deletion cleans it up
    queryClient.setQueryData(
      privateKeys.readingDetail(SAMPLE_USER.id, "r-2"),
      initialReadings[1]
    );
    const removeSpy = vi.spyOn(queryClient, "removeQueries");
    const user = userEvent.setup();

    expect(
      await screen.findAllByText("Morning (fasting)")
    ).not.toHaveLength(0);

    // Filter by slot
    await user.selectOptions(
      screen.getByLabelText("Filter by slot"),
      "After lunch"
    );
    expect(
      screen.queryByRole("button", {
        name: `Edit Morning (fasting) reading on ${todayIst}`,
      })
    ).not.toBeInTheDocument();

    // Edit reading
    await user.click(
      screen.getByRole("button", {
        name: `Edit After lunch reading on ${yesterday}`,
      })
    );
    const editDialog = await screen.findByRole("dialog", { name: "Edit reading" });
    const editValue = within(editDialog).getByLabelText("Glucose value (mg/dL)");
    await user.clear(editValue);
    await user.type(editValue, "138");
    await user.click(
      within(editDialog).getByRole("button", { name: "Save changes" })
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await screen.findAllByText(/138/)).not.toHaveLength(0);

    // Delete reading with confirmation
    await user.click(
      screen.getByRole("button", {
        name: `Delete After lunch reading on ${yesterday}`,
      })
    );
    const deleteDialog = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(deleteDialog).getByRole("button", { name: "Delete reading" })
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(removeSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.readingDetail(SAMPLE_USER.id, "r-2"),
    });
    expect(
      queryClient.getQueryData(privateKeys.readingDetail(SAMPLE_USER.id, "r-2"))
    ).toBeUndefined();

    // Clear filter shows empty filter message first, then remaining reading
    expect(
      screen.getByText("No readings match the selected filters")
    ).toBeInTheDocument();
    await user.click(
      screen.getAllByRole("button", { name: "Clear filters" })[0]!
    );
    expect(
      await screen.findByRole("button", {
        name: `Edit Morning (fasting) reading on ${todayIst}`,
      })
    ).toBeInTheDocument();
  });

  it("renders failed-request error state with retry on Readings page", async () => {
    renderWithApi("/readings", [], { failFetch: true });

    expect(
      await screen.findByText("Unable to load readings")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
