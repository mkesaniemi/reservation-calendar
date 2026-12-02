import { describe, expect, it } from "vitest";
import { isAtLeastNDaysAway } from "./reservationrules";
import {
  getWeekRange,
  countWeeklyShifts,
} from "./reservationrules";
import { canReplaceReservation } from "./reservationrules";
import { getCurrentReservations } from "./reservationrules";

///////////////////////

describe("isAtLeastFourDaysAway", () => {
  it("allows a shift exactly four days away", () => {
    expect(
      isAtLeastNDaysAway("2026-12-06", "2026-12-02")
    ).toBe(true);
  });

  it("allows a shift more than four days away", () => {
    expect(
      isAtLeastNDaysAway("2026-12-10", "2026-12-02")
    ).toBe(true);
  });

  it("rejects a shift three days away", () => {
    expect(
      isAtLeastNDaysAway("2026-12-05", "2026-12-02")
    ).toBe(false);
  });

  it("rejects a shift happening today", () => {
    expect(
      isAtLeastNDaysAway("2026-12-02", "2026-12-02")
    ).toBe(false);
  });

  it("rejects shifts in the past", () => {
    expect(
      isAtLeastNDaysAway("2026-11-30", "2026-12-02")
    ).toBe(false);
  });

  it("handles month boundaries correctly", () => {
    expect(
      isAtLeastNDaysAway("2026-12-04", "2026-11-30")
    ).toBe(true);
  });

  it("handles year boundaries correctly", () => {
    expect(
      isAtLeastNDaysAway("2027-01-03", "2026-12-30")
    ).toBe(true);
  });

  it("rejects invalid dates", () => {
    expect(() =>
      isAtLeastNDaysAway("2026-02-30", "2026-02-01")
    ).toThrow(RangeError);
  });
});

///////////////////////

describe("getWeekRange", () => {
  it("finds Monday and Sunday for a Wednesday", () => {
    expect(getWeekRange("2026-12-09")).toEqual({
      monday: "2026-12-07",
      sunday: "2026-12-13",
    });
  });

  it("handles Monday correctly", () => {
    expect(getWeekRange("2026-12-07")).toEqual({
      monday: "2026-12-07",
      sunday: "2026-12-13",
    });
  });

  it("handles Sunday correctly", () => {
    expect(getWeekRange("2026-12-13")).toEqual({
      monday: "2026-12-07",
      sunday: "2026-12-13",
    });
  });

  it("handles month boundaries", () => {
    expect(getWeekRange("2026-11-30")).toEqual({
      monday: "2026-11-30",
      sunday: "2026-12-06",
    });
  });
});

describe("countWeeklyShifts", () => {
  const reservations = [
    { reservation_date: "2026-12-07", person_id: "yagou" },
    { reservation_date: "2026-12-08", person_id: "yagou" },
    { reservation_date: "2026-12-09", person_id: "yagou" },
    { reservation_date: "2026-12-10", person_id: "martti" },
    { reservation_date: "2026-12-11", person_id: "martti" },
    { reservation_date: "2026-12-13", person_id: null },
    { reservation_date: "2026-12-14", person_id: "yagou" },
    { reservation_date: "2026-12-06", person_id: "yagou" },
  ];

  it("counts shifts within the Monday-Sunday week", () => {
    expect(
      countWeeklyShifts(reservations, "yagou", "2026-12-09")
    ).toBe(3);
  });

  it("counts shifts for another person independently", () => {
    expect(
      countWeeklyShifts(reservations, "martti", "2026-12-09")
    ).toBe(2);
  });

  it("does not count the previous or following week", () => {
    expect(
      countWeeklyShifts(reservations, "yagou", "2026-12-14")
    ).toBe(1);
  });

  it("ignores empty reservations", () => {
    expect(
      countWeeklyShifts(reservations, "someone", "2026-12-09")
    ).toBe(0);
  });

  it("does not count the same date twice", () => {
    const duplicated = [
      ...reservations,
      { reservation_date: "2026-12-07", person_id: "yagou" },
    ];

    expect(
      countWeeklyShifts(duplicated, "yagou", "2026-12-09")
    ).toBe(3);
  });
});

///////////////////////

describe("canReplaceReservation", () => {
  const reservations = [
    { reservation_date: "2026-12-07", person_id: "yagou" },
    { reservation_date: "2026-12-08", person_id: "yagou" },
    { reservation_date: "2026-12-09", person_id: "martti" },
    { reservation_date: "2026-12-10", person_id: "martti" },
    { reservation_date: "2026-12-11", person_id: "yagou" },
    { reservation_date: "2026-12-12", person_id: "yagou" },
  ];

  const baseRequest = {
    shiftDate: "2026-12-11",
    todayDate: "2026-12-07",
    currentOwnerId: "yagou",
    requesterId: "martti",
    currentReservations: reservations,
  };

  it("allows replacement when all three rules are fulfilled", () => {
    expect(canReplaceReservation(baseRequest)).toBe(true);
  });

  it("rejects the 3-versus-2 boundary", () => {
    expect(canReplaceReservation({
      ...baseRequest,
      currentReservations: [
        { reservation_date: "2026-12-07", person_id: "yagou" },
        { reservation_date: "2026-12-08", person_id: "yagou" },
        { reservation_date: "2026-12-11", person_id: "yagou" },
        { reservation_date: "2026-12-09", person_id: "martti" },
        { reservation_date: "2026-12-10", person_id: "martti" },
      ],
    })).toBe(false);
  });

  it("rejects replacement with less than four days' notice", () => {
    expect(canReplaceReservation({
      ...baseRequest,
      todayDate: "2026-12-08",
    })).toBe(false);
  });

  it("rejects replacement when owner has fewer than three shifts", () => {
    expect(canReplaceReservation({
      ...baseRequest,
      currentReservations: [
        { reservation_date: "2026-12-08", person_id: "yagou" },
        { reservation_date: "2026-12-11", person_id: "yagou" },
        { reservation_date: "2026-12-09", person_id: "martti" },
      ],
    })).toBe(false);
  });

  it("rejects replacement when requester has as many shifts as owner", () => {
    expect(canReplaceReservation({
      ...baseRequest,
      currentReservations: [
        ...reservations,
        { reservation_date: "2026-12-12", person_id: "martti" },
      ],
    })).toBe(false);
  });

  it("rejects replacement when owner has fewer shifts than requester", () => {
    expect(canReplaceReservation({
      ...baseRequest,
      currentReservations: [
        ...reservations,
        { reservation_date: "2026-12-12", person_id: "martti" },
        { reservation_date: "2026-12-13", person_id: "martti" },
      ],
    })).toBe(false);
  });
});

describe("getCurrentReservations", () => {
  it("uses only the latest event for each date", () => {
    const events = [
      { id: 4, reservation_date: "2026-12-09", person_id: "martti" },
      { id: 3, reservation_date: "2026-12-08", person_id: "yagou" },
      { id: 2, reservation_date: "2026-12-09", person_id: "yagou" },
      { id: 1, reservation_date: "2026-12-07", person_id: "martti" },
    ];

    expect(getCurrentReservations(events)).toEqual([
      { reservation_date: "2026-12-09", person_id: "martti" },
      { reservation_date: "2026-12-08", person_id: "yagou" },
      { reservation_date: "2026-12-07", person_id: "martti" },
    ]);
  });

  it("does not restore an older reservation after cancellation", () => {
    const events = [
      { id: 3, reservation_date: "2026-12-09", person_id: null },
      { id: 2, reservation_date: "2026-12-09", person_id: "yagou" },
    ];

    expect(getCurrentReservations(events)).toEqual([]);
  });

  it("returns an empty array when there are no events", () => {
    expect(getCurrentReservations([])).toEqual([]);
  });

  it("allows anyone to reserve the date after it is cancelled and remains free", () => {
    const events = [
      { id: 3, reservation_date: "2026-12-03", person_id: "martti" },
      { id: 2, reservation_date: "2026-12-03", person_id: null },
      { id: 1, reservation_date: "2026-12-03", person_id: "yagou" },
    ];

    expect(getCurrentReservations(events)).toEqual([
      { reservation_date: "2026-12-03", person_id: "martti" },
    ]);
  });
});
