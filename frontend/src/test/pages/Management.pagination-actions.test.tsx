import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Management from "../../pages/Management";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  stats: vi.fn(),
  updateRole: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("../../hooks/useAuth", () => ({
  useAuth: () => ({ currentUser: { id: "admin", role: "Super Admin" } }),
}));
vi.mock("../../hooks/useSocket", () => ({ useSocket: vi.fn() }));
vi.mock("../../services/socketService", () => ({
  socketService: { on: vi.fn(() => () => undefined) },
}));
vi.mock("../../contexts/NotificationModalContext", () => ({
  useToastReplacement: () => mocks,
}));
vi.mock("../../services/api", () => ({
  adminUsersService: { list: mocks.list },
  userService: {
    getCommunityStats: mocks.stats,
    updateUserRole: mocks.updateRole,
  },
}));

function directoryPage(page: number, role = "Participant") {
  const firstName = page === 1 ? "Sam" : "Sandy";
  return {
    users: [
      {
        id: `user-${page}`,
        firstName,
        lastName: "Lee",
        username: firstName.toLowerCase(),
        email: `${firstName}@example.com`,
        role,
        isActive: true,
        isAtCloudLeader: false,
      },
    ],
    pagination: {
      currentPage: page,
      totalPages: 2,
      totalUsers: 2,
      hasNext: page === 1,
      hasPrev: page === 2,
    },
  };
}

function renderManagement() {
  render(
    <MemoryRouter>
      <Management scope="admin" />
    </MemoryRouter>,
  );
}

async function openRoleConfirmation(name: string, action: string) {
  // Both mobile cards and the desktop table mount in jsdom.
  const table = within(await screen.findByRole("table"));
  fireEvent.click(
    await table.findByRole("button", { name: `Actions for ${name}` }),
  );
  fireEvent.click(table.getByRole("menuitem", { name: action }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent(name);
  return within(dialog).getByRole("button", { name: action });
}

describe("Management role changes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.list.mockImplementation(async ({ page }) => directoryPage(page));
    mocks.stats.mockResolvedValue(null);
  });

  it("waits for the promotion and refreshes the same filtered page without a socket event", async () => {
    let finish!: () => void;
    mocks.updateRole.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    renderManagement();
    await screen.findByRole("table");
    fireEvent.change(screen.getByRole("textbox", { name: "Search users" }), {
      target: { value: "Lee" },
    });
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "Lee", page: 1 }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    const confirm = await openRoleConfirmation(
      "Sandy Lee",
      "Promote to Leader",
    );
    fireEvent.click(confirm);

    expect(mocks.updateRole).toHaveBeenCalledWith("user-2", "Leader");
    expect(confirm).toBeDisabled();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
    mocks.list.mockResolvedValueOnce(directoryPage(2, "Leader"));
    finish();

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      await within(screen.getByRole("table")).findByText("Leader"),
    ).toBeInTheDocument();
    expect(mocks.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: "Lee", page: 2 }),
    );
    expect(mocks.stats).toHaveBeenCalledTimes(2);
    expect(mocks.updateRole).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it("shows only the failure and retains the original participant after a rejected promotion", async () => {
    mocks.updateRole.mockRejectedValueOnce(
      new Error("Failed to update user role."),
    );
    renderManagement();
    fireEvent.click(
      await openRoleConfirmation("Sam Lee", "Promote to Guest Expert"),
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
    expect(mocks.updateRole).toHaveBeenCalledWith("user-1", "Guest Expert");
    expect(mocks.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ title: "Promotion Failed" }),
    );
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.list).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("table")).getByText("Participant"),
    ).toBeInTheDocument();
  });

  it("does not send a cancelled demotion and sends the confirmed change once", async () => {
    mocks.list.mockResolvedValueOnce(directoryPage(1, "Leader"));
    renderManagement();
    await openRoleConfirmation("Sam Lee", "Demote to Participant");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.updateRole).not.toHaveBeenCalled();

    fireEvent.click(
      await openRoleConfirmation("Sam Lee", "Demote to Participant"),
    );
    await waitFor(() => expect(mocks.success).toHaveBeenCalledOnce());
    expect(mocks.updateRole).toHaveBeenCalledOnce();
    expect(mocks.updateRole).toHaveBeenCalledWith("user-1", "Participant");
    expect(
      await within(screen.getByRole("table")).findByText("Participant"),
    ).toBeInTheDocument();
  });
});
