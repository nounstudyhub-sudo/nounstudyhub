import assert from "node:assert/strict";
import test from "node:test";
import { matchesLegacyAccount } from "./supabase-auth";

const existingStudent = {
  username: "student_one",
  matriculationNumber: "NOU123456789",
  isActive: true,
};

test("allows linking only when the Supabase profile matches the active legacy student", () => {
  assert.equal(matchesLegacyAccount(existingStudent, {
    username: " Student_One ",
    matric_number: "123456789",
  }), true);
});

test("rejects mismatched identifiers, incomplete profiles, and inactive legacy accounts", () => {
  assert.equal(matchesLegacyAccount(existingStudent, {
    username: "student_two",
    matric_number: "123456789",
  }), false);
  assert.equal(matchesLegacyAccount(existingStudent, {
    username: "student_one",
    matric_number: "987654321",
  }), false);
  assert.equal(matchesLegacyAccount(existingStudent, null), false);
  assert.equal(matchesLegacyAccount({ ...existingStudent, isActive: false }, {
    username: "student_one",
    matric_number: "123456789",
  }), false);
});
