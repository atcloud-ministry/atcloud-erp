import { Program, Purchase } from "../../models";
import type { IProgram } from "../../models/Program";
import {
  normalizeSubmittedProgramRoles,
  preserveProgramRoleCounts,
  ProgramRoleInUseError,
} from "../ProgramPayloadService";
import { mongoTransactionService } from "../reliability/MongoTransactionService";
import {
  getDiscountStudentRole,
  LEGACY_CLASS_REP_ROLE_ID,
  normalizeProgramRoles,
} from "../../utils/programRoles";
import { resolveCanonicalProgramPurchaseRole } from "./ProgramPurchaseRolePreflightService";

// Admin enrollments use the first discount and first regular roles, respectively.
export async function saveWithClassRepTransfer(
  original: IProgram,
  payload: Record<string, unknown>,
  transfer: unknown,
) {
  const submitted = normalizeSubmittedProgramRoles(payload.programRoles);
  const target = submitted.studentRoles.find((role) => !role.discountEligible);
  const current = normalizeProgramRoles(original);
  const source = getDiscountStudentRole(current);
  if (
    !transfer ||
    typeof transfer !== "object" ||
    !source ||
    (source.id !== LEGACY_CLASS_REP_ROLE_ID && source.id !== "class-rep") ||
    !target ||
    !("fromRoleId" in transfer) ||
    transfer.fromRoleId !== source.id ||
    !("toRoleId" in transfer) ||
    transfer.toRoleId !== target.id ||
    submitted.studentRoles.some((role) => role.id === source.id) ||
    !current.studentRoles.some(
      (role) => role.id === target.id && !role.discountEligible,
    )
  ) {
    throw new ProgramRoleInUseError(
      "Keep an existing regular student role and confirm the Class Representative transfer again.",
    );
  }

  return mongoTransactionService.run(async (session) => {
    // Read a fresh document on every retry. Never apply a stale role mapping.
    const program: IProgram | null = await Program.findOne({
      _id: original._id,
      updatedAt: original.updatedAt,
    }).session(session);
    if (!program) {
      throw new ProgramRoleInUseError(
        "The program changed. Reload it and review the transfer.",
      );
    }

    const purchases = await Purchase.find({
      purchaseType: "program",
      programId: program._id,
      status: { $in: ["completed", "pending"] },
      unenrolledAt: { $exists: false },
    })
      .select("userId status studentRoleId isClassRep")
      .session(session);
    const occupied = new Set<string>();
    const purchaseIds = [];
    const affectedUsers = new Set<string>();
    for (const purchase of purchases) {
      const role = resolveCanonicalProgramPurchaseRole(program, purchase);
      if (role.status !== "resolved") {
        throw new ProgramRoleInUseError(
          "An enrollment has an unclear student role. Resolve it before transferring Class Representatives.",
        );
      }
      if (role.studentRoleId !== source.id) {
        occupied.add(role.studentRoleId);
        continue;
      }
      if (purchase.status === "pending") {
        throw new ProgramRoleInUseError(
          "A Class Representative payment is pending. Complete or cancel it before removing the role.",
        );
      }
      purchaseIds.push(purchase._id);
      affectedUsers.add(String(purchase.userId));
    }

    const roles = preserveProgramRoleCounts(
      program,
      submitted,
      occupied,
      source.id,
    );
    const admins = program.adminEnrollments;
    if (admins?.classReps?.length) {
      const mentees = new Map(
        (admins.mentees ?? []).map((id) => [String(id), id]),
      );
      for (const id of admins.classReps) {
        mentees.set(String(id), id);
        affectedUsers.add(String(id));
      }
      admins.mentees = [...mentees.values()];
      admins.classReps = [];
    }
    if (purchaseIds.length) {
      // Change only the current entitlement. The original charges and discounts
      // remain on the same purchase, including for free enrollments.
      await Purchase.updateMany(
        { _id: { $in: purchaseIds } },
        {
          $set: {
            studentRoleId: target.id,
            studentRoleName: target.name,
            isClassRep: false,
          },
        },
        { session },
      );
    }
    program.set({ ...payload, programRoles: roles });
    const updated = await program.save({ session });
    return { updated, affectedUsers };
  });
}
