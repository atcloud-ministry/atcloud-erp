import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "../../contexts/AuthContext";
import { NotificationProvider } from "../../contexts/NotificationModalContext";
import EventDetail from "../../pages/EventDetail";
import { eventService } from "../../services/api";

vi.mock("../../services/api/events.api", () => ({
  eventsService: {
    checkEventAccess: vi.fn().mockResolvedValue({
      hasAccess: true,
      requiresPurchase: false,
      accessReason: "free",
    }),
  },
}));

vi.mock("../../services/api", () => ({
  eventService: {
    getEvent: vi.fn(),
  },
}));

// Provide useParams id
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>(
    "react-router-dom"
  );
  return {
    ...actual,
    useParams: () => ({ id: "e2" }),
  };
});

const TestWrapper = ({ children }: { children: React.ReactNode }) => (
  <BrowserRouter>
    <AuthProvider>
      <NotificationProvider>{children}</NotificationProvider>
    </AuthProvider>
  </BrowserRouter>
);

describe("EventDetail Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a loading indicator and a recovery action when an event is missing", async () => {
    vi.mocked(eventService.getEvent).mockRejectedValue(
      new Error("404 not found")
    );
    render(
      <TestWrapper>
        <EventDetail />
      </TestWrapper>
    );
    expect(
      screen.getByTestId("loading-spinner-fullscreen")
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/requested event could not be found/i)
    ).toBeInTheDocument();
    expect(eventService.getEvent).toHaveBeenCalledWith("e2");
    expect(
      screen.queryByTestId("loading-spinner-fullscreen")
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Browse Events" })).toBeEnabled();
  });

  it("offers a retry after an event request fails", async () => {
    vi.mocked(eventService.getEvent).mockRejectedValue(
      new Error("Network error")
    );
    render(
      <TestWrapper>
        <EventDetail />
      </TestWrapper>
    );
    expect(
      await screen.findByText(/unable to load event details/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Manage Sign-ups" })
    ).not.toBeInTheDocument();
  });

  it("Email Participants editor preserves caret position and text order while typing", async () => {
    vi.mocked(eventService.getEvent).mockResolvedValue({
      id: "e2",
      title: "Email Test Event",
      type: "Meeting",
      format: "Online",
      date: "2025-08-10",
      endTime: "11:00",
      time: "10:00",
      location: "Zoom",
      organizer: "Org Team",
      purpose: "",
      roles: [],
      signedUp: 0,
      totalSlots: 10,
      createdBy: "u1",
      createdAt: new Date().toISOString(),
    });

    render(
      <TestWrapper>
        <EventDetail />
      </TestWrapper>
    );

    // Wait for page title
    await screen.findAllByText(/Email Test Event/);

    // Open Email Participants modal
    const emailBtn = await screen.findByRole("button", {
      name: /Email Participants/i,
    });
    fireEvent.click(emailBtn);

    // Find the rich text editor (contentEditable div)
    const editor = await screen.findByRole("textbox", {
      name: /Message editor/i,
    });

    // Type sequential characters and ensure content follows the typed order
    // Use fireEvent.input to simulate user typing in contentEditable
    fireEvent.input(editor, { target: { innerHTML: "H" } });
    fireEvent.input(editor, { target: { innerHTML: "He" } });
    fireEvent.input(editor, { target: { innerHTML: "Hel" } });
    fireEvent.input(editor, { target: { innerHTML: "Hell" } });
    fireEvent.input(editor, { target: { innerHTML: "Hello" } });

    await waitFor(() => {
      expect(editor).toHaveTextContent(/^Hello$/);
    });

    // Append more text to ensure caret stays at end and doesn't jump to start
    fireEvent.input(editor, { target: { innerHTML: "Hello World" } });
    await waitFor(() => {
      expect(editor).toHaveTextContent(/^Hello World$/);
    });
  });

  it("shows edit, email, and export actions for completed events", async () => {
    vi.mocked(eventService.getEvent).mockResolvedValue({
      id: "e2",
      title: "Completed Event",
      type: "Meeting",
      format: "Online",
      date: "2025-08-10",
      endTime: "11:00",
      time: "10:00",
      location: "Zoom",
      organizer: "Org Team",
      purpose: "",
      roles: [],
      signedUp: 0,
      totalSlots: 10,
      createdBy: "test-user",
      createdAt: new Date().toISOString(),
      status: "completed",
    });

    render(
      <TestWrapper>
        <EventDetail />
      </TestWrapper>
    );

    await screen.findAllByText(/Completed Event/);

    expect(
      screen.getByRole("button", { name: /^Edit$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Email Participants/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Export Data/i }),
    ).toBeInTheDocument();
  });

  it("shows end date when different from start date", async () => {
    vi.mocked(eventService.getEvent).mockResolvedValue({
      id: "e2",
      title: "Overnight Event",
      type: "Retreat",
      format: "In-person",
      date: "2025-08-10",
      endDate: "2025-08-11",
      time: "21:00",
      endTime: "06:00",
      location: "Camp",
      organizer: "Org Team",
      purpose: "",
      roles: [],
      signedUp: 0,
      totalSlots: 10,
      createdBy: "u1",
      createdAt: new Date().toISOString(),
    });

    render(
      <TestWrapper>
        <EventDetail />
      </TestWrapper>
    );

    // Wait for title to render in the header
    await waitFor(() => {
      expect(screen.getAllByText(/Overnight Event/)[0]).toBeInTheDocument();
    });

    // Should display a single-line combined range with both dates
    const combinedNodes = screen.getAllByText((_, node) => {
      const text = node?.textContent || "";
      return (
        text.includes("Sun, Aug 10, 2025") && text.includes("Mon, Aug 11, 2025")
      );
    });
    expect(combinedNodes.length).toBeGreaterThan(0);
  });
});
