import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CreateNewProgram from "../../pages/CreateNewProgram";
import { programService } from "../../services/api";

vi.mock("../../hooks/useAuth", () => ({
  useAuth: () => ({ currentUser: { id: "admin", role: "Super Admin" } }),
}));
vi.mock("../../components/events/OrganizerSelection", () => ({
  default: () => null,
}));
vi.mock("../../services/api", () => ({
  programService: { createProgram: vi.fn().mockResolvedValue({}) },
  fileService: {},
}));

describe("CreateNewProgram optional Early Bird pricing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(
      <MemoryRouter>
        <CreateNewProgram />
      </MemoryRouter>,
    );
    for (const [label, value] of [
      [/program type/i, "Effective Communication Workshops"],
      [/program title/i, "Workshop"],
      [/start month/i, "January"],
      [/end month/i, "December"],
      [/program introduction/i, "A communication workshop for students."],
    ] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    fireEvent.change(screen.getByLabelText(/full price ticket/i), {
      target: { value: "100" },
    });
  });

  const submit = () =>
    fireEvent.click(screen.getByRole("button", { name: "Create Program" }));

  it("creates a paid program without a discount or deadline by default", async () => {
    expect(
      screen.getByRole("checkbox", { name: /offer early bird/i }),
    ).not.toBeChecked();
    expect(screen.queryByLabelText(/early bird discount/i)).toBeNull();
    expect(screen.queryByLabelText(/early bird deadline/i)).toBeNull();
    submit();
    await waitFor(() =>
      expect(programService.createProgram).toHaveBeenCalledWith(
        expect.objectContaining({
          fullPriceTicket: 10000,
          earlyBirdDiscount: 0,
          earlyBirdDeadline: undefined,
        }),
      ),
    );
  });

  it("requires the deadline only after opting in and sends the discount in cents", async () => {
    fireEvent.click(
      screen.getByRole("checkbox", { name: /offer early bird/i }),
    );
    fireEvent.change(screen.getByLabelText(/early bird discount/i), {
      target: { value: "10.25" },
    });
    submit();
    expect(
      await screen.findByText("Enter an Early Bird deadline."),
    ).toBeInTheDocument();
    expect(programService.createProgram).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/early bird deadline/i), {
      target: { value: "2030-01-01" },
    });
    submit();
    await waitFor(() =>
      expect(programService.createProgram).toHaveBeenCalledWith(
        expect.objectContaining({
          earlyBirdDiscount: 1025,
          earlyBirdDeadline: "2030-01-01",
        }),
      ),
    );
  });

  it("ignores hidden draft values and validation errors after opting out", async () => {
    const toggle = screen.getByRole("checkbox", { name: /offer early bird/i });
    fireEvent.click(toggle);
    fireEvent.change(screen.getByLabelText(/early bird discount/i), {
      target: { value: "20" },
    });
    submit();
    await screen.findByText("Enter an Early Bird deadline.");
    fireEvent.click(toggle);
    submit();
    await waitFor(() =>
      expect(programService.createProgram).toHaveBeenCalledWith(
        expect.objectContaining({
          earlyBirdDiscount: 0,
          earlyBirdDeadline: undefined,
        }),
      ),
    );
  });
});
