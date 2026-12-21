import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../../src/app";
import { User } from "../../../src/models";
import { createAndLoginTestUser } from "../../test-utils/createTestUser";

describe("PUT /api/users/:id/role with legacy profiles", () => {
  let adminToken: string;
  let superAdminId: string;

  beforeAll(async () => {
    const admin = await createAndLoginTestUser({ role: "Super Admin" });
    adminToken = admin.token;
    superAdminId = admin.userId;
  });

  const changeRole = (userId: string, role: string, token = adminToken) =>
    request(app)
      .put(`/api/users/${userId}/role`)
      .set("Authorization", `Bearer ${token}`)
      .send({ role });

  it("promotes a participant with stored empty company and occupation without rewriting the profile", async () => {
    const { user, userId } = await createAndLoginTestUser({
      role: "Participant",
    });
    const filter = { _id: user!._id };
    // Old documents predate the setters that convert blank strings to null.
    await User.collection.updateOne(filter, {
      $unset: { employmentStatus: 1 },
      $set: { company: "", occupation: "" },
    });
    const before = await User.collection.findOne(filter);

    const response = await changeRole(userId, "Leader").expect(200);
    expect(response.body.data.user).toMatchObject({
      id: userId,
      role: "Leader",
    });
    const after = await User.collection.findOne(filter);
    expect(after).toEqual({
      ...before,
      role: "Leader",
      updatedAt: expect.any(Date),
    });
  });

  it("can change roles in either direction without validating unrelated required fields", async () => {
    const { userId } = await createAndLoginTestUser({ role: "Participant" });
    await User.updateOne({ _id: userId }, { $unset: { phone: 1 } });
    const incomplete = await User.findById(userId);
    await expect(incomplete!.validate()).rejects.toHaveProperty("errors.phone");

    await changeRole(userId, "Guest Expert").expect(200);
    expect((await User.findById(userId))?.role).toBe("Guest Expert");
    await changeRole(userId, "Participant").expect(200);
    const demoted = await User.findById(userId);
    expect(demoted?.role).toBe("Participant");
    expect(demoted?.phone).toBeUndefined();
  });

  it("still rejects invalid roles and unauthorized changes", async () => {
    const { userId } = await createAndLoginTestUser({ role: "Participant" });
    const { token } = await createAndLoginTestUser({ role: "Administrator" });
    await changeRole(userId, "Unknown").expect(400);
    await changeRole(userId, "Administrator", token).expect(403);
    expect((await User.findById(userId))?.role).toBe("Participant");
  });

  it("allows administrators to promote participants but protects both admin levels", async () => {
    const { token } = await createAndLoginTestUser({ role: "Administrator" });
    const { userId } = await createAndLoginTestUser({ role: "Participant" });
    await changeRole(userId, "Leader", token).expect(200);
    await changeRole(userId, "Administrator").expect(200);
    await changeRole(userId, "Leader", token).expect(403);
    await changeRole(superAdminId, "Participant", token).expect(403);
    expect((await User.findById(userId))?.role).toBe("Administrator");
    expect((await User.findById(superAdminId))?.role).toBe("Super Admin");
  });
});
