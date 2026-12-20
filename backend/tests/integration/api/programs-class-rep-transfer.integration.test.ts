import request from "supertest";
import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../../src/app";
import { Program, Purchase } from "../../../src/models";
import {
  createAdminToken,
  createAndLoginTestUser,
} from "../../test-utils/createTestUser";

describe("PUT program with a confirmed Class Representative transfer", () => {
  let token: string;
  let rep: Awaited<ReturnType<typeof createAndLoginTestUser>>;
  let programId: string;
  const adminRep = new Types.ObjectId();
  const adminMentee = new Types.ObjectId();
  const programRoles = {
    teacherRoleName: "Mentor",
    studentRoles: [{ id: "mentee", name: "Student", discountEligible: false }],
  };
  const classRepTransfer = { fromRoleId: "classRep", toRoleId: "mentee" };
  const update = (body: object, auth = token) =>
    request(app)
      .put(`/api/programs/${programId}`)
      .set("Authorization", `Bearer ${auth}`)
      .send(body);
  const purchase = (fields: object = {}) =>
    Purchase.create({
      programId,
      userId: rep.userId,
      orderNumber: new Types.ObjectId().toString(),
      purchaseType: "program",
      status: "completed",
      studentRoleId: "classRep",
      studentRoleName: "Class Representative",
      isClassRep: true,
      fullPrice: 10000,
      classRepDiscount: 1500,
      finalPrice: 8500,
      billingInfo: { fullName: "Test User", email: rep.email },
      paymentMethod: { type: "card" },
      ...fields,
    });

  beforeAll(async () => {
    token = await createAdminToken();
    rep = await createAndLoginTestUser({ role: "Participant" });
  });

  beforeEach(async () => {
    const program = await Program.create({
      createdBy: new Types.ObjectId(),
      title: "Effective Communication",
      programType: "Effective Communication Workshops",
      fullPriceTicket: 10000,
      classRepDiscount: 1500,
      classRepCount: 1,
      classRepLimit: 3,
      adminEnrollments: { classReps: [adminRep], mentees: [adminMentee] },
    });
    programId = String(program._id);
  });

  it("moves paid, legacy and admin enrollments and revokes only role-based access", async () => {
    const paid = await purchase();
    const legacy = await purchase({
      userId: new Types.ObjectId(),
      studentRoleId: undefined,
    });
    const old = await purchase({ unenrolledAt: new Date() });
    const other = await purchase({ programId: new Types.ObjectId() });
    const response = await update({
      title: "Updated workshop",
      programRoles,
      classRepTransfer,
    });
    expect(response.status, response.body.message).toBe(200);
    const program = await Program.findById(programId);
    expect(program.title).toBe("Updated workshop");
    expect(program.programRoles.studentRoles).toHaveLength(1);
    expect(program.classRepCount).toBe(0);
    expect(program.classRepDiscount).toBe(0);
    expect(program.classRepLimit).toBe(0);
    expect(program.adminEnrollments.classReps).toHaveLength(0);
    expect(program.adminEnrollments.mentees.map(String)).toEqual([
      String(adminMentee),
      String(adminRep),
    ]);
    for (const record of [paid, legacy]) {
      expect(await Purchase.findById(record._id)).toMatchObject({
        orderNumber: record.orderNumber,
        status: "completed",
        studentRoleId: "mentee",
        studentRoleName: "Student",
        isClassRep: false,
        classRepDiscount: 1500,
        finalPrice: 8500,
        fullPrice: 10000,
      });
    }
    for (const record of [old, other]) {
      expect((await Purchase.findById(record._id)).isClassRep).toBe(true);
    }

    await update({ title: "Forbidden" }, rep.token).expect(403);
    await request(app)
      .post(`/api/programs/${programId}/admin-enroll`)
      .set("Authorization", `Bearer ${token}`)
      .send({ enrollAs: "classRep" })
      .expect(400);
  });

  it("transfers a zero-count legacy role without changing another discount role", async () => {
    const scholarship = {
      id: "scholar",
      name: "Scholar",
      discountEligible: true,
      limit: 3,
      discountAmount: 500,
      count: 2,
    };
    await Program.updateOne(
      { _id: programId },
      {
        $set: {
          classRepCount: 0,
          "programRoles.studentRoles": [
            ...programRoles.studentRoles,
            {
              id: "class-rep",
              name: "Class Rep",
              discountEligible: true,
              count: 0,
            },
            scholarship,
          ],
        },
      },
    );
    const free = await purchase({
      studentRoleId: "class-rep",
      finalPrice: 0,
      classRepDiscount: 10000,
    });
    const unrelated = await purchase({
      userId: new Types.ObjectId(),
      studentRoleId: "scholar",
    });
    const transfer = { fromRoleId: "class-rep", toRoleId: "mentee" };
    await update({ programRoles, classRepTransfer: transfer }).expect(409);
    await update({
      programRoles: {
        studentRoles: [
          ...programRoles.studentRoles,
          { ...scholarship, count: 999 },
        ],
      },
      classRepTransfer: transfer,
    }).expect(200);
    expect(await Purchase.findById(free._id)).toMatchObject({
      studentRoleId: "mentee",
      isClassRep: false,
      finalPrice: 0,
      classRepDiscount: 10000,
    });
    expect(await Purchase.findById(unrelated._id)).toMatchObject({
      studentRoleId: "scholar",
      isClassRep: true,
    });
    const stored = await Program.findById(programId);
    expect(stored.classRepCount).toBe(2);
    expect(stored.programRoles.studentRoles[1].count).toBe(2);
  });

  it("protects legacy purchases even when the role count is zero and no admin is enrolled", async () => {
    await Program.updateOne(
      { _id: programId },
      {
        $set: {
          classRepCount: 0,
          "programRoles.studentRoles.1.count": 0,
          "adminEnrollments.classReps": [],
        },
      },
    );
    const legacy = await purchase({ studentRoleId: undefined });
    await update({ programRoles }).expect(409);
    await update({ programRoles, classRepTransfer }).expect(200);
    expect((await Purchase.findById(legacy._id)).isClassRep).toBe(false);
  });

  it("keeps the original guard without confirmation and rejects unauthorized or invalid transfers", async () => {
    const paid = await purchase();
    await update({ programRoles }).expect(409);
    await update({ programRoles, classRepTransfer }, rep.token).expect(403);
    await update({
      programRoles,
      classRepTransfer: { ...classRepTransfer, toRoleId: "new" },
    }).expect(409);
    expect((await Purchase.findById(paid._id)).isClassRep).toBe(true);
  });

  it("rolls back enrollment changes when the program fails validation", async () => {
    const paid = await purchase();
    await update({
      programRoles,
      classRepTransfer,
      fullPriceTicket: -1,
    }).expect(400);
    expect((await Purchase.findById(paid._id)).studentRoleId).toBe("classRep");
    expect(
      (await Program.findById(programId)).adminEnrollments.classReps,
    ).toHaveLength(1);
  });

  it("does not remove a role with an outstanding checkout", async () => {
    const pending = await purchase({ status: "pending" });
    const response = await update({ programRoles, classRepTransfer }).expect(
      409,
    );
    expect(response.body.message).toMatch(/payment is pending/);
    expect((await Purchase.findById(pending._id)).studentRoleId).toBe(
      "classRep",
    );
  });
});
