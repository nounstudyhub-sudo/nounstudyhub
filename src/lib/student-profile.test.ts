import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMatriculationNumber, normalizeNigerianPhoneDigits } from "./student-profile";

test("normalizes valid NOUN matriculation numbers", () => {
  assert.equal(normalizeMatriculationNumber("nou 123-456-789"), "NOU123456789");
  assert.equal(normalizeMatriculationNumber("NOUN123456789"), "NOU123456789");
  assert.equal(normalizeMatriculationNumber("123456789"), "NOU123456789");
});

test("rejects malformed matriculation numbers", () => {
  assert.equal(normalizeMatriculationNumber("NOU12345"), null);
  assert.equal(normalizeMatriculationNumber("ABC123456789"), null);
  assert.equal(normalizeMatriculationNumber(""), null);
});

test("normalizes Nigerian phone input to local digits", () => {
  assert.equal(normalizeNigerianPhoneDigits("0801-234-5678"), "8012345678");
  assert.equal(normalizeNigerianPhoneDigits("+234-08012345678"), "8012345678");
  assert.equal(normalizeNigerianPhoneDigits("80123abc"), "80123");
  assert.equal(normalizeNigerianPhoneDigits("0"), "0");
});
